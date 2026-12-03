import crypto from 'crypto';
import { Block, TamperChallenge } from './types';

// Per-level mining tiers — easier targets for lower levels, bigger rewards for harder ones
export const TIER_CONFIG: Record<number, { prefix: string; reward: number }> = {
  1: { prefix: '0',    reward: 5  },
  2: { prefix: '00',   reward: 15 },
  3: { prefix: '000',  reward: 35 },
  4: { prefix: '0000', reward: 80 },
};

export function tierForLevel(level: number): { prefix: string; reward: number } {
  return TIER_CONFIG[level] ?? TIER_CONFIG[1];
}

export function sha256(data: string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function hashBlock(block: Partial<Block>): string {
  const payload = JSON.stringify({
    index: block.index,
    previousHash: block.previousHash,
    transactions: block.transactions,
    nonce: block.nonce,
  });
  return sha256(payload);
}

export function verifyBlock(block: Partial<Block>, difficultyPrefix: string): boolean {
  const hash = hashBlock(block);
  return hash.startsWith(difficultyPrefix) && hash === block.hash;
}

export function verifyBlockForLevel(block: Partial<Block>, level: number): boolean {
  const { prefix } = tierForLevel(level);
  return verifyBlock(block, prefix);
}

export function createGenesisBlock(): Block {
  const block: Block = {
    index: 0,
    timestamp: Date.now(),
    previousHash: '0000000000000000000000000000000000000000000000000000000000000000',
    transactions: { Genesis: 0 },
    nonce: 0,
    hash: '',
    miner: 'system',
    reward: 0,
  };
  block.hash = hashBlock(block);
  return block;
}

const NAMES = ['Alice', 'Bob', 'Charlie', 'Dave', 'Eve', 'Frank'];

function randomTransactions(): Record<string, number> {
  const txs: Record<string, number> = {};
  const count = 2 + Math.floor(Math.random() * 3);
  for (let i = 0; i < count; i++) {
    txs[NAMES[i]] = Math.floor(Math.random() * 200) + 10;
  }
  return txs;
}

function tamperedTransactions(): Record<string, number> {
  const txs = randomTransactions();
  const keys = Object.keys(txs);
  txs[keys[0]] = -(Math.floor(Math.random() * 50) + 5);
  return txs;
}

export function buildTamperChallenge(nextIndex: number, previousHash: string): TamperChallenge {
  const validTxs = randomTransactions();
  const tamperedTxs = tamperedTransactions();
  const validIsA = Math.random() > 0.5;

  const base = { index: nextIndex, previousHash, nonce: 0 };
  return {
    blockIndex: nextIndex,
    validBlock: { ...base, transactions: validTxs },
    tamperedBlock: { ...base, transactions: tamperedTxs },
    validIsA,
  };
}

// Auto-difficulty: track last 5 block timestamps
const recentBlockTimes: number[] = [];

export function recordBlockTime(ts: number): void {
  recentBlockTimes.push(ts);
  if (recentBlockTimes.length > 6) recentBlockTimes.shift();
}

export function suggestDifficulty(current: string): string {
  if (recentBlockTimes.length < 6) return current;
  const intervals: number[] = [];
  for (let i = 1; i < recentBlockTimes.length; i++) {
    intervals.push((recentBlockTimes[i] - recentBlockTimes[i - 1]) / 1000);
  }
  const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
  if (avg < 15 && current.length < 4) return current + '0';
  if (avg > 45 && current.length > 1) return current.slice(0, -1);
  return current;
}
