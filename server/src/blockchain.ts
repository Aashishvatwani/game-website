import crypto from 'crypto';
import { Block, MempoolTx, ServerTamperChallenge } from './types';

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

export function computeMerkleRoot(txs: MempoolTx[]): string {
  if (txs.length === 0) return sha256('EMPTY_BLOCK');
  let level = txs.map(tx => sha256(JSON.stringify(tx)));
  while (level.length > 1) {
    if (level.length % 2 === 1) {
      level.push(level[level.length - 1]);
    }
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      next.push(sha256(level[i] + level[i + 1]));
    }
    level = next;
  }
  return level[0];
}

export function hashBlock(block: { index: number; previousHash: string; merkleRoot: string; nonce: number }): string {
  return sha256(JSON.stringify({ index: block.index, previousHash: block.previousHash, merkleRoot: block.merkleRoot, nonce: block.nonce }));
}

export function createGenesisBlock(): Block {
  const merkleRoot = sha256('EMPTY_BLOCK');
  const block: Block = {
    index: 0, timestamp: Date.now(),
    previousHash: '0000000000000000000000000000000000000000000000000000000000000000',
    merkleRoot, transactions: [], nonce: 0, hash: '', miner: 'system',
    subsidy: 0, totalFees: 0, reward: 0,
  };
  block.hash = hashBlock(block);
  return block;
}

// ── Mempool & Confirmed Ledger ──────────────────────────────────────────────
const LEDGER_NAMES = ['Rahul', 'Alice', 'Dev', 'Maya'];
const NAMES = ['Alice', 'Bob', 'Charlie', 'Dave', 'Eve', 'Frank', 'Grace', 'Hank'];

type TrapType = 'INSUFFICIENT_FUNDS' | 'SIGNATURE_MISMATCH' | 'DOUBLE_SPEND' | 'NEGATIVE_FEE';
const TRAP_TYPES: TrapType[] = ['INSUFFICIENT_FUNDS', 'SIGNATURE_MISMATCH', 'DOUBLE_SPEND', 'NEGATIVE_FEE'];
let trapCursor = Math.floor(Math.random() * TRAP_TYPES.length);

function randInt(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function makeSigHex(seed: string): string {
  const h = sha256(seed);
  return `0x${h.slice(0, 4)}...${h.slice(-2)}`;
}

function pickRecipient(sender: string, pool: string[]): string {
  const others = pool.filter(n => n !== sender);
  return others[Math.floor(Math.random() * others.length)];
}

export interface MempoolRound {
  ledger: Record<string, number>;
  mempool: MempoolTx[];
  defaultSelectedTxIds: string[];
}

function makeTxId(): string {
  return `tx-${crypto.randomBytes(6).toString('hex')}`;
}

export function generateMempoolRound(): MempoolRound {
  const now = Date.now();
  const baseUtxo = randInt(100, 880);
  const shuffledChars = [...LEDGER_NAMES].sort(() => Math.random() - 0.5);
  const lowChar = shuffledChars[0];
  const highChars = shuffledChars.slice(1);

  const lowBalance = randInt(12, 18);
  const ledger: Record<string, number> = {
    [lowChar]: lowBalance,
    [highChars[0]]: randInt(30, 45),
    [highChars[1]]: randInt(40, 55),
    [highChars[2]]: randInt(45, 65),
  };

  const makeValidTx = (
    idx: number,
    sender: string,
    fee: number,
    utxoNum: number,
    maxAllowedInput?: number,
  ): MempoolTx => {
    const maxInput = Math.min(ledger[sender], maxAllowedInput ?? ledger[sender]);
    const minInput = Math.min(maxInput, fee + 4);
    const inputAmount = randInt(minInput, maxInput);
    const outputAmount = inputAmount - fee;
    const recipient = pickRecipient(sender, LEDGER_NAMES);
    return {
      id: makeTxId(),
      utxoId: `UTXO #${utxoNum}`,
      sender,
      recipient,
      signedBy: sender,
      signatureHex: makeSigHex(`${now}-${idx}-${sender}-${utxoNum}`),
      inputAmount,
      outputAmount,
      fee,
    };
  };

  // 5 Valid transactions across the 4 characters
  const halfCap = Math.floor(ledger[highChars[0]] / 2);
  const cardA = makeValidTx(0, highChars[0], randInt(2, 4), baseUtxo, halfCap);       // Modest fee (+2..+4)
  const cardB = makeValidTx(1, highChars[1], randInt(6, 9), baseUtxo + 1);   // High fee (+6..+9) — UTXO anchor for double-spend
  const cardC = makeValidTx(2, highChars[2], randInt(4, 6), baseUtxo + 2);   // Medium fee (+4..+6)
  const cardE = makeValidTx(3, lowChar, Math.min(lowBalance - 2, randInt(3, 5)), baseUtxo + 3); // Modest/medium fee (+3..+5)
  const cardF = makeValidTx(4, highChars[0], randInt(7, 9), baseUtxo + 4, halfCap);   // High fee (+7..+9)

  // 1 Subtle Trap Card (high temptation fee +10..+14, rotating types)
  const trapType = TRAP_TYPES[trapCursor % TRAP_TYPES.length];
  trapCursor += 1;

  let cardD: MempoolTx;
  const trapFee = randInt(10, 14);
  const trapUtxo = `UTXO #${baseUtxo + 5}`;

  if (trapType === 'INSUFFICIENT_FUNDS') {
    const inputAmount = lowBalance + randInt(7, 14);
    const outputAmount = inputAmount - trapFee;
    cardD = {
      id: makeTxId(),
      utxoId: trapUtxo,
      sender: lowChar,
      recipient: pickRecipient(lowChar, LEDGER_NAMES),
      signedBy: lowChar,
      signatureHex: makeSigHex(`${now}-trap-${lowChar}`),
      inputAmount,
      outputAmount,
      fee: trapFee,
    };
  } else if (trapType === 'SIGNATURE_MISMATCH') {
    const sender = highChars[2];
    const signer = pickRecipient(sender, LEDGER_NAMES);
    const inputAmount = randInt(trapFee + 5, ledger[sender]);
    cardD = {
      id: makeTxId(),
      utxoId: trapUtxo,
      sender,
      recipient: pickRecipient(sender, LEDGER_NAMES),
      signedBy: signer,
      signatureHex: makeSigHex(`${now}-trap-sig-${signer}`),
      inputAmount,
      outputAmount: inputAmount - trapFee,
      fee: trapFee,
    };
  } else if (trapType === 'DOUBLE_SPEND') {
    const sender = cardB.sender;
    const inputAmount = randInt(trapFee + 5, ledger[sender]);
    cardD = {
      id: makeTxId(),
      utxoId: cardB.utxoId, // Same UTXO as Card B!
      sender,
      recipient: pickRecipient(sender, LEDGER_NAMES),
      signedBy: sender,
      signatureHex: makeSigHex(`${now}-trap-ds-${sender}`),
      inputAmount,
      outputAmount: inputAmount - trapFee,
      fee: trapFee,
    };
  } else {
    // NEGATIVE_FEE
    const sender = highChars[1];
    const inputAmount = randInt(15, Math.min(28, ledger[sender]));
    const extra = randInt(10, 14);
    cardD = {
      id: makeTxId(),
      utxoId: trapUtxo,
      sender,
      recipient: pickRecipient(sender, LEDGER_NAMES),
      signedBy: sender,
      signatureHex: makeSigHex(`${now}-trap-neg-${sender}`),
      inputAmount,
      outputAmount: inputAmount + extra,
      fee: -extra,
    };
  }

  const mempool = [cardA, cardB, cardC, cardD, cardE, cardF].sort(() => Math.random() - 0.5);
  return {
    ledger,
    mempool,
    defaultSelectedTxIds: [cardA.id, cardC.id],
  };
}

export function generateMempool(): MempoolTx[] {
  return generateMempoolRound().mempool;
}

// ── Tamper Challenge ──────────────────────────────────────────────────────────
function randomTransactions(): Record<string, number> {
  const txs: Record<string, number> = {};
  const count = 2 + Math.floor(Math.random() * 3);
  for (let i = 0; i < count; i++) txs[NAMES[i]] = Math.floor(Math.random() * 200) + 10;
  return txs;
}

export function buildTamperChallenge(nextIndex: number, previousHash: string): ServerTamperChallenge {
  const validTxs = randomTransactions();
  const tamperedTxs = { ...randomTransactions() };
  const keys = Object.keys(tamperedTxs);
  tamperedTxs[keys[0]] = -(Math.floor(Math.random() * 50) + 5);
  const validIsA = Math.random() > 0.5;
  const base = { index: nextIndex, previousHash, merkleRoot: sha256('EMPTY_BLOCK'), nonce: 0 };
  const validBlock = { ...base, transactions: validTxs };
  const tamperedBlock = { ...base, transactions: tamperedTxs };
  return {
    challenge: {
      blockIndex: nextIndex,
      blockA: validIsA ? validBlock : tamperedBlock,
      blockB: validIsA ? tamperedBlock : validBlock,
    },
    validIsA,
  };
}

// ── Auto-difficulty ───────────────────────────────────────────────────────────
const recentBlockTimes: number[] = [];

export function recordBlockTime(ts: number): void {
  recentBlockTimes.push(ts);
  if (recentBlockTimes.length > 6) recentBlockTimes.shift();
}

export function suggestDifficulty(current: string): string {
  if (recentBlockTimes.length < 6) return current;
  const intervals: number[] = [];
  for (let i = 1; i < recentBlockTimes.length; i++)
    intervals.push((recentBlockTimes[i] - recentBlockTimes[i - 1]) / 1000);
  const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
  if (avg < 15 && current.length < 4) return current + '0';
  if (avg > 45 && current.length > 1) return current.slice(0, -1);
  return current;
}
