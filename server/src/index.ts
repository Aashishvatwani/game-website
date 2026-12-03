import express from 'express';
import http from 'http';
import { Server, Socket } from 'socket.io';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

import { GamePhase, Player, Block, GameState, LeaderboardEntry, MempoolTx } from './types';
import {
  hashBlock, computeMerkleRoot, tierForLevel, TIER_CONFIG, createGenesisBlock,
  buildTamperChallenge, recordBlockTime, suggestDifficulty, generateMempoolRound,
} from './blockchain';
import { generateCandles } from './marketData';

dotenv.config();

const ADMIN_SECRET = process.env.ADMIN_SECRET || 'admin123';
const PORT = parseInt(process.env.PORT || '3001');
const BACKUP_PATH = path.join(__dirname, '../../backup/state.json');

// ── State ─────────────────────────────────────────────────────────────────────
const players = new Map<string, Player>();
const socketToUsername = new Map<string, string>();
const playerTamperState = new Map<string, { challenge: ReturnType<typeof buildTamperChallenge>; resolved: boolean }>();
const playerLockouts = new Map<string, number>();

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
  fs.writeFile(BACKUP_PATH, JSON.stringify(data), () => {});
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
}

// ── Express ───────────────────────────────────────────────────────────────────
const app = express();
app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => res.json({ ok: true }));

app.use('/api/admin', (req, res, next) => {
  if (req.headers['x-admin-secret'] !== ADMIN_SECRET) { res.status(401).json({ error: 'Unauthorized' }); return; }
  next();
});

app.post('/api/admin/phase', (req, res) => {
  const { phase } = req.body as { phase: GamePhase };
  transitionTo(phase);
  res.json({ ok: true, phase: gameState.phase });
});

app.post('/api/admin/halving', (_req, res) => {
  triggerHalving();
  res.json({ ok: true, reward: gameState.currentBlockReward });
});

app.post('/api/admin/difficulty', (req, res) => {
  const { delta } = req.body as { delta: number };
  if (delta > 0) gameState.difficultyPrefix += '0';
  else if (gameState.difficultyPrefix.length > 1) gameState.difficultyPrefix = gameState.difficultyPrefix.slice(0, -1);
  io.emit('difficulty_changed', { difficultyPrefix: gameState.difficultyPrefix });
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
    leaderboard: getLeaderboard().slice(0, 10),
  });
});

// ── Socket.io ─────────────────────────────────────────────────────────────────
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

io.on('connection', (socket: Socket) => {

  socket.on('join', ({ username }: { username: string }) => {
    socketToUsername.set(socket.id, username);

    if (!players.has(username)) {
      players.set(username, {
        id: socket.id, username,
        coinBalance: 0, usdBalance: 0,
        hashRateLevel: 1, blocksMined: 0, bestSellPrice: 0,
        totalFeesEarned: 0, trades: [],
      });
    } else {
      players.get(username)!.id = socket.id;
    }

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

  socket.on('submit_block', ({ nonce, selectedTxIds, index: clientIndex, previousHash: clientPrevHash }: {
    nonce: number; selectedTxIds: string[]; index?: number; previousHash?: string;
  }) => {
    const username = socketToUsername.get(socket.id);
    if (!username || gameState.phase !== 'MINING') return;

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
    const ids = Array.from(new Set(selectedTxIds ?? [])).slice(0, 4);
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

    console.log(`[server] submit_block from ${username}: index=${index} tip=${tip.index} hash=${hash.slice(0,8)}`);

    // Check hash meets at least tier 1
    let matchedLevel = 0;
    for (const [lvl, cfg] of Object.entries(TIER_CONFIG)) {
      if (hash.startsWith(cfg.prefix)) matchedLevel = parseInt(lvl);
    }
    if (matchedLevel === 0) { socket.emit('block_rejected', { reason: `hash ${hash.slice(0,8)} meets no tier` }); return; }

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
    player.coinBalance += reward;
    player.blocksMined += 1;
    player.totalFeesEarned += totalFees;

    recordBlockTime(newBlock.timestamp);
    const suggested = suggestDifficulty(gameState.difficultyPrefix);
    if (suggested !== gameState.difficultyPrefix) {
      gameState.difficultyPrefix = suggested;
      io.emit('difficulty_changed', { difficultyPrefix: gameState.difficultyPrefix });
    }

    console.log(`[server] ACCEPTED block #${newBlock.index} by ${username}, subsidy=${subsidy}, fees=${totalFees}, reward=${reward}`);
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
      const challenge = buildTamperChallenge(newBlock.index + 1, newBlock.hash);
      playerTamperState.set(username, { challenge, resolved: false });
      socket.emit('tamper_challenge', challenge);
    }
  });

  socket.on('resolve_tamper', ({ choseValid }: { choseValid: boolean }) => {
    const username = socketToUsername.get(socket.id);
    if (!username) return;
    const ts = playerTamperState.get(username);
    if (!ts) return;
    ts.resolved = true;
    if (!choseValid) {
      playerLockouts.set(username, Date.now() + 10_000);
      socket.emit('tamper_penalty', { seconds: 10 });
    } else socket.emit('tamper_cleared');
  });

  socket.on('upgrade_miner', ({ level }: { level: number }) => {
    const username = socketToUsername.get(socket.id);
    if (!username || gameState.phase !== 'MINING') return;
    const player = players.get(username);
    if (!player) return;
    const costs: Record<number, number> = { 2: 30, 3: 80, 4: 200 };
    const cost = costs[level];
    if (!cost || player.hashRateLevel >= level) return;
    if (player.coinBalance < cost) { socket.emit('error', { msg: 'Not enough coins' }); return; }
    player.coinBalance -= cost;
    player.hashRateLevel = level;
    socket.emit('player_state', publicPlayer(player));
  });

  socket.on('trade', ({ type, coins }: { type: 'BUY' | 'SELL'; coins: number }) => {
    const username = socketToUsername.get(socket.id);
    if (!username || gameState.phase !== 'TRADING') return;
    if (!Number.isFinite(coins) || coins <= 0) return;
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
    io.emit('final_leaderboard', getLeaderboard());
  }
}

function triggerHalving() {
  gameState.currentBlockReward = parseFloat((gameState.currentBlockReward / 2).toFixed(4));
  gameState.halvingCount += 1;
  io.emit('halving', { newReward: gameState.currentBlockReward, halvingCount: gameState.halvingCount });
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
  }, 5000);
}

function liquidateAll() {
  const finalPrice = gameState.candles[gameState.candleIndex]?.close ?? 0;
  for (const player of players.values()) {
    if (player.coinBalance > 0) {
      player.usdBalance += parseFloat((player.coinBalance * finalPrice).toFixed(2));
      player.coinBalance = 0;
    }
  }
}

setInterval(saveBackup, 10000);
server.listen(PORT, () => console.log(`Hash & Cash server running on :${PORT}`));
