export type GamePhase = 'LOBBY' | 'MINING' | 'TRANSITION' | 'TRADING' | 'ENDED';

export interface MempoolTx {
  id: string;
  utxoId: string;
  sender: string;
  recipient: string;
  signedBy: string;
  signatureHex: string;
  inputAmount: number;
  outputAmount: number;
  fee: number;
}

export interface Player {
  id: string;
  username: string;
  coinBalance: number;
  usdBalance: number;
  hashRateLevel: number;
  blocksMined: number;
  bestSellPrice: number;
  totalFeesEarned: number;
  trades: TradeRecord[];
}

export interface Block {
  index: number;
  timestamp: number;
  previousHash: string;
  merkleRoot: string;
  transactions: MempoolTx[];
  nonce: number;
  hash: string;
  miner: string;
  subsidy: number;
  totalFees: number;
  reward: number;
}

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TradeRecord {
  time: number;
  type: 'BUY' | 'SELL';
  price: number;
  coins: number;
  usd: number;
}

export interface GameState {
  phase: GamePhase;
  difficultyPrefix: string;
  currentBlockReward: number;
  blockHeight: number;
  chain: Block[];
  halvingCount: number;
  candleIndex: number;
  candles: Candle[];
  pendingTamperChallenge: TamperChallenge | null;
  currentMempool: MempoolTx[];
  currentLedger: Record<string, number>;
  defaultSelectedTxIds: string[];
}

export interface TamperBlockCandidate {
  index: number;
  previousHash: string;
  merkleRoot: string;
  nonce: number;
  transactions: Record<string, number>;
}

export interface TamperChallenge {
  blockIndex: number;
  blockA: TamperBlockCandidate;
  blockB: TamperBlockCandidate;
}

export interface ServerTamperChallenge {
  challenge: TamperChallenge;
  validIsA: boolean;
}

export interface LeaderboardEntry {
  username: string;
  usdBalance: number;
  coinBalance: number;
  blocksMined: number;
  bestSellPrice: number;
  totalFeesEarned: number;
}
