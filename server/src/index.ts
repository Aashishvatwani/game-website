import express from 'express';
import http from 'http';
import { Server, Socket } from 'socket.io';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

import { GamePhase, Player, Block, GameState, LeaderboardEntry } from './types';
import {
  hashBlock, verifyBlockForLevel, tierForLevel, TIER_CONFIG, createGenesisBlock,
  buildTamperChallenge, recordBlockTime, suggestDifficulty,
} from './blockchain';
import { generateCandles } from './marketData';

dotenv.config();

const ADMIN_SECRET = process.env.ADMIN_SECRET || 'admin123';
const PORT = parseInt(process.env.PORT || '3001');
const BACKUP_PATH = path.join(__dirname, '../../backup/state.json');

// ── State ─────────────────────────────────────────────────────────────────────
const players = new Map<string, Player>();
const socketToUsername = new Map<string, string>();
// Per-player tamper challenge state (independent of global chain)
const playerTamperState = new Map<string, { challenge: ReturnType<typeof buildTamperChallenge>; resolved: boolean }>();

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
        hashRateLevel: 1, blocksMined: 0, bestSellPrice: 0, trades: [],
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
    });
    socket.emit('player_state', publicPlayer(players.get(username)!));
    io.emit('player_count', players.size);
    io.emit('leaderboard', getLeaderboard());
  });

  socket.on('submit_block', ({ nonce, transactions, previousHash, index }: {
    nonce: number; transactions: Record<string, number>; previousHash: string; index: number;
  }) => {
    const username = socketToUsername.get(socket.id);
    if (!username || gameState.phase !== 'MINING') return;

    const player = players.get(username);
    if (!player) return;

    // Block if this player has an unresolved tamper challenge
    const ts = playerTamperState.get(username);
    if (ts && !ts.resolved) { socket.emit('block_rejected', { reason: 'unresolved tamper challenge' }); return; }

    const tip = currentTip();
    // Must be building on the current chain tip
    console.log(`[server] submit_block from ${username}: index=${index} tip=${tip.index} prevHash=${previousHash.slice(0,8)} tipHash=${tip.hash.slice(0,8)}`);
    if (index !== tip.index + 1) { console.log('[server] REJECTED: wrong index'); socket.emit('block_rejected', { reason: `wrong index: got ${index}, expected ${tip.index + 1}` }); return; }
    if (previousHash !== tip.hash) { console.log('[server] REJECTED: wrong previousHash'); socket.emit('block_rejected', { reason: `wrong prevHash: got ${previousHash.slice(0,8)}, tip is ${tip.hash.slice(0,8)}` }); return; }

    const candidate: Partial<Block> = {
      index, previousHash, transactions, nonce,
      hash: hashBlock({ index, previousHash, transactions, nonce }),
    };

    // Reward the hardest tier the hash actually satisfies
    let matchedLevel = 0;
    for (const [lvl, cfg] of Object.entries(TIER_CONFIG)) {
      if (candidate.hash!.startsWith(cfg.prefix)) matchedLevel = parseInt(lvl);
    }
    if (matchedLevel === 0) { console.log('[server] REJECTED: hash does not meet any tier', candidate.hash?.slice(0,8)); socket.emit('block_rejected', { reason: `hash ${candidate.hash?.slice(0,8)} meets no tier` }); return; }

    const { reward } = tierForLevel(matchedLevel);
    const halvingMultiplier = gameState.currentBlockReward / 50;
    const actualReward = parseFloat((reward * halvingMultiplier).toFixed(4));

    const newBlock: Block = {
      index, timestamp: Date.now(), previousHash, transactions,
      nonce, hash: candidate.hash!, miner: username, reward: actualReward,
    };

    gameState.chain.push(newBlock);
    gameState.blockHeight = index;
    player.coinBalance += actualReward;
    player.blocksMined += 1;

    recordBlockTime(newBlock.timestamp);
    const suggested = suggestDifficulty(gameState.difficultyPrefix);
    if (suggested !== gameState.difficultyPrefix) {
      gameState.difficultyPrefix = suggested;
      io.emit('difficulty_changed', { difficultyPrefix: gameState.difficultyPrefix });
    }

    console.log(`[server] ACCEPTED block #${newBlock.index} by ${username}, tier=${matchedLevel}, reward=${actualReward}, hash=${newBlock.hash.slice(0,8)}`);
    // Broadcast new block to ALL players so everyone's latestBlock updates
    io.emit('new_block', {
      block: newBlock,
      difficultyPrefix: gameState.difficultyPrefix,
      currentBlockReward: gameState.currentBlockReward,
    });
    socket.emit('player_state', publicPlayer(player));
    io.emit('leaderboard', getLeaderboard());

    // Every 5th block: give THIS player a personal tamper challenge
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
      socket.emit('tamper_penalty', { seconds: 10 });
    } else {
      socket.emit('tamper_cleared');
    }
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
    const player = players.get(username);
    if (!player) return;

    const price = gameState.candles[gameState.candleIndex]?.close;
    if (!price) return;

    if (type === 'SELL') {
      const actualCoins = Math.min(coins, player.coinBalance);
      if (actualCoins <= 0) return;
      const usd = parseFloat((actualCoins * price).toFixed(2));
      player.coinBalance -= actualCoins;
      player.usdBalance += usd;
      if (price > player.bestSellPrice) player.bestSellPrice = price;
      player.trades.push({ time: Date.now(), type: 'SELL', price, coins: actualCoins, usd });
    } else if (type === 'BUY') {
      const requested = Math.min(coins, parseFloat((player.usdBalance / price).toFixed(4)));
      if (requested <= 0) return;
      const usd = parseFloat((requested * price).toFixed(2));
      player.usdBalance -= usd;
      player.coinBalance += requested;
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

// ── Backup ────────────────────────────────────────────────────────────────────
setInterval(saveBackup, 10000);

server.listen(PORT, () => console.log(`Hash & Cash server running on :${PORT}`));
