import { LeaderboardEntry } from '../types';

interface Props {
  leaderboard: LeaderboardEntry[];
  myUsername: string;
}

const MEDALS = ['🥇', '🥈', '🥉'];

export default function LeaderboardView({ leaderboard, myUsername }: Props) {
  const topMiner = [...leaderboard].sort((a, b) => b.blocksMined - a.blocksMined)[0];
  const bestTimer = [...leaderboard].sort((a, b) => b.bestSellPrice - a.bestSellPrice)[0];
  const topFeeCollector = [...leaderboard].sort((a, b) => (b.totalFeesEarned ?? 0) - (a.totalFeesEarned ?? 0))[0];

  return (
    <div className="min-h-screen flex flex-col items-center p-6 gap-6">
      <div className="text-center">
        <h1 className="text-5xl font-bold text-amber-400">🏆 FINAL RESULTS</h1>
        <p className="text-slate-400 mt-2">Hash &amp; Cash — Game Over</p>
      </div>

      {/* Podium */}
      <div className="flex items-end gap-4 justify-center">
        {leaderboard.slice(0, 3).map((entry, i) => (
          <div
            key={entry.username}
            className={`flex flex-col items-center bg-slate-900 border rounded-xl p-4 ${
              i === 0 ? 'border-amber-500 min-h-40' : i === 1 ? 'border-slate-400 min-h-32' : 'border-amber-700 min-h-24'
            } ${entry.username === myUsername ? 'ring-2 ring-emerald-500' : ''}`}
          >
            <div className="text-3xl">{MEDALS[i]}</div>
            <div className="text-slate-100 font-bold mt-1">{entry.username}</div>
            <div className="text-emerald-400 font-bold text-lg">${entry.usdBalance.toFixed(2)}</div>
          </div>
        ))}
      </div>

      {/* Special Awards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 w-full max-w-2xl">
        <div className="bg-slate-900 border border-amber-700 rounded-xl p-4 text-center">
          <div className="text-2xl">⛏️</div>
          <div className="text-amber-400 font-bold">Top Miner</div>
          <div className="text-slate-100">{topMiner?.username}</div>
          <div className="text-slate-400 text-sm">{topMiner?.blocksMined} blocks</div>
        </div>
        <div className="bg-slate-900 border border-emerald-700 rounded-xl p-4 text-center">
          <div className="text-2xl">📈</div>
          <div className="text-emerald-400 font-bold">Best Market Timer</div>
          <div className="text-slate-100">{bestTimer?.username}</div>
          <div className="text-slate-400 text-sm">Sold @ ${bestTimer?.bestSellPrice.toFixed(2)}</div>
        </div>
        <div className="bg-slate-900 border border-cyan-700 rounded-xl p-4 text-center">
          <div className="text-2xl">💎</div>
          <div className="text-cyan-400 font-bold">Top Fee Collector</div>
          <div className="text-slate-100">{topFeeCollector?.username}</div>
          <div className="text-slate-400 text-sm">{(topFeeCollector?.totalFeesEarned ?? 0).toFixed(2)} fee coins</div>
        </div>
      </div>

      {/* Full Leaderboard */}
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-xl overflow-hidden">
        <div className="grid grid-cols-5 text-slate-500 text-xs px-4 py-2 border-b border-slate-700">
          <span>#</span><span>Player</span><span className="text-right">Final USD</span><span className="text-right">Blocks</span><span className="text-right">Tx Fees</span>
        </div>
        {leaderboard.map((entry, i) => (
          <div
            key={entry.username}
            className={`grid grid-cols-5 px-4 py-2 text-sm border-b border-slate-800 ${
              entry.username === myUsername ? 'bg-emerald-950 text-emerald-300' : 'text-slate-300'
            }`}
          >
            <span className="text-slate-500">{i + 1}</span>
            <span className="font-bold">{entry.username}</span>
            <span className="text-right text-emerald-400">${entry.usdBalance.toFixed(2)}</span>
            <span className="text-right text-amber-400">{entry.blocksMined}</span>
            <span className="text-right text-cyan-400">{(entry.totalFeesEarned ?? 0).toFixed(2)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
