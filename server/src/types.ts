export type GamePhase = 'LOBBY' | 'MINING' | 'TRANSITION' | 'TRADING' | 'ENDED';

export interface Player {
  id: string;
  username: string;
  coinBalance: number;
  usdBalance: number;
  hashRateLevel: number;
  blocksMined: number;
  bestSellPrice: number;
  trades: TradeRecord[];
}

export interface Block {
  index: number;
  timestamp: number;
  previousHash: string;
  transactions: Record<string, number>;
  isTampered?: boolean;
  nonce: number;
  hash: string;
  miner: string;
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
}

export interface TamperChallenge {
  blockIndex: number;
  validBlock: Partial<Block>;
  tamperedBlock: Partial<Block>;
  validIsA: boolean; // true = Block A is valid, false = Block B is valid
}

export interface LeaderboardEntry {
  username: string;
  usdBalance: number;
  coinBalance: number;
  blocksMined: number;
  bestSellPrice: number;
}
