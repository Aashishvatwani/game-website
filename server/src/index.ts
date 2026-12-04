import express from 'express';
import http from 'http';
import { Server, Socket } from 'socket.io';
import cors from 'cors';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

import { GamePhase, Player, Block, GameState, LeaderboardEntry, MempoolTx, TamperChallenge } from './types';
import {
  hashBlock, computeMerkleRoot, tierForLevel, TIER_CONFIG, createGenesisBlock,
  buildTamperChallenge, recordBlockTime, suggestDifficulty, generateMempoolRound, sha256,
} from './blockchain';
import { generateCandles } from './marketData';
import {
  closeDatabase, connectDatabase, getRecentResults, isDbConnected,
  loadPersistedState, saveAllPlayers, saveBlock, saveGameResult, saveGameState, savePlayer,
} from './db';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const ENV_ADMIN_SECRET = process.env.ADMIN_SECRET?.trim();
const ADMIN_SECRET = ENV_ADMIN_SECRET || crypto.randomBytes(32).toString('hex');
if (!ENV_ADMIN_SECRET) {
  console.warn('[server] ADMIN_SECRET is not set in environment; generated an ephemeral secret for this session.');
}
const PORT = parseInt(process.env.PORT || '3001', 10);
const BACKUP_PATH = path.join(__dirname, '../../backup/state.json');

const VALID_PHASES: ReadonlySet<GamePhase> = new Set(['LOBBY', 'MINING', 'TRANSITION', 'TRADING', 'ENDED']);

function secretsEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// ── State ─────────────────────────────────────────────────────────────────────
const players = new Map<string, Player>();
const playerTokenHashes = new Map<string, string>();
const socketToUsername = new Map<string, string>();
const playerTamperState = new Map<string, { challenge: TamperChallenge; validIsA: boolean; resolved: boolean }>();
const playerLockouts = new Map<string, number>();
const adminFailures = new Map<string, { count: number; resetAt: number }>();

function persistAsync(label: string, promise: Promise<unknown>): void {
  promise.catch(err => {
    console.error(`[db] ${label} failed:`, err instanceof Error ? err.message : err);
  });
}

const initialRound = generateMempoolRound();

let gameState: GameState = {
  phase: 'LOBBY',
  difficultyPrefix: '0',
  currentBlockReward: 50,
  blockHeight: 0,
  chain: [createGenesisBlock()],
  halvingCount: 0,
  candleIndex: -1,
  candles: [],
  pendingTamperChallenge: null,
  currentMempool: initialRound.mempool,
  currentLedger: initialRound.ledger,
  defaultSelectedTxIds: initialRound.defaultSelectedTxIds,
};

let candleTimer: NodeJS.Timeout | null = null;

// ── Helpers ───────────────────────────────────────────────────────────────────
function getLeaderboard(): LeaderboardEntry[] {
  const currentPrice = gameState.candles[gameState.candleIndex]?.close ?? 0;
  return [...players.values()]
    .map(p => ({
      username: p.username,
      usdBalance: parseFloat((p.usdBalance + p.coinBalance * currentPrice).toFixed(2)),
      coinBalance: p.coinBalance,
      blocksMined: p.blocksMined,
      bestSellPrice: p.bestSellPrice,
      totalFeesEarned: p.totalFeesEarned,
    }))
    .sort((a, b) => b.usdBalance - a.usdBalance);
}

function publicPlayer(p: Player) {
  return {
    username: p.username,
    coinBalance: p.coinBalance,
    usdBalance: p.usdBalance,
    hashRateLevel: p.hashRateLevel,
    blocksMined: p.blocksMined,
    bestSellPrice: p.bestSellPrice,
    totalFeesEarned: p.totalFeesEarned,
    trades: p.trades,
  };
}

function saveBackup() {
  const data = { gameState: { ...gameState, candles: [] }, players: [...players.entries()] };
  fs.mkdirSync(path.dirname(BACKUP_PATH), { recursive: true });
  fs.writeFile(BACKUP_PATH, JSON.stringify(data), () => { });
}

function currentTip(): Block {
  return gameState.chain[gameState.chain.length - 1];
}

function refreshMempool() {
  const round = generateMempoolRound();
  gameState.currentMempool = round.mempool;
  gameState.currentLedger = round.ledger;
  gameState.defaultSelectedTxIds = round.defaultSelectedTxIds;
  const tip = currentTip();
  io.emit('mempool_update', {
    mempool: gameState.currentMempool,
    ledger: gameState.currentLedger,
    defaultSelectedTxIds: gameState.defaultSelectedTxIds,
  });
  io.emit('new_block_round', {
    mempool: gameState.currentMempool,
    ledger: gameState.currentLedger,
    defaultSelectedTxIds: gameState.defaultSelectedTxIds,
    blockIndex: tip.index + 1,
    previousHash: tip.hash,
    difficultyPrefix: gameState.difficultyPrefix,
    currentBlockReward: gameState.currentBlockReward,
  });
  persistAsync('saveGameState', saveGameState(gameState));
}

// ── Express ───────────────────────────────────────────────────────────────────
const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(cors());
app.use(express.json({ limit: '16kb' }));

app.get('/health', (_req, res) => res.json({ ok: true, dbConnected: isDbConnected() }));

app.use('/api/admin', (req, res, next) => {
  const ip = req.ip || 'unknown';
  const now = Date.now();
  const record = adminFailures.get(ip);
  if (record && record.resetAt > now && record.count >= 10) {
    res.status(429).json({ error: 'Too many failed attempts. Try again later.' });
    return;
  }

  const provided = typeof req.headers['x-admin-secret'] === 'string' ? req.headers['x-admin-secret'] : '';
  if (!provided || !secretsEqual(provided, ADMIN_SECRET)) {
    if (!record || record.resetAt <= now) {
      adminFailures.set(ip, { count: 1, resetAt: now + 60_000 });
    } else {
      record.count += 1;
    }
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  adminFailures.delete(ip);
  next();
});

app.post('/api/admin/phase', (req, res) => {
  const phase = req.body?.phase;
  if (typeof phase !== 'string' || !VALID_PHASES.has(phase as GamePhase)) {
    res.status(400).json({ error: 'Invalid phase' });
    return;
  }
  transitionTo(phase as GamePhase);
  res.json({ ok: true, phase: gameState.phase });
});

app.post('/api/admin/halving', (_req, res) => {
  triggerHalving();
  res.json({ ok: true, reward: gameState.currentBlockReward });
});

app.post('/api/admin/difficulty', (req, res) => {
  const delta = req.body?.delta;
  if (typeof delta !== 'number' || !Number.isFinite(delta)) {
    res.status(400).json({ error: 'Invalid delta' });
    return;
  }
  if (delta > 0) gameState.difficultyPrefix += '0';
  else if (delta < 0 && gameState.difficultyPrefix.length > 1) gameState.difficultyPrefix = gameState.difficultyPrefix.slice(0, -1);
  io.emit('difficulty_changed', { difficultyPrefix: gameState.difficultyPrefix });
  persistAsync('saveGameState', saveGameState(gameState));
  res.json({ ok: true, difficultyPrefix: gameState.difficultyPrefix });
});

app.get('/api/admin/telemetry', (_req, res) => {
  res.json({
    phase: gameState.phase,
    playerCount: players.size,
    blockHeight: gameState.blockHeight,
    candleIndex: gameState.candleIndex,
    totalCandles: gameState.candles.length,
    difficultyPrefix: gameState.difficultyPrefix,
    currentBlockReward: gameState.currentBlockReward,
    dbConnected: isDbConnected(),
    leaderboard: getLeaderboard().slice(0, 10),
  });
});

app.get('/api/admin/results', async (_req, res) => {
  try {
    const results = await getRecentResults(20);
    res.json({ results });
  } catch {
    res.status(500).json({ error: 'Failed to load results' });
  }
});

// ── Socket.io ─────────────────────────────────────────────────────────────────
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

io.on('connection', (socket: Socket) => {

  socket.on('join', (payload: unknown) => {
    if (!payload || typeof payload !== 'object') return;
    const rawUsername = (payload as { username?: unknown }).username;
    const rawToken = (payload as { sessionToken?: unknown }).sessionToken;
    if (typeof rawUsername !== 'string') return;
    const username = rawUsername.trim();
    if (username.length < 2 || username.length > 20) {
      socket.emit('join_error', { message: 'Username must be between 2 and 20 characters.' });
      return;
    }

    const existingTokenHash = playerTokenHashes.get(username);
    let activeToken: string;
    if (players.has(username)) {
      const providedToken = typeof rawToken === 'string' ? rawToken : '';
      const providedHash = providedToken ? sha256(providedToken) : '';
      if (!existingTokenHash || !providedHash || !secretsEqual(providedHash, existingTokenHash)) {
        socket.emit('join_error', { message: 'Username is already taken in this session.' });
        return;
      }
      players.get(username)!.id = socket.id;
      activeToken = providedToken;
    } else {
      activeToken = crypto.randomBytes(24).toString('hex');
      const tokenHash = sha256(activeToken);
      playerTokenHashes.set(username, tokenHash);
      const newPlayer: Player = {
        id: socket.id, username,
        coinBalance: 0, usdBalance: 0,
        hashRateLevel: 1, blocksMined: 0, bestSellPrice: 0,
        totalFeesEarned: 0, trades: [],
      };
      players.set(username, newPlayer);
      persistAsync('savePlayer', savePlayer(newPlayer, tokenHash));
    }

    socketToUsername.set(socket.id, username);
    socket.emit('session_established', { username, sessionToken: activeToken });

    const ts = playerTamperState.get(username);
    socket.emit('game_state', {
      phase: gameState.phase,
      difficultyPrefix: gameState.difficultyPrefix,
      currentBlockReward: gameState.currentBlockReward,
      latestBlock: currentTip(),
      recentBlocks: gameState.chain.slice(-10),
      candleIndex: gameState.candleIndex,
      candles: gameState.candles.slice(0, gameState.candleIndex + 1),
      pendingTamperChallenge: ts && !ts.resolved ? ts.challenge : null,
      tierConfig: TIER_CONFIG,
      mempool: gameState.currentMempool,
      ledger: gameState.currentLedger,
      defaultSelectedTxIds: gameState.defaultSelectedTxIds,
    });
    socket.emit('player_state', publicPlayer(players.get(username)!));
    io.emit('player_count', players.size);
    io.emit('leaderboard', getLeaderboard());
  });

  socket.on('submit_block', (payload: unknown) => {
    if (!payload || typeof payload !== 'object') return;
    const { nonce, selectedTxIds, index: clientIndex, previousHash: clientPrevHash } = payload as {
      nonce?: unknown; selectedTxIds?: unknown; index?: unknown; previousHash?: unknown;
    };
    const username = socketToUsername.get(socket.id);
    if (!username || gameState.phase !== 'MINING') return;
    if (typeof nonce !== 'number' || !Number.isInteger(nonce) || nonce < 0 || nonce > 2_000_000_000) return;

    const player = players.get(username);
    if (!player) return;

    const lockoutUntil = playerLockouts.get(username) ?? 0;
    if (Date.now() < lockoutUntil) {
      const remaining = Math.ceil((lockoutUntil - Date.now()) / 1000);
      socket.emit('block_rejected', { reason: `Mining locked for ${remaining}s` });
      return;
    }

    const ts = playerTamperState.get(username);
    if (ts && !ts.resolved) { socket.emit('block_rejected', { reason: 'unresolved tamper challenge' }); return; }

    const tip = currentTip();
    const index = tip.index + 1;
    const previousHash = tip.hash;

    if (clientIndex !== undefined && clientIndex !== index) {
      socket.emit('block_rejected', { reason: `wrong index: got ${clientIndex}, expected ${index}` });
      return;
    }
    if (clientPrevHash !== undefined && clientPrevHash !== previousHash) {
      socket.emit('block_rejected', { reason: 'wrong prevHash' });
      return;
    }

    // Resolve unique selected txs from current mempool (max 4)
    const rawIds = Array.isArray(selectedTxIds) ? selectedTxIds.filter((x): x is string => typeof x === 'string') : [];
    const ids = Array.from(new Set(rawIds)).slice(0, 4);
    const selectedTxs: MempoolTx[] = ids
      .map(id => gameState.currentMempool.find(t => t.id === id))
      .filter((t): t is MempoolTx => !!t);

    if (selectedTxs.length !== ids.length) {
      socket.emit('block_rejected', { reason: 'stale mempool transactions — round already advanced' });
      return;
    }

    // Validate all four node rules in order:
    // 1. Signature matches sender
    // 2. Input amount <= confirmed ledger balance
    // 3. Fee >= 0 (output <= input)
    // 4. No duplicate utxoId within the block
    let validationError: string | null = null;
    const seenUtxos = new Set<string>();

    for (const tx of selectedTxs) {
      if (tx.signedBy !== tx.sender) {
        validationError = `Rejected (Invalid Signature): This transaction was signed by ${tx.signedBy}, not ${tx.sender}!`;
        break;
      }
      const confirmedBalance = gameState.currentLedger[tx.sender] ?? 0;
      if (tx.inputAmount > confirmedBalance) {
        validationError = `Rejected (Insufficient Funds): ${tx.sender} only had ${confirmedBalance} coins in the Confirmed Ledger, but tried to spend ${tx.inputAmount}!`;
        break;
      }
      if (tx.fee < 0 || tx.outputAmount > tx.inputAmount) {
        validationError = `Rejected (Invalid Fee): Output (${tx.outputAmount}) cannot exceed Input (${tx.inputAmount})!`;
        break;
      }
      if (seenUtxos.has(tx.utxoId)) {
        validationError = `Rejected (Double Spend): ${tx.utxoId} was spent twice in your block!`;
        break;
      }
      seenUtxos.add(tx.utxoId);
    }

    if (validationError) {
      playerLockouts.set(username, Date.now() + 8_000);
      socket.emit('mining_error', { message: validationError });
      socket.emit('block_rejected', { reason: validationError });
      socket.emit('mining_lockout', { seconds: 8, message: validationError });
      return;
    }

    // Recompute merkle root and block hash server-side
    const merkleRoot = computeMerkleRoot(selectedTxs);
    const hash = hashBlock({ index, previousHash, merkleRoot, nonce });

    console.log(`[server] submit_block from ${username}: index=${index} tip=${tip.index} hash=${hash.slice(0, 8)}`);

    // Check hash meets at least tier 1
    let matchedLevel = 0;
    for (const [lvl, cfg] of Object.entries(TIER_CONFIG)) {
      if (hash.startsWith(cfg.prefix)) matchedLevel = parseInt(lvl);
    }
    if (matchedLevel === 0) { socket.emit('block_rejected', { reason: `hash ${hash.slice(0, 8)} meets no tier` }); return; }

    const subsidy = parseFloat((tierForLevel(matchedLevel).reward * (gameState.currentBlockReward / 50)).toFixed(4));
    const totalFees = parseFloat(selectedTxs.reduce((s, t) => s + t.fee, 0).toFixed(4));
    const reward = parseFloat((subsidy + totalFees).toFixed(4));

    const newBlock: Block = {
      index, timestamp: Date.now(), previousHash, merkleRoot,
      transactions: selectedTxs, nonce, hash,
      miner: username, subsidy, totalFees, reward,
    };

    gameState.chain.push(newBlock);
    gameState.blockHeight = index;
    player.coinBalance = parseFloat((player.coinBalance + reward).toFixed(4));
    player.blocksMined += 1;
    player.totalFeesEarned = parseFloat((player.totalFeesEarned + totalFees).toFixed(4));

    recordBlockTime(newBlock.timestamp);
    const suggested = suggestDifficulty(gameState.difficultyPrefix);
    if (suggested !== gameState.difficultyPrefix) {
      gameState.difficultyPrefix = suggested;
      io.emit('difficulty_changed', { difficultyPrefix: gameState.difficultyPrefix });
    }

    console.log(`[server] ACCEPTED block #${newBlock.index} by ${username}, subsidy=${subsidy}, fees=${totalFees}, reward=${reward}`);
    persistAsync('saveBlock', saveBlock(newBlock));
    persistAsync('savePlayer', savePlayer(player));
    io.emit('new_block', {
      block: newBlock,
      difficultyPrefix: gameState.difficultyPrefix,
      currentBlockReward: gameState.currentBlockReward,
    });
    socket.emit('player_state', publicPlayer(player));
    io.emit('leaderboard', getLeaderboard());

    // Refresh mempool and start next block round
    refreshMempool();

    if (newBlock.index % 5 === 0) {
      const { challenge, validIsA } = buildTamperChallenge(newBlock.index + 1, newBlock.hash);
      playerTamperState.set(username, { challenge, validIsA, resolved: false });
      socket.emit('tamper_challenge', challenge);
    }
  });

  socket.on('resolve_tamper', (payload: unknown) => {
    if (!payload || typeof payload !== 'object') return;
    const { choseA } = payload as { choseA?: unknown };
    if (typeof choseA !== 'boolean') return;
    const username = socketToUsername.get(socket.id);
    if (!username) return;
    const ts = playerTamperState.get(username);
    if (!ts || ts.resolved) return;
    ts.resolved = true;
    const choseValid = ts.validIsA ? choseA : !choseA;
    if (!choseValid) {
      playerLockouts.set(username, Date.now() + 10_000);
      socket.emit('tamper_penalty', { seconds: 10 });
    } else {
      socket.emit('tamper_cleared');
    }
  });

  socket.on('upgrade_miner', (payload: unknown) => {
    if (!payload || typeof payload !== 'object') return;
    const { level } = payload as { level?: unknown };
    if (typeof level !== 'number' || !Number.isInteger(level)) return;
    const username = socketToUsername.get(socket.id);
    if (!username || gameState.phase !== 'MINING') return;
    const player = players.get(username);
    if (!player) return;
    const costs: Record<number, number> = { 2: 30, 3: 80, 4: 200 };
    if (!Object.prototype.hasOwnProperty.call(costs, level)) return;
    const cost = costs[level];
    if (player.hashRateLevel >= level) return;
    if (player.coinBalance < cost) { socket.emit('error', { msg: 'Not enough coins' }); return; }
    player.coinBalance = parseFloat((player.coinBalance - cost).toFixed(4));
    player.hashRateLevel = level;
    persistAsync('savePlayer', savePlayer(player));
    socket.emit('player_state', publicPlayer(player));
  });

  socket.on('trade', (payload: unknown) => {
    if (!payload || typeof payload !== 'object') return;
    const { type, coins } = payload as { type?: unknown; coins?: unknown };
    if (type !== 'BUY' && type !== 'SELL') return;
    const username = socketToUsername.get(socket.id);
    if (!username || gameState.phase !== 'TRADING') return;
    if (typeof coins !== 'number' || !Number.isFinite(coins) || coins <= 0) return;
    const player = players.get(username);
    if (!player) return;
    const price = gameState.candles[gameState.candleIndex]?.close;
    if (!price || !Number.isFinite(price) || price <= 0) return;

    if (type === 'SELL') {
      const actualCoins = Math.min(coins, player.coinBalance);
      if (actualCoins <= 0) return;
      const usd = parseFloat((actualCoins * price).toFixed(2));
      player.coinBalance = parseFloat(Math.max(0, player.coinBalance - actualCoins).toFixed(4));
      player.usdBalance = parseFloat((player.usdBalance + usd).toFixed(2));
      if (price > player.bestSellPrice) player.bestSellPrice = price;
      player.trades.push({ time: Date.now(), type: 'SELL', price, coins: actualCoins, usd });
    } else if (type === 'BUY') {
      const maxAffordable = Math.floor((player.usdBalance / price) * 10000) / 10000;
      const requested = Math.min(parseFloat(coins.toFixed(4)), maxAffordable);
      if (requested <= 0) return;
      const usd = Math.min(player.usdBalance, parseFloat((requested * price).toFixed(2)));
      player.usdBalance = parseFloat(Math.max(0, player.usdBalance - usd).toFixed(2));
      player.coinBalance = parseFloat((player.coinBalance + requested).toFixed(4));
      player.trades.push({ time: Date.now(), type: 'BUY', price, coins: requested, usd });
    }

    persistAsync('savePlayer', savePlayer(player));
    socket.emit('player_state', publicPlayer(player));
    io.emit('leaderboard', getLeaderboard());
  });

  socket.on('disconnect', () => {
    socketToUsername.delete(socket.id);
    io.emit('player_count', players.size);
  });
});

// ── Phase Transitions ─────────────────────────────────────────────────────────
function transitionTo(phase: GamePhase) {
  gameState.phase = phase;
  io.emit('phase_change', { phase });

  if (phase === 'MINING') {
    refreshMempool();
  }

  if (phase === 'TRADING') {
    gameState.candles = generateCandles(Math.floor(Date.now() / 1000));
    gameState.candleIndex = -1;
    startCandleEmitter();
  }

  if (phase === 'ENDED') {
    if (candleTimer) clearInterval(candleTimer);
    liquidateAll();
    const leaderboard = getLeaderboard();
    io.emit('final_leaderboard', leaderboard);

    const finalPrice = gameState.candles[gameState.candleIndex]?.close ?? 0;
    const topMiner = [...leaderboard].sort((a, b) => b.blocksMined - a.blocksMined)[0] ?? null;
    const bestMarketTimer = [...leaderboard].sort((a, b) => b.bestSellPrice - a.bestSellPrice)[0] ?? null;
    const topFeeCollector = [...leaderboard].sort((a, b) => b.totalFeesEarned - a.totalFeesEarned)[0] ?? null;

    persistAsync(
      'saveAllPlayers',
      saveAllPlayers([...players.values()].map(player => ({ player }))),
    );
    persistAsync(
      'saveGameResult',
      saveGameResult({
        endedAt: new Date(),
        blockHeight: gameState.blockHeight,
        halvingCount: gameState.halvingCount,
        difficultyPrefix: gameState.difficultyPrefix,
        finalPrice,
        playerCount: leaderboard.length,
        leaderboard,
        awards: {
          winner: leaderboard[0] ?? null,
          topMiner,
          bestMarketTimer,
          topFeeCollector,
        },
      }),
    );
  }

  persistAsync('saveGameState', saveGameState(gameState));
}

function triggerHalving() {
  gameState.currentBlockReward = parseFloat((gameState.currentBlockReward / 2).toFixed(4));
  gameState.halvingCount += 1;
  io.emit('halving', { newReward: gameState.currentBlockReward, halvingCount: gameState.halvingCount });
  persistAsync('saveGameState', saveGameState(gameState));
}

function startCandleEmitter() {
  if (candleTimer) clearInterval(candleTimer);
  candleTimer = setInterval(() => {
    gameState.candleIndex += 1;
    if (gameState.candleIndex >= gameState.candles.length) {
      clearInterval(candleTimer!);
      transitionTo('ENDED');
      return;
    }
    io.emit('new_candle', { candle: gameState.candles[gameState.candleIndex], candleIndex: gameState.candleIndex });
    persistAsync('saveGameState', saveGameState(gameState));
  }, 5000);
}

function liquidateAll() {
  const finalPrice = gameState.candles[gameState.candleIndex]?.close ?? 0;
  for (const player of players.values()) {
    if (player.coinBalance > 0) {
      player.usdBalance = parseFloat((player.usdBalance + player.coinBalance * finalPrice).toFixed(2));
      player.coinBalance = 0;
    }
  }
}

setInterval(saveBackup, 10000);

async function bootstrap() {
  const connected = await connectDatabase();
  if (connected) {
    try {
      const persisted = await loadPersistedState();
      if (persisted.blocks.length > 0) {
        gameState.chain = persisted.blocks;
      } else {
        await saveBlock(gameState.chain[0]);
      }

      if (persisted.gameState) {
        gameState = {
          ...gameState,
          ...persisted.gameState,
          chain: persisted.blocks.length > 0 ? persisted.blocks : gameState.chain,
          pendingTamperChallenge: null,
        };
      } else {
        await saveGameState(gameState);
      }

      for (const p of persisted.players) {
        const { sessionTokenHash, updatedAt: _ignoredUpdated, ...playerFields } = p;
        players.set(p.username, { ...playerFields, id: '' });
        if (sessionTokenHash) {
          playerTokenHashes.set(p.username, sessionTokenHash);
        }
      }

      if (gameState.phase === 'TRADING' && gameState.candles.length > 0) {
        startCandleEmitter();
      }
      console.log(`[db] Restored ${persisted.players.length} players and ${gameState.chain.length} blocks.`);
    } catch (err) {
      console.error('[db] Failed to restore persisted state:', err instanceof Error ? err.message : err);
    }
  }

  server.listen(PORT, () => console.log(`Hash & Cash server running on :${PORT}`));
}

process.on('SIGINT', async () => {
  await closeDatabase();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  await closeDatabase();
  process.exit(0);
});

bootstrap();
