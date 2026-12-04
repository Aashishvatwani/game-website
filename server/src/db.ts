import { Collection, Db, MongoClient } from 'mongodb';
import { Block, GameState, LeaderboardEntry, Player } from './types';

export interface PersistedPlayer extends Omit<Player, 'id'> {
  sessionTokenHash?: string;
  updatedAt: Date;
}

export interface GameResultRecord {
  endedAt: Date;
  blockHeight: number;
  halvingCount: number;
  difficultyPrefix: string;
  finalPrice: number;
  playerCount: number;
  leaderboard: LeaderboardEntry[];
  awards: {
    winner: LeaderboardEntry | null;
    topMiner: LeaderboardEntry | null;
    bestMarketTimer: LeaderboardEntry | null;
    topFeeCollector: LeaderboardEntry | null;
  };
}

interface PersistedGameState extends Omit<GameState, 'chain' | 'pendingTamperChallenge'> {
  _id: string;
  updatedAt: Date;
}

interface PersistedBlock extends Block {
  _id: number;
}

let client: MongoClient | null = null;
let db: Db | null = null;

function stateCol(): Collection<PersistedGameState> | null {
  return db ? db.collection<PersistedGameState>('game_state') : null;
}

function blocksCol(): Collection<PersistedBlock> | null {
  return db ? db.collection<PersistedBlock>('blocks') : null;
}

function playersCol(): Collection<PersistedPlayer & { _id: string }> | null {
  return db ? db.collection<PersistedPlayer & { _id: string }>('players') : null;
}

function resultsCol(): Collection<GameResultRecord> | null {
  return db ? db.collection<GameResultRecord>('results') : null;
}

export function isDbConnected(): boolean {
  return db !== null;
}

export async function connectDatabase(): Promise<boolean> {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    console.warn('[db] MONGODB_URI is not set in .env; running without MongoDB persistence.');
    return false;
  }

  const dbName = process.env.MONGODB_DB_NAME?.trim() || 'hash_and_cash';
  try {
    client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
    await client.connect();
    await client.db(dbName).command({ ping: 1 });
    db = client.db(dbName);

    await Promise.all([
      resultsCol()!.createIndex({ endedAt: -1 }),
      blocksCol()!.createIndex({ index: 1 }, { unique: true }),
    ]);

    console.log(`[db] Connected to MongoDB Atlas (database: ${dbName})`);
    return true;
  } catch (err) {
    console.error('[db] Failed to connect to MongoDB:', err instanceof Error ? err.message : err);
    client = null;
    db = null;
    return false;
  }
}

export async function closeDatabase(): Promise<void> {
  if (client) {
    await client.close().catch(() => {});
    client = null;
    db = null;
  }
}

export async function loadPersistedState(): Promise<{
  gameState: Partial<GameState> | null;
  blocks: Block[];
  players: PersistedPlayer[];
}> {
  if (!db) return { gameState: null, blocks: [], players: [] };

  const [stateDoc, blockDocs, playerDocs] = await Promise.all([
    stateCol()!.findOne({ _id: 'current' }),
    blocksCol()!.find({}).sort({ index: 1 }).toArray(),
    playersCol()!.find({}).toArray(),
  ]);

  const blocks: Block[] = blockDocs.map(({ _id: _ignored, ...block }) => block);
  const players: PersistedPlayer[] = playerDocs.map(({ _id: _ignored, ...player }) => player);

  if (!stateDoc) {
    return { gameState: null, blocks, players };
  }

  const { _id: _ignoredId, updatedAt: _ignoredUpdated, ...restState } = stateDoc;
  return { gameState: restState, blocks, players };
}

export async function saveGameState(state: GameState): Promise<void> {
  const col = stateCol();
  if (!col) return;
  const { chain: _ignoredChain, pendingTamperChallenge: _ignoredChallenge, ...rest } = state;
  await col.updateOne(
    { _id: 'current' },
    { $set: { ...rest, updatedAt: new Date() } },
    { upsert: true },
  );
}

export async function saveBlock(block: Block): Promise<void> {
  const col = blocksCol();
  if (!col) return;
  await col.updateOne(
    { _id: block.index },
    { $set: { ...block, _id: block.index } },
    { upsert: true },
  );
}

export async function savePlayer(player: Player, sessionTokenHash?: string): Promise<void> {
  const col = playersCol();
  if (!col) return;
  const { id: _ignoredSocketId, ...rest } = player;
  const updateDoc: Partial<PersistedPlayer> = {
    ...rest,
    updatedAt: new Date(),
  };
  if (sessionTokenHash) updateDoc.sessionTokenHash = sessionTokenHash;

  await col.updateOne(
    { _id: player.username },
    { $set: updateDoc },
    { upsert: true },
  );
}

export async function saveAllPlayers(
  entries: Array<{ player: Player; sessionTokenHash?: string }>,
): Promise<void> {
  const col = playersCol();
  if (!col || entries.length === 0) return;
  const now = new Date();
  await col.bulkWrite(
    entries.map(({ player, sessionTokenHash }) => {
      const { id: _ignoredSocketId, ...rest } = player;
      const updateDoc: Partial<PersistedPlayer> = {
        ...rest,
        updatedAt: now,
      };
      if (sessionTokenHash) updateDoc.sessionTokenHash = sessionTokenHash;
      return {
        updateOne: {
          filter: { _id: player.username },
          update: { $set: updateDoc },
          upsert: true,
        },
      };
    }),
  );
}

export async function saveGameResult(result: GameResultRecord): Promise<void> {
  const col = resultsCol();
  if (!col) return;
  await col.insertOne(result);
}

export async function getRecentResults(limit = 20): Promise<GameResultRecord[]> {
  const col = resultsCol();
  if (!col) return [];
  return col.find({}, { projection: { _id: 0 } }).sort({ endedAt: -1 }).limit(limit).toArray();
}
