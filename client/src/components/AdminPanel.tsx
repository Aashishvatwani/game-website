import { useEffect, useState } from 'react';

const SERVER_URL = (import.meta.env.VITE_SERVER_URL || '').replace(/\/+$/, '');

interface Telemetry {
  phase: string;
  playerCount: number;
  blockHeight: number;
  candleIndex: number;
  totalCandles: number;
  difficultyPrefix: string;
  currentBlockReward: number;
  leaderboard: Array<{ username: string; usdBalance: number; blocksMined: number }>;
}

async function adminFetch(path: string, secret: string, body?: object) {
  return fetch(`${SERVER_URL}/api/admin${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'x-admin-secret': secret },
    body: body ? JSON.stringify(body) : undefined,
  });
}

export default function AdminPanel() {
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const [authed, setAuthed] = useState(false);
  const [secret, setSecret] = useState('');

  const fetchTelemetry = async () => {
    const res = await adminFetch('/telemetry', secret);
    if (res.ok) setTelemetry(await res.json());
    else if (res.status === 401) setAuthed(false);
  };

  useEffect(() => {
    if (!authed) return;
    fetchTelemetry();
    const t = setInterval(fetchTelemetry, 3000);
    return () => clearInterval(t);
  }, [authed, secret]);

  const tryAuth = async () => {
    const res = await adminFetch('/telemetry', secret);
    if (res.ok) {
      setTelemetry(await res.json());
      setAuthed(true);
    } else {
      alert('Wrong secret');
    }
  };

  if (!authed) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="bg-slate-900 border border-slate-700 rounded-xl p-8 w-80">
          <h2 className="text-amber-400 font-bold text-xl mb-4">Admin Login</h2>
          <input
            type="password"
            className="w-full bg-slate-800 border border-slate-600 rounded px-3 py-2 text-slate-100 mb-3"
            placeholder="Admin secret..."
            value={secret}
            onChange={e => setSecret(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && tryAuth()}
          />
          <button onClick={tryAuth} className="w-full bg-amber-600 hover:bg-amber-500 text-white font-bold py-2 rounded">
            Enter
          </button>
        </div>
      </div>
    );
  }

  const phase = (p: string) => adminFetch('/phase', secret, { phase: p }).then(() => fetchTelemetry());
  const halving = () => adminFetch('/halving', secret, {}).then(() => fetchTelemetry());
  const difficulty = (d: number) => adminFetch('/difficulty', secret, { delta: d }).then(() => fetchTelemetry());

  return (
    <div className="min-h-screen bg-zinc-950 p-6 pt-16 xl:pt-6 max-w-4xl mx-auto">
      <h1 className="text-2xl font-bold text-zinc-100 mb-6 tracking-tight">Admin Dashboard</h1>

      {/* Telemetry */}
      {telemetry && (
        <div className="grid grid-cols-3 gap-3 mb-6">
          {[
            ['Phase', telemetry.phase],
            ['Players', telemetry.playerCount],
            ['Block Height', telemetry.blockHeight],
            ['Candle', `${telemetry.candleIndex + 1} / ${telemetry.totalCandles}`],
            ['Difficulty', telemetry.difficultyPrefix],
            ['Reward', telemetry.currentBlockReward],
          ].map(([label, val]) => (
            <div key={label} className="bg-slate-900 border border-slate-700 rounded-lg p-3 text-center">
              <div className="text-slate-400 text-xs">{label}</div>
              <div className="text-slate-100 font-bold">{val}</div>
            </div>
          ))}
        </div>
      )}

      {/* Phase Controls */}
      <div className="bg-slate-900 border border-slate-700 rounded-xl p-4 mb-4">
        <h3 className="text-slate-300 font-bold mb-3">Phase Controls</h3>
        <div className="flex flex-wrap gap-2">
          {['LOBBY', 'MINING', 'TRANSITION', 'TRADING', 'ENDED'].map(p => (
            <button
              key={p}
              onClick={() => phase(p)}
              className={`px-4 py-2 rounded font-bold transition-colors ${
                telemetry?.phase === p
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-700 hover:bg-slate-600 text-slate-300'
              }`}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {/* Event Triggers */}
      <div className="bg-slate-900 border border-slate-700 rounded-xl p-4 mb-4">
        <h3 className="text-slate-300 font-bold mb-3">Event Triggers</h3>
        <div className="flex gap-3 flex-wrap">
          <button onClick={halving} className="bg-amber-700 hover:bg-amber-600 text-white font-bold px-4 py-2 rounded">
            Trigger Halving
          </button>
          <button onClick={() => difficulty(1)} className="bg-slate-700 hover:bg-slate-600 text-white px-4 py-2 rounded">
            Difficulty +1 (harder)
          </button>
          <button onClick={() => difficulty(-1)} className="bg-slate-700 hover:bg-slate-600 text-white px-4 py-2 rounded">
            Difficulty -1 (easier)
          </button>
        </div>
      </div>

      {/* Leaderboard */}
      {telemetry?.leaderboard && (
        <div className="bg-slate-900 border border-slate-700 rounded-xl p-4">
          <h3 className="text-slate-300 font-bold mb-3">Top 10 Leaderboard</h3>
          <div className="space-y-1">
            {telemetry.leaderboard.map((e, i) => (
              <div key={e.username} className="flex justify-between text-sm px-2 py-1 bg-slate-800 rounded">
                <span className="text-slate-400">{i + 1}.</span>
                <span className="text-slate-100 flex-1 ml-2">{e.username}</span>
                <span className="text-emerald-400 font-mono">Rs. {e.usdBalance.toFixed(2)}</span>
                <span className="text-amber-400 ml-4">{e.blocksMined} blocks</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
