import { useEffect, useState } from 'react';
import { sha256Hex } from '../utils/crypto';
import GradientASCII from './reactbits/GradientASCII';
import SplitFlapText from './reactbits/SplitFlapText';
import SpotlightCard from './reactbits/SpotlightCard';

interface Props {
  playerCount: number;
  onJoin: (username: string) => void;
  error?: string | null;
}

export default function LobbyView({ playerCount, onJoin, error }: Props) {
  const [username, setUsername] = useState('');
  const [sandboxInput, setSandboxInput] = useState('Hello, Bitcoin!');
  const [hash, setHash] = useState('');

  useEffect(() => {
    sha256Hex(sandboxInput).then(setHash);
  }, [sandboxInput]);

  const handleJoin = () => {
    const name = username.trim();
    if (name.length < 2) return;
    onJoin(name);
  };

  return (
    <div className="relative min-h-screen flex flex-col items-center justify-center p-6 pt-16 sm:pt-6 overflow-hidden bg-zinc-950">
      {/* Subtle ASCII shader backdrop */}
      <div className="fixed inset-0 pointer-events-none opacity-65">
        <GradientASCII
          colors={['#09090b', '#052e16', '#047857', '#10b981']}
          shape="horizon"
          characters=" 01abcdef#+"
          cellSize={18}
          density={0.65}
          glyphOpacity={0.55}
          gradientOpacity={0.7}
          glow={0.12}
          flow={0.35}
          speed={0.7}
          clickEffect="none"
        />
      </div>
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 40%, rgba(9, 9, 11, 0.35) 0%, rgba(9, 9, 11, 0.88) 72%, rgba(9, 9, 11, 0.98) 100%)',
        }}
      />

      <div className="relative z-10 w-full max-w-2xl flex flex-col items-center gap-7">
        {/* Title & live player badge */}
        <div className="text-center flex flex-col items-center gap-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-zinc-900/90 border border-zinc-800 text-xs font-mono text-zinc-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            <span>{playerCount} player{playerCount !== 1 ? 's' : ''} in lobby</span>
          </div>

          <div className="hidden sm:block py-1">
            <SplitFlapText
              words={['HASH & CASH', 'MINE BLOCKS', 'TRADE LIVE']}
              padTo={11}
              align="center"
              fontSize={38}
              gap={5}
              tileRadius={6}
              tileColor="#141418"
              textColor="#f4f4f5"
              cycleDelay={3200}
              flipsPerChar={6}
            />
          </div>
          <h1 className="sm:hidden text-4xl font-bold tracking-tight text-zinc-100">HASH &amp; CASH</h1>
          <p className="text-zinc-400 text-sm max-w-md">
            Proof-of-work block validation and live orderbook simulation.
          </p>
        </div>

        {/* Join Card */}
        <SpotlightCard className="w-full max-w-md p-6" glowRgb="16, 185, 129">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-200">Enter Session</h2>
            <span className="text-[11px] font-mono text-zinc-500">min 2 chars</span>
          </div>
          <input
            className="w-full bg-zinc-950/80 border border-zinc-800 rounded-lg px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500 transition-colors"
            placeholder="Your display name"
            value={username}
            onChange={e => setUsername(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleJoin()}
            maxLength={20}
          />
          <button
            onClick={handleJoin}
            disabled={username.trim().length < 2}
            className="mt-3 w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:hover:bg-emerald-600 text-zinc-950 font-semibold text-sm py-2.5 rounded-lg transition-colors"
          >
            Join Game
          </button>
          {error && (
            <p className="mt-2.5 text-xs text-red-400 font-mono text-center">{error}</p>
          )}
        </SpotlightCard>

        {/* Avalanche Sandbox */}
        <SpotlightCard className="w-full p-5" glowRgb="245, 158, 11">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h2 className="text-sm font-semibold text-zinc-200">SHA-256 Avalanche Sandbox</h2>
            <span className="text-[11px] font-mono text-amber-400/90">256-bit digest</span>
          </div>
          <p className="text-zinc-400 text-xs mb-3">
            Modify a single character below to observe how the entire digest changes.
          </p>
          <input
            className="w-full bg-zinc-950/80 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm font-mono text-zinc-100 focus:outline-none focus:border-amber-500/80 mb-3 transition-colors"
            value={sandboxInput}
            onChange={e => setSandboxInput(e.target.value)}
          />
          <div className="bg-zinc-950 border border-zinc-800/90 rounded-lg p-3 font-mono text-xs break-all leading-relaxed">
            <span className="text-zinc-500 select-none mr-2">DIGEST</span>
            <span className="text-emerald-400">{hash}</span>
          </div>
        </SpotlightCard>
      </div>
    </div>
  );
}
