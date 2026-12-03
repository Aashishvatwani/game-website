import { useEffect, useState } from 'react';
import { sha256Hex } from '../utils/crypto';

interface Props {
  playerCount: number;
  onJoin: (username: string) => void;
}

export default function LobbyView({ playerCount, onJoin }: Props) {
  const [username, setUsername] = useState('');
  const [sandboxInput, setSandboxInput] = useState('Hello, Bitcoin!');
  const [hash, setHash] = useState('');

  useEffect(() => {
    sha256Hex(sandboxInput).then(setHash);
  }, [sandboxInput]);

  const handleJoin = () => {
    const name = username.trim();
    if (name.length < 2) return;
    localStorage.setItem('hc_username', name);
    onJoin(name);
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-8 p-6">
      <div className="text-center">
        <h1 className="text-5xl font-bold text-emerald-400 tracking-widest">HASH &amp; CASH</h1>
        <p className="text-slate-400 mt-2">Real-Time Blockchain &amp; Trading Simulation</p>
        <p className="text-slate-500 mt-1 text-sm">{playerCount} player{playerCount !== 1 ? 's' : ''} connected</p>
      </div>

      <div className="bg-slate-900 border border-slate-700 rounded-xl p-6 w-full max-w-md">
        <h2 className="text-emerald-400 font-bold mb-4">Join the Game</h2>
        <input
          className="w-full bg-slate-800 border border-slate-600 rounded px-3 py-2 text-slate-100 focus:outline-none focus:border-emerald-500"
          placeholder="Enter username..."
          value={username}
          onChange={e => setUsername(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleJoin()}
          maxLength={20}
        />
        <button
          onClick={handleJoin}
          className="mt-3 w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2 rounded transition-colors"
        >
          Join Game
        </button>
      </div>

      <div className="bg-slate-900 border border-slate-700 rounded-xl p-6 w-full max-w-2xl">
        <h2 className="text-amber-400 font-bold mb-3">⚡ SHA-256 Avalanche Sandbox</h2>
        <p className="text-slate-400 text-sm mb-3">Change one character and watch the entire hash transform:</p>
        <input
          className="w-full bg-slate-800 border border-slate-600 rounded px-3 py-2 text-slate-100 focus:outline-none focus:border-amber-500 mb-3"
          value={sandboxInput}
          onChange={e => setSandboxInput(e.target.value)}
        />
        <div className="bg-slate-950 rounded p-3 font-mono text-xs break-all">
          <span className="text-slate-500">SHA-256: </span>
          <span className="text-emerald-400">{hash}</span>
        </div>
      </div>
    </div>
  );
}
