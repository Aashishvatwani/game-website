export default function TransitionView() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 gap-8">
      <div className="text-center">
        <h1 className="text-4xl font-bold text-amber-400">📈 Trading Phase Starting Soon</h1>
        <p className="text-slate-400 mt-2">Study these chart patterns — your profits depend on it.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full max-w-5xl">
        {/* Bull Flag */}
        <div className="bg-slate-900 border border-emerald-700 rounded-xl p-5">
          <h3 className="text-emerald-400 font-bold text-lg mb-3">🚩 Bull Flag</h3>
          <svg viewBox="0 0 120 80" className="w-full h-32 mb-3">
            <polyline points="10,70 30,40 50,35 60,38 70,33 80,36 90,20" fill="none" stroke="#10b981" strokeWidth="2" />
            <line x1="90" y1="20" x2="110" y2="5" stroke="#10b981" strokeWidth="2" strokeDasharray="4,2" />
            <text x="5" y="78" fill="#64748b" fontSize="8">Sharp rally → tight channel → breakout ↑</text>
          </svg>
          <ul className="text-slate-300 text-sm space-y-1">
            <li>• Sharp price rally (flagpole)</li>
            <li>• Tight downward consolidation</li>
            <li>• Breakout above channel = BUY signal</li>
          </ul>
        </div>

        {/* Head & Shoulders */}
        <div className="bg-slate-900 border border-red-700 rounded-xl p-5">
          <h3 className="text-red-400 font-bold text-lg mb-3">👤 Head &amp; Shoulders</h3>
          <svg viewBox="0 0 120 80" className="w-full h-32 mb-3">
            <polyline points="10,60 25,40 40,60 60,20 80,60 95,42 110,60" fill="none" stroke="#ef4444" strokeWidth="2" />
            <line x1="10" y1="60" x2="110" y2="60" stroke="#f59e0b" strokeWidth="1" strokeDasharray="3,2" />
            <text x="5" y="75" fill="#64748b" fontSize="7">Neckline breakdown = SELL signal</text>
          </svg>
          <ul className="text-slate-300 text-sm space-y-1">
            <li>• Left shoulder → Head (highest) → Right shoulder</li>
            <li>• Neckline = support level</li>
            <li>• Break below neckline = SELL signal</li>
          </ul>
        </div>

        {/* Double Bottom / Bull Trap */}
        <div className="bg-slate-900 border border-amber-700 rounded-xl p-5">
          <h3 className="text-amber-400 font-bold text-lg mb-3">🪤 Double Bottom / Bull Trap</h3>
          <svg viewBox="0 0 120 80" className="w-full h-32 mb-3">
            <polyline points="10,20 30,60 50,20 70,60 85,30 100,10 110,65" fill="none" stroke="#f59e0b" strokeWidth="2" />
            <line x1="85" y1="30" x2="110" y2="30" stroke="#ef4444" strokeWidth="1" strokeDasharray="3,2" />
            <text x="5" y="78" fill="#64748b" fontSize="7">Fake breakout → crash ↓</text>
          </svg>
          <ul className="text-slate-300 text-sm space-y-1">
            <li>• Two bounces at same support</li>
            <li>• Fake breakout (bull trap!)</li>
            <li>• Sharp crash follows — SELL early</li>
          </ul>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-700 rounded-xl p-4 max-w-xl text-center">
        <p className="text-slate-300 text-sm">
          💡 <strong className="text-emerald-400">Strategy tip:</strong> Watch for the Head &amp; Shoulders neckline break and the Bull Trap peak.
          Sell before the crash — don't get greedy!
        </p>
      </div>
    </div>
  );
}
