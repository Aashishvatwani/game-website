import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { GamePhase, Player, Block, Candle, TamperChallenge, LeaderboardEntry, MempoolTx } from './types';
import LobbyView from './components/LobbyView';
import MiningView from './components/MiningView';
import TransitionView from './components/TransitionView';
import TradingView from './components/TradingView';
import LeaderboardView from './components/LeaderboardView';
import AdminPanel from './components/AdminPanel';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || '';

const DEFAULT_PLAYER: Player = {
  username: '',
  coinBalance: 0,
  usdBalance: 0,
  hashRateLevel: 1,
  blocksMined: 0,
  bestSellPrice: 0,
  totalFeesEarned: 0,
  trades: [],
};

export default function App() {
  const socketRef = useRef<Socket | null>(null);
  const playerUsernameRef = useRef('');
  const [joined, setJoined] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [phase, setPhase] = useState<GamePhase>('LOBBY');
  const [player, setPlayer] = useState<Player>(DEFAULT_PLAYER);
  const [latestBlock, setLatestBlock] = useState<Block | null>(null);
  const [difficultyPrefix, setDifficultyPrefix] = useState('0');
  const [currentBlockReward, setCurrentBlockReward] = useState(50);
  const [tamperChallenge, setTamperChallenge] = useState<TamperChallenge | null>(null);
  const [halvingAlert, setHalvingAlert] = useState<string | null>(null);
  const [orphanAlert, setOrphanAlert] = useState<string | null>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [playerCount, setPlayerCount] = useState(0);
  const [recentBlocks, setRecentBlocks] = useState<Block[]>([]);
  const [mempool, setMempool] = useState<MempoolTx[]>([]);
  const [ledger, setLedger] = useState<Record<string, number>>({});
  const [defaultSelectedTxIds, setDefaultSelectedTxIds] = useState<string[]>([]);

  const isAdmin = window.location.pathname === '/admin';

  useEffect(() => {
    if (isAdmin) return;

    const socket = io(SERVER_URL, { transports: ['websocket', 'polling'] });
    socketRef.current = socket;

    socket.on('game_state', (state: {
      phase: GamePhase; difficultyPrefix: string; currentBlockReward: number;
      blockHeight: number; latestBlock: Block; candleIndex: number; candles: Candle[];
      pendingTamperChallenge: TamperChallenge | null; recentBlocks: Block[]; mempool?: MempoolTx[];
      ledger?: Record<string, number>; defaultSelectedTxIds?: string[];
    }) => {
      setPhase(state.phase);
      setDifficultyPrefix(state.difficultyPrefix);
      setCurrentBlockReward(state.currentBlockReward);
      setLatestBlock(state.latestBlock);
      setCandles(state.candles ?? []);
      setTamperChallenge(state.pendingTamperChallenge);
      setRecentBlocks(state.recentBlocks ?? [state.latestBlock]);
      setMempool(state.mempool ?? []);
      setLedger(state.ledger ?? {});
      setDefaultSelectedTxIds(state.defaultSelectedTxIds ?? []);
    });

    socket.on('player_state', (p: Player) => {
      setPlayer(p);
      playerUsernameRef.current = p.username;
    });
    socket.on('session_established', ({ username, sessionToken }: { username: string; sessionToken: string }) => {
      localStorage.setItem('hc_username', username);
      localStorage.setItem('hc_session_token', sessionToken);
      playerUsernameRef.current = username;
      setJoinError(null);
      setJoined(true);
    });
    socket.on('join_error', ({ message }: { message: string }) => {
      localStorage.removeItem('hc_username');
      localStorage.removeItem('hc_session_token');
      playerUsernameRef.current = '';
      setJoined(false);
      setJoinError(message);
    });
    socket.on('phase_change', ({ phase: p }: { phase: GamePhase }) => setPhase(p));
    socket.on('player_count', (n: number) => setPlayerCount(n));
    socket.on('leaderboard', (lb: LeaderboardEntry[]) => setLeaderboard(lb));
    socket.on('final_leaderboard', (lb: LeaderboardEntry[]) => { setLeaderboard(lb); setPhase('ENDED'); });

    socket.on('mempool_update', ({ mempool: m, ledger: l, defaultSelectedTxIds: d }: {
      mempool: MempoolTx[]; ledger?: Record<string, number>; defaultSelectedTxIds?: string[];
    }) => {
      setMempool(m);
      if (l) setLedger(l);
      if (d) setDefaultSelectedTxIds(d);
    });
    socket.on('new_block_round', ({ mempool: m, ledger: l, defaultSelectedTxIds: d }: {
      mempool: MempoolTx[]; ledger?: Record<string, number>; defaultSelectedTxIds?: string[];
    }) => {
      setMempool(m);
      if (l) setLedger(l);
      if (d) setDefaultSelectedTxIds(d);
    });

    socket.on('new_block', ({ block, difficultyPrefix: dp, currentBlockReward: cr }: {
      block: Block; difficultyPrefix: string; currentBlockReward: number;
    }) => {
      setLatestBlock(block);
      setDifficultyPrefix(dp);
      setCurrentBlockReward(cr);
      setRecentBlocks(prev => [...prev.slice(-9), block]);
      if (block.miner !== playerUsernameRef.current) {
        setOrphanAlert(`Block #${block.index} mined by ${block.miner} — nonce orphaned, restarting on new tip.`);
        setTimeout(() => setOrphanAlert(null), 4000);
      }
    });

    socket.on('tamper_challenge', (challenge: TamperChallenge) => setTamperChallenge(challenge));
    socket.on('tamper_cleared', () => setTamperChallenge(null));
    socket.on('tamper_penalty', () => setTamperChallenge(null));

    socket.on('difficulty_changed', ({ difficultyPrefix: dp }: { difficultyPrefix: string }) => {
      setDifficultyPrefix(dp);
    });

    socket.on('halving', ({ newReward }: { newReward: number }) => {
      setCurrentBlockReward(newReward);
      setHalvingAlert(`Halving! Reward → ${newReward}`);
      setTimeout(() => setHalvingAlert(null), 8000);
    });

    socket.on('new_candle', ({ candle }: { candle: Candle }) => {
      setCandles(prev => [...prev, candle]);
    });

    const storedUsername = localStorage.getItem('hc_username');
    const storedToken = localStorage.getItem('hc_session_token');
    if (storedUsername && storedToken) {
      playerUsernameRef.current = storedUsername;
      setPlayer(p => ({ ...p, username: storedUsername }));
      setJoined(true);
    }

    // Emit join on every connect/reconnect so socketToUsername stays fresh
    // This is the ONLY place join is emitted — covers both initial connect and reconnects
    socket.on('connect', () => {
      const username = playerUsernameRef.current;
      const sessionToken = localStorage.getItem('hc_session_token') || undefined;
      if (username) socket.emit('join', { username, sessionToken });
    });

    return () => { socket.disconnect(); };
  }, [isAdmin]);

  const handleJoin = (username: string) => {
    if (!socketRef.current) return;
    setJoinError(null);
    playerUsernameRef.current = username;
    const sessionToken = localStorage.getItem('hc_session_token') || undefined;
    socketRef.current.emit('join', { username, sessionToken });
    setPlayer(p => ({ ...p, username }));
  };

  const renderView = () => {
    if (isAdmin) return <AdminPanel />;

    if (!joined || phase === 'LOBBY') {
      return (
        <LobbyView
          playerCount={playerCount}
          onJoin={handleJoin}
          error={joinError}
        />
      );
    }

    if (phase === 'MINING') {
      return (
        <MiningView
          socket={socketRef.current!}
          player={player}
          latestBlock={latestBlock}
          difficultyPrefix={difficultyPrefix}
          currentBlockReward={currentBlockReward}
          tamperChallenge={tamperChallenge}
          halvingAlert={halvingAlert}
          orphanAlert={orphanAlert}
          phase={phase}
          recentBlocks={recentBlocks}
          mempool={mempool}
          ledger={ledger}
          defaultSelectedTxIds={defaultSelectedTxIds}
        />
      );
    }

    if (phase === 'TRANSITION') return <TransitionView />;

    if (phase === 'TRADING') {
      return (
        <TradingView
          socket={socketRef.current!}
          player={player}
          candles={candles}
        />
      );
    }

    if (phase === 'ENDED') {
      return <LeaderboardView leaderboard={leaderboard} myUsername={player.username} />;
    }

    return null;
  };

  return (
    <div className="relative min-h-screen">
      <div className="absolute top-4 left-4 z-50 pointer-events-none select-none">
        <div
          className="w-11 h-11 rounded-full bg-zinc-100 p-1.5 ring-2 ring-emerald-500/40 shadow-lg shadow-black/50 flex items-center justify-center overflow-hidden"
          title="Hash & Cash"
        >
          <img
            src="/logo.png"
            alt="Hash & Cash logo"
            className="w-full h-full object-contain rounded-full"
          />
        </div>
      </div>
      {renderView()}
    </div>
  );
}
