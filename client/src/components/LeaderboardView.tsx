import { LeaderboardEntry } from '../types';
import SplitFlapText from './reactbits/SplitFlapText';
import SpotlightCard from './reactbits/SpotlightCard';

interface Props {
  leaderboard: LeaderboardEntry[];
  myUsername: string;
}

const RANKS = ['1st', '2nd', '3rd'];

export default function LeaderboardView({ leaderboard, myUsername }: Props) {
  const topMiner = [...leaderboard].sort((a, b) => b.blocksMined - a.blocksMined)[0];
  const bestTimer = [...leaderboard].sort((a, b) => b.bestSellPrice - a.bestSellPrice)[0];
  const topFeeCollector = [...leaderboard].sort((a, b) => (b.totalFeesEarned ?? 0) - (a.totalFeesEarned ?? 0))[0];

  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col items-center p-6 pt-16 sm:pt-6 gap-7">
      <div className="text-center flex flex-col items-center gap-2 mt-2">
        <span className="text-[11px] font-mono uppercase tracking-widest text-zinc-500">
          Session Complete
        </span>
        <div className="hidden sm:block">
          <SplitFlapText
            text="FINAL STANDINGS"
            padTo={15}
            align="center"
            fontSize={36}
            gap={5}
            tileRadius={6}
            tileColor="#141418"
            textColor="#f4f4f5"
            loop={false}
            flipsPerChar={6}
          />
        </div>
        <h1 className="sm:hidden text-4xl font-bold text-zinc-100">FINAL STANDINGS</h1>
        <p className="text-zinc-500 text-sm">Hash &amp; Cash — Settled Portfolio Rankings</p>
      </div>

      {/* Podium */}
      <div className="flex flex-wrap items-end gap-4 justify-center">
        {leaderboard.slice(0, 3).map((entry, i) => (
          <SpotlightCard
            key={entry.username}
            glowRgb={i === 0 ? '245, 158, 11' : i === 1 ? '161, 161, 170' : '180, 83, 9'}
            className={`w-48 p-4 text-center flex flex-col justify-between ${
              i === 0 ? 'min-h-36' : i === 1 ? 'min-h-32' : 'min-h-28'
            } ${entry.username === myUsername ? 'ring-1 ring-emerald-500' : ''}`}
          >
            <div className="text-xs font-mono uppercase tracking-wider text-zinc-400">{RANKS[i]} Place</div>
            <div className="text-zinc-100 font-semibold text-base mt-1 truncate">{entry.username}</div>
            <div className="text-emerald-400 font-mono font-bold text-lg mt-2">
              Rs. {entry.usdBalance.toFixed(2)}
            </div>
          </SpotlightCard>
        ))}
      </div>

      {/* Special Awards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 w-full max-w-2xl">
        <SpotlightCard className="p-4 text-center" glowRgb="245, 158, 11">
          <div className="text-[11px] font-mono uppercase tracking-wider text-amber-400 mb-1">Top Miner</div>
          <div className="text-zinc-100 font-semibold">{topMiner?.username ?? '—'}</div>
          <div className="text-zinc-400 text-xs font-mono mt-1">{topMiner?.blocksMined ?? 0} blocks</div>
        </SpotlightCard>
        <SpotlightCard className="p-4 text-center" glowRgb="16, 185, 129">
          <div className="text-[11px] font-mono uppercase tracking-wider text-emerald-400 mb-1">Best Market Timer</div>
          <div className="text-zinc-100 font-semibold">{bestTimer?.username ?? '—'}</div>
          <div className="text-zinc-400 text-xs font-mono mt-1">
            Sold @ Rs. {(bestTimer?.bestSellPrice ?? 0).toFixed(2)}
          </div>
        </SpotlightCard>
        <SpotlightCard className="p-4 text-center" glowRgb="56, 189, 248">
          <div className="text-[11px] font-mono uppercase tracking-wider text-sky-400 mb-1">Top Fee Collector</div>
          <div className="text-zinc-100 font-semibold">{topFeeCollector?.username ?? '—'}</div>
          <div className="text-zinc-400 text-xs font-mono mt-1">
            {(topFeeCollector?.totalFeesEarned ?? 0).toFixed(2)} fee coins
          </div>
        </SpotlightCard>
      </div>

      {/* Full Leaderboard */}
      <div className="w-full max-w-2xl bg-zinc-900/80 border border-zinc-800 rounded-xl overflow-hidden">
        <div className="grid grid-cols-5 text-zinc-500 text-xs font-mono uppercase px-4 py-2.5 border-b border-zinc-800">
          <span>#</span>
          <span>Player</span>
          <span className="text-right">Final (Rs.)</span>
          <span className="text-right">Blocks</span>
          <span className="text-right">Tx Fees</span>
        </div>
        {leaderboard.map((entry, i) => (
          <div
            key={entry.username}
            className={`grid grid-cols-5 px-4 py-2.5 text-sm border-b border-zinc-800/70 last:border-b-0 ${
              entry.username === myUsername ? 'bg-emerald-950/40 text-emerald-200' : 'text-zinc-300'
            }`}
          >
            <span className="text-zinc-500 font-mono">{i + 1}</span>
            <span className="font-medium truncate">{entry.username}</span>
            <span className="text-right font-mono text-emerald-400">Rs. {entry.usdBalance.toFixed(2)}</span>
            <span className="text-right font-mono text-amber-400">{entry.blocksMined}</span>
            <span className="text-right font-mono text-sky-400">{(entry.totalFeesEarned ?? 0).toFixed(2)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
