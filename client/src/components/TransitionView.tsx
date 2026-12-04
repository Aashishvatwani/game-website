import SplitFlapText from './reactbits/SplitFlapText';
import SpotlightCard from './reactbits/SpotlightCard';

export default function TransitionView() {
  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center p-6 pt-16 sm:pt-6 gap-8">
      <div className="text-center flex flex-col items-center gap-3">
        <span className="text-[11px] font-mono uppercase tracking-widest text-amber-400/90 px-2.5 py-1 rounded border border-amber-500/30 bg-amber-950/20">
          Phase Transition
        </span>
        <div className="hidden sm:block">
          <SplitFlapText
            words={['TRADING FLOOR', 'MARKET OPENING']}
            padTo={14}
            align="center"
            fontSize={34}
            gap={5}
            tileRadius={6}
            tileColor="#141418"
            textColor="#fbbf24"
            cycleDelay={3000}
            flipsPerChar={5}
          />
        </div>
        <h1 className="sm:hidden text-3xl font-bold text-amber-400">Trading Phase Starting Soon</h1>
        <p className="text-zinc-400 text-sm">
          Review these chart structures before the orderbook opens.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 w-full max-w-5xl">
        {/* Bull Flag */}
        <SpotlightCard className="p-5" glowRgb="16, 185, 129">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-zinc-100 font-semibold text-base">Bull Flag</h3>
            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-700/60 text-emerald-300">
              Continuation
            </span>
          </div>
          <svg viewBox="0 0 120 80" className="w-full h-32 mb-3">
            <polyline points="10,70 30,40 50,35 60,38 70,33 80,36 90,20" fill="none" stroke="#10b981" strokeWidth="2" />
            <line x1="90" y1="20" x2="110" y2="5" stroke="#10b981" strokeWidth="2" strokeDasharray="4,2" />
            <text x="5" y="78" fill="#71717a" fontSize="7.5">Sharp rally → tight channel → breakout</text>
          </svg>
          <ul className="text-zinc-400 text-xs space-y-1.5">
            <li>Sharp initial rally (flagpole)</li>
            <li>Tight downward consolidation channel</li>
            <li className="text-emerald-400">Breakout above channel signals BUY</li>
          </ul>
        </SpotlightCard>

        {/* Head & Shoulders */}
        <SpotlightCard className="p-5" glowRgb="239, 68, 68">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-zinc-100 font-semibold text-base">Head &amp; Shoulders</h3>
            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-red-950/60 border border-red-700/60 text-red-300">
              Reversal
            </span>
          </div>
          <svg viewBox="0 0 120 80" className="w-full h-32 mb-3">
            <polyline points="10,60 25,40 40,60 60,20 80,60 95,42 110,60" fill="none" stroke="#ef4444" strokeWidth="2" />
            <line x1="10" y1="60" x2="110" y2="60" stroke="#f59e0b" strokeWidth="1" strokeDasharray="3,2" />
            <text x="5" y="75" fill="#71717a" fontSize="7.5">Neckline breakdown signals SELL</text>
          </svg>
          <ul className="text-zinc-400 text-xs space-y-1.5">
            <li>Left shoulder, higher head, lower right shoulder</li>
            <li>Neckline acts as key support</li>
            <li className="text-red-400">Break below neckline signals SELL</li>
          </ul>
        </SpotlightCard>

        {/* Double Bottom / Bull Trap */}
        <SpotlightCard className="p-5" glowRgb="245, 158, 11">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-zinc-100 font-semibold text-base">Double Bottom / Bull Trap</h3>
            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-amber-950/60 border border-amber-700/60 text-amber-300">
              Trap
            </span>
          </div>
          <svg viewBox="0 0 120 80" className="w-full h-32 mb-3">
            <polyline points="10,20 30,60 50,20 70,60 85,30 100,10 110,65" fill="none" stroke="#f59e0b" strokeWidth="2" />
            <line x1="85" y1="30" x2="110" y2="30" stroke="#ef4444" strokeWidth="1" strokeDasharray="3,2" />
            <text x="5" y="78" fill="#71717a" fontSize="7.5">Fake breakout followed by sharp drop</text>
          </svg>
          <ul className="text-zinc-400 text-xs space-y-1.5">
            <li>Two bounces off the same support zone</li>
            <li>Sharp spike traps late buyers</li>
            <li className="text-amber-400">Take profit early before the reversal</li>
          </ul>
        </SpotlightCard>
      </div>

      <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl px-5 py-3.5 max-w-xl text-center">
        <p className="text-zinc-400 text-xs leading-relaxed">
          <span className="text-zinc-200 font-semibold">Strategy note:</span> Watch for the Head &amp; Shoulders neckline breakdown and the Bull Trap spike. Exit into Rs. before momentum reverses.
        </p>
      </div>
    </div>
  );
}
