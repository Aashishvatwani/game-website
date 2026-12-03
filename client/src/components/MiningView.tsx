import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { Socket } from 'socket.io-client';
import { Block, Player, TamperChallenge, MempoolTx } from '../types';
import { sha256Hex, computeMerkleRoot } from '../utils/crypto';
import MerkleTreeVisualizer from './MerkleTreeVisualizer';

const HASH_RATES: Record<number, number> = { 1: 0, 2: 5, 3: 15, 4: 40 };
const UPGRADE_COSTS: Record<number, number> = { 2: 30, 3: 80, 4: 200 };
const TIER_CONFIG: Record<number, { prefix: string; reward: number }> = {
  1: { prefix: '0',    reward: 5  },
  2: { prefix: '00',   reward: 15 },
  3: { prefix: '000',  reward: 35 },
  4: { prefix: '0000', reward: 80 },
};
const MAX_NONCE = 2_000_000_000;

interface Props {
  socket: Socket;
  player: Player;
  latestBlock: Block | null;
  difficultyPrefix: string;
  currentBlockReward: number;
  tamperChallenge: TamperChallenge | null;
  halvingAlert: string | null;
  orphanAlert: string | null;
  phase: string;
  recentBlocks: Block[];
  mempool: MempoolTx[];
  ledger: Record<string, number>;
  defaultSelectedTxIds: string[];
}

export default function MiningView({
  socket, player, latestBlock, tamperChallenge, halvingAlert, orphanAlert,
  currentBlockReward, phase, recentBlocks, mempool, ledger, defaultSelectedTxIds,
}: Props) {
  const myTier = TIER_CONFIG[player.hashRateLevel];
  const halvingMultiplier = currentBlockReward / 50;

  const [nonce, setNonce] = useState(0);
  const [currentHash, setCurrentHash] = useState('');
  const [mining, setMining] = useState(false);
  const [locked, setLocked] = useState(false);
  const [lockTimer, setLockTimer] = useState(0);
  const [tamperDismissed, setTamperDismissed] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);
  const [activityNote, setActivityNote] = useState('Waiting for block activity');

  // Smart default selection — auto-select 2 valid modest/medium-fee txs when a new round arrives
  const [selectedTxIds, setSelectedTxIds] = useState<string[]>([]);
  const [candidateMerkleRoot, setCandidateMerkleRoot] = useState('');
  const [inspectedBlockIndex, setInspectedBlockIndex] = useState<number | null>(null);

  useEffect(() => {
    const validDefaults = defaultSelectedTxIds.filter(id => mempool.some(t => t.id === id));
    if (validDefaults.length > 0) {
      setSelectedTxIds(validDefaults.slice(0, 4));
      return;
    }
    const validFirst = mempool
      .filter(t => t.fee >= 0 && t.signedBy === t.sender && (ledger[t.sender] === undefined || t.inputAmount <= ledger[t.sender]))
      .slice(0, 2);
    const ids = validFirst.length > 0 ? validFirst.map(t => t.id) : mempool.slice(0, 2).map(t => t.id);
    setSelectedTxIds(ids);
  }, [mempool, defaultSelectedTxIds, ledger]);

  // Preserve exact selectedTxIds order so client and server compute identical Merkle roots
  const selectedTxs = useMemo(
    () =>
      selectedTxIds
        .map(id => mempool.find(t => t.id === id))
        .filter((t): t is MempoolTx => !!t),
    [selectedTxIds, mempool],
  );

  const selectedFees = selectedTxs.reduce((s, t) => s + t.fee, 0);
  const matchedTier = [4, 3, 2, 1].find(lvl => currentHash.startsWith(TIER_CONFIG[lvl].prefix)) ?? 0;
  const subsidy = parseFloat(
    ((matchedTier > 0 ? TIER_CONFIG[matchedTier].reward : myTier.reward) * halvingMultiplier).toFixed(4),
  );
  const potentialReward = parseFloat((subsidy + selectedFees).toFixed(4));

  const autoMinerRef = useRef<number | null>(null);
  const nonceRef = useRef(0);
  const submittingRef = useRef(false);
  const latestBlockRef = useRef<Block | null>(null);
  latestBlockRef.current = latestBlock;
  const selectedTxIdsRef = useRef<string[]>([]);
  selectedTxIdsRef.current = selectedTxIds;
  const selectedTxsRef = useRef<MempoolTx[]>([]);
  selectedTxsRef.current = selectedTxs;

  // Recompute candidate Merkle root whenever selection or mempool changes
  useEffect(() => {
    let cancelled = false;
    computeMerkleRoot(selectedTxs).then(root => {
      if (!cancelled) {
        setCandidateMerkleRoot(root);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedTxs]);

  const toggleTx = (id: string) => {
    setSelectedTxIds(prev => {
      if (prev.includes(id)) return prev.filter(x => x !== id);
      if (prev.length >= 4) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const addLog = useCallback((msg: string) => {
    setActivityNote(msg);
  }, []);

  const computeHash = useCallback(async (n: number): Promise<string> => {
    const lb = latestBlockRef.current;
    if (!lb) return '';
    const merkleRoot = await computeMerkleRoot(selectedTxsRef.current);
    return sha256Hex(JSON.stringify({ index: lb.index + 1, previousHash: lb.hash, merkleRoot, nonce: n }));
  }, []);

  const submitBlock = useCallback((n: number) => {
    const lb = latestBlockRef.current;
    if (!lb) return;
    addLog(`Submitting nonce ${n} for block #${lb.index + 1}`);
    socket.emit('submit_block', {
      nonce: n,
      selectedTxIds: selectedTxIdsRef.current,
      index: lb.index + 1,
      previousHash: lb.hash,
    });
  }, [socket, addLog]);

  const submitTimeoutRef = useRef<number | null>(null);

  // Reset nonce when chain tip changes
  useEffect(() => {
    nonceRef.current = 0;
    submittingRef.current = false;
    if (submitTimeoutRef.current) clearTimeout(submitTimeoutRef.current);
    setNonce(0);
    setCurrentHash('');
    addLog(`Mining block #${(latestBlock?.index ?? 0) + 1} on tip #${latestBlock?.index ?? 0}`);
  }, [latestBlock?.hash, latestBlock?.index, addLog]);

  // Update hash display whenever nonce, tip, or Merkle selection changes
  useEffect(() => {
    let cancelled = false;
    computeHash(nonce).then(h => {
      if (!cancelled) setCurrentHash(h);
    });
    return () => {
      cancelled = true;
    };
  }, [nonce, latestBlock?.hash, selectedTxs, computeHash]);

  useEffect(() => {
    if (tamperChallenge) setTamperDismissed(false);
  }, [tamperChallenge]);

  // Per-player dynamic difficulty
  const myBlockTimesRef = useRef<number[]>([]);
  const [myPrefix, setMyPrefix] = useState(TIER_CONFIG[player.hashRateLevel].prefix);
  const myPrefixRef = useRef(myPrefix);
  myPrefixRef.current = myPrefix;

  useEffect(() => {
    setMyPrefix(TIER_CONFIG[player.hashRateLevel].prefix);
    myBlockTimesRef.current = [];
  }, [player.hashRateLevel]);

  const recordMyBlock = useCallback(() => {
    const times = myBlockTimesRef.current;
    times.push(Date.now());
    if (times.length > 4) times.shift();
    if (times.length < 2) return;
    const intervals = times.slice(1).map((t, i) => (t - times[i]) / 1000);
    const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    setMyPrefix(prev => {
      if (avg < 10 && prev.length < 6) { const next = prev + '0'; addLog(`Target difficulty increased to ${next}`); return next; }
      if (avg > 30 && prev.length > 1) { const next = prev.slice(0, -1); addLog(`Target difficulty eased to ${next}`); return next; }
      return prev;
    });
  }, [addLog]);

  useEffect(() => {
    const t = setInterval(() => {
      const times = myBlockTimesRef.current;
      const lastTime = times.length > 0 ? times[times.length - 1] : null;
      const elapsed = lastTime ? (Date.now() - lastTime) / 1000 : Infinity;
      if (elapsed > 60) {
        setMyPrefix(prev => {
          if (prev.length <= 1) return prev;
          const next = prev.slice(0, -1);
          addLog(`Target difficulty eased to ${next} after ${Math.round(elapsed)}s`);
          return next;
        });
      }
    }, 60000);
    return () => clearInterval(t);
  }, [addLog]);

  // Auto-miner
  useEffect(() => {
    if (autoMinerRef.current) clearInterval(autoMinerRef.current);
    const rate = HASH_RATES[player.hashRateLevel];
    if (rate === 0 || !mining || locked) return;
    const intervalMs = Math.floor(1000 / rate);
    autoMinerRef.current = window.setInterval(async () => {
      if (locked || (tamperChallenge && !tamperDismissed) || submittingRef.current) return;
      const n = (nonceRef.current + 1) % MAX_NONCE;
      nonceRef.current = n;
      setNonce(n);
      const h = await computeHash(n);
      setCurrentHash(h);
      if (h.startsWith(myPrefixRef.current) && !submittingRef.current) {
        submittingRef.current = true;
        submitBlock(n);
        recordMyBlock();
        submitTimeoutRef.current = window.setTimeout(() => { submittingRef.current = false; }, 3000);
      }
    }, intervalMs);
    return () => { if (autoMinerRef.current) clearInterval(autoMinerRef.current); };
  }, [mining, player.hashRateLevel, locked, tamperChallenge, tamperDismissed, computeHash, submitBlock, recordMyBlock]);

  useEffect(() => {
    if (lockTimer <= 0) { setLocked(false); return; }
    const t = setTimeout(() => setLockTimer(lt => lt - 1), 1000);
    return () => clearTimeout(t);
  }, [lockTimer]);

  useEffect(() => {
    socket.on('block_rejected', ({ reason }: { reason: string }) => {
      submittingRef.current = false;
      addLog(`Rejected: ${reason}`);
    });
    socket.on('mining_error', ({ message }: { message: string }) => {
      submittingRef.current = false;
      setStatusMsg({ text: message, isError: true });
      addLog(message);
    });
    socket.on('mining_lockout', ({ seconds, message }: { seconds: number; message?: string }) => {
      setLocked(true);
      setLockTimer(seconds);
      if (message) {
        setStatusMsg({ text: `${message} (${seconds}s cooldown)`, isError: true });
      } else {
        setStatusMsg(prev => prev ?? { text: `Invalid block submitted (${seconds}s cooldown).`, isError: true });
      }
    });
    return () => {
      socket.off('block_rejected');
      socket.off('mining_error');
      socket.off('mining_lockout');
    };
  }, [socket, addLog]);

  const stepNonce = async () => {
    if (locked || (tamperChallenge && !tamperDismissed) || submittingRef.current) return;
    const n = (nonceRef.current + 1) % MAX_NONCE;
    nonceRef.current = n;
    setNonce(n);
    const h = await computeHash(n);
    setCurrentHash(h);
    if (h.startsWith(myPrefixRef.current) && !submittingRef.current) {
      submittingRef.current = true;
      submitBlock(n);
      recordMyBlock();
      submitTimeoutRef.current = window.setTimeout(() => { submittingRef.current = false; }, 3000);
    }
  };

  const submitCurrent = () => {
    if (!currentHash.startsWith(myPrefixRef.current) || submittingRef.current || locked) return;
    submittingRef.current = true;
    submitBlock(nonce);
    recordMyBlock();
    submitTimeoutRef.current = window.setTimeout(() => { submittingRef.current = false; }, 3000);
  };

  const handleTamper = (choseA: boolean) => {
    if (!tamperChallenge || tamperDismissed) return;
    const choseValid = tamperChallenge.validIsA ? choseA : !choseA;
    setTamperDismissed(true);
    if (choseValid) setStatusMsg({ text: 'Tamper check passed. Mining resumed.', isError: false });
    else { setLocked(true); setLockTimer(10); setStatusMsg({ text: 'Incorrect block selected. 10-second cooldown.', isError: true }); }
    socket.emit('resolve_tamper', { choseValid });
  };

  const upgrade = (level: number) => socket.emit('upgrade_miner', { level });

  const hashColor = currentHash.startsWith(myPrefixRef.current) ? 'text-emerald-400' : 'text-slate-400';
  const blockHeaderPreview = latestBlock
    ? {
        index: latestBlock.index + 1,
        previousHash: latestBlock.hash,
        merkleRoot: candidateMerkleRoot || 'computing...',
        nonce,
      }
    : null;
  const inspectedBlock = inspectedBlockIndex !== null
    ? recentBlocks.find(b => b.index === inspectedBlockIndex) ?? null
    : null;

  return (
    <div className="min-h-screen bg-zinc-950 p-4 max-w-5xl mx-auto">
      {halvingAlert && (
        <div className="bg-amber-950/70 border border-amber-500/70 text-amber-200 text-center py-2.5 px-4 rounded-xl mb-4 font-semibold text-sm">
          Halving Event: Block subsidy reduced to {currentBlockReward} coins
        </div>
      )}
      {orphanAlert && (
        <div className="bg-zinc-900 border border-zinc-700 text-zinc-300 text-center py-2 px-4 rounded-xl mb-4 text-xs font-mono">
          {orphanAlert}
        </div>
      )}

      {/* HUD */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-3 text-center">
          <div className="text-zinc-500 text-[11px] font-mono uppercase tracking-wider">Coins</div>
          <div className="text-emerald-400 font-mono font-bold text-xl mt-0.5">{player.coinBalance.toFixed(2)}</div>
        </div>
        <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-3 text-center">
          <div className="text-zinc-500 text-[11px] font-mono uppercase tracking-wider">Blocks Mined</div>
          <div className="text-amber-400 font-mono font-bold text-xl mt-0.5">{player.blocksMined}</div>
        </div>
        <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-3 text-center">
          <div className="text-zinc-500 text-[11px] font-mono uppercase tracking-wider">Target Prefix</div>
          <div className="text-amber-300 font-mono font-bold text-xl mt-0.5">{myPrefixRef.current}…</div>
        </div>
        <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-3 text-center">
          <div className="text-zinc-500 text-[11px] font-mono uppercase tracking-wider">Fees Earned</div>
          <div className="text-emerald-300 font-mono font-bold text-xl mt-0.5">{(player.totalFeesEarned ?? 0).toFixed(2)}</div>
        </div>
      </div>

      {/* Compact status bar */}
      <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-lg px-3.5 py-2 mb-4 flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-zinc-400">
        <div className="flex items-center gap-2">
          <span className={`h-1.5 w-1.5 rounded-full ${phase === 'MINING' ? 'bg-emerald-400' : 'bg-red-400'}`} />
          <span>Phase: <span className="text-zinc-200">{phase}</span></span>
          <span className="text-zinc-700">|</span>
          <span>Tip: <span className="text-zinc-200">#{latestBlock?.index ?? '?'}</span></span>
        </div>
        <div className="text-zinc-500 truncate">{activityNote}</div>
      </div>

      {/* Block Chain Visualization */}
      <div className="mb-4">
        <div className="flex items-center justify-between text-zinc-400 text-xs mb-2">
          <span className="font-mono uppercase tracking-wider text-[11px]">Blockchain — last {recentBlocks.length} blocks</span>
          <span className="text-zinc-500">Click any block to inspect its Merkle Root</span>
        </div>
        <div className="flex items-center gap-1 overflow-x-auto pb-2">
          {recentBlocks.map((b, i) => {
            const isYours = b.miner === player.username;
            const isGenesis = b.index === 0;
            const isInspected = inspectedBlock?.index === b.index;
            return (
              <div key={b.index} className="flex items-center gap-1 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => setInspectedBlockIndex(isInspected ? null : b.index)}
                  title={`Inspect Block #${b.index} Merkle Tree`}
                  className={`text-left rounded-lg border p-2.5 w-32 transition-all ${
                    isGenesis ? 'border-zinc-700 bg-zinc-900' :
                    isYours ? 'border-emerald-700/80 bg-emerald-950/40' :
                    'border-zinc-800 bg-zinc-900/90'
                  } ${isInspected ? 'ring-2 ring-amber-400 border-amber-400' : 'hover:border-amber-500/70'}`}
                >
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-zinc-400 font-mono text-xs">#{b.index}</span>
                    {isYours && <span className="text-emerald-400 font-mono text-[10px] uppercase">you</span>}
                  </div>
                  <div className="font-mono text-xs text-amber-300 truncate">{b.hash.slice(0, 8)}…</div>
                  <div className="font-mono text-[10px] text-amber-400/80 truncate mt-0.5" title={`Merkle Root: ${b.merkleRoot ?? '—'}`}>
                    MR: {b.merkleRoot ? `${b.merkleRoot.slice(0, 8)}…` : '—'}
                  </div>
                  {!isGenesis && (
                    <div className="text-zinc-500 text-xs mt-1 truncate">{b.miner}</div>
                  )}
                  {!isGenesis && (
                    <div className="text-emerald-400 font-mono text-xs">
                      +{b.reward}
                      {b.totalFees ? <span className="text-zinc-400"> ({b.totalFees}f)</span> : null}
                    </div>
                  )}
                </button>
                {i < recentBlocks.length - 1 && (
                  <span className="text-zinc-700 text-sm font-mono">→</span>
                )}
              </div>
            );
          })}
          {/* Candidate block (being mined) */}
          <span className="text-zinc-700 text-sm font-mono flex-shrink-0">→</span>
          <button
            type="button"
            onClick={() => setInspectedBlockIndex(null)}
            title="Inspect live Candidate Block Merkle Tree"
            className={`text-left rounded-lg border border-dashed bg-zinc-950 p-2.5 w-32 flex-shrink-0 transition-all ${
              inspectedBlock === null
                ? 'border-amber-400 ring-1 ring-amber-400/60'
                : 'border-zinc-700 hover:border-amber-500/70'
            }`}
          >
            <div className="flex justify-between items-center text-zinc-400 font-mono text-xs mb-1">
              <span>#{blockHeaderPreview?.index ?? '?'}</span>
              <span className="text-[10px] text-amber-400">LIVE</span>
            </div>
            <div className="font-mono text-xs text-zinc-500">mining…</div>
            <div className="font-mono text-[10px] text-amber-400/70 truncate mt-0.5">
              MR: {candidateMerkleRoot ? `${candidateMerkleRoot.slice(0, 8)}…` : '…'}
            </div>
            <div className="text-zinc-500 font-mono text-xs mt-1">nonce: {nonce}</div>
          </button>
        </div>
      </div>

      {/* Tamper Challenge */}
      {tamperChallenge && !tamperDismissed && (
        <div className="bg-red-950/70 border border-red-600/80 rounded-xl p-4 mb-4">
          <h3 className="text-red-300 font-semibold mb-2">Tamper Challenge — Block #{tamperChallenge.blockIndex}</h3>
          <p className="text-zinc-300 text-sm mb-3">
            One block contains an <span className="text-red-300 font-semibold">invalid transaction</span>.
            Select the valid block to continue mining. Wrong choice applies a 10s cooldown.
          </p>
          <div className="grid grid-cols-2 gap-3">
            {[
              { blk: tamperChallenge.validIsA ? tamperChallenge.validBlock : tamperChallenge.tamperedBlock, isA: true },
              { blk: tamperChallenge.validIsA ? tamperChallenge.tamperedBlock : tamperChallenge.validBlock, isA: false },
            ].map(({ blk, isA }) => (
              <button
                key={isA ? 'a' : 'b'}
                onClick={() => handleTamper(isA)}
                className="bg-zinc-900 border border-zinc-700 hover:border-amber-500 rounded-lg p-3 text-left transition-colors"
              >
                <div className="text-amber-400 font-semibold mb-2">Block {isA ? 'A' : 'B'}</div>
                <pre className="text-xs text-zinc-300 overflow-auto max-h-24">
                  {JSON.stringify(blk.transactions, null, 2)}
                </pre>
              </button>
            ))}
          </div>
        </div>
      )}

      {statusMsg && (
        <div
          className={`rounded-lg border px-3.5 py-2.5 mb-3 text-sm flex items-center justify-between gap-3 ${
            statusMsg.isError
              ? 'bg-red-950/75 border-red-500/70 text-red-200'
              : 'bg-zinc-900 border-zinc-700 text-zinc-200'
          }`}
        >
          <span>{statusMsg.text}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="text-xs opacity-75 hover:opacity-100 px-2 py-0.5 rounded border border-current"
          >
            Dismiss
          </button>
        </div>
      )}

      {locked && (
        <div className="bg-red-950/90 border border-red-500/80 text-red-200 text-center py-2 rounded-lg mb-4 font-mono text-sm font-semibold">
          Mining Cooldown — {lockTimer}s remaining
        </div>
      )}

      {/* Mempool Transaction Picker Panel */}
      <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-4 mb-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-zinc-100 font-semibold">Mempool — Pack Up to 4 Transactions</h3>
            <p className="text-zinc-400 text-xs mt-0.5">
              Cross-check signatures, Confirmed Ledger balances, Input − Output fees, and UTXO IDs before packing.
            </p>
          </div>
          <span className="text-xs font-mono bg-zinc-950 border border-zinc-700 text-zinc-200 px-2.5 py-1 rounded">
            Selected: {selectedTxs.length} / 4
          </span>
        </div>

        {/* Compact Confirmed Ledger Bar */}
        {Object.keys(ledger).length > 0 && (
          <div className="mb-3 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono">
            <span className="text-amber-400 font-bold uppercase tracking-wider">Confirmed Ledger:</span>
            {Object.entries(ledger).map(([name, balance]) => (
              <span key={name} className="text-slate-300">
                {name}: <span className="text-emerald-300 font-bold">{balance}</span>
              </span>
            ))}
          </div>
        )}

        {mempool.length === 0 ? (
          <div className="text-slate-500 text-sm py-3 text-center">Waiting for mempool transactions…</div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {mempool.map(tx => {
              const isSelected = selectedTxIds.includes(tx.id);
              return (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => toggleTx(tx.id)}
                  className={`text-left rounded-lg border p-3 transition-all ${
                    isSelected
                      ? 'border-emerald-500 bg-emerald-950/40 ring-1 ring-emerald-500/50'
                      : 'border-slate-700 bg-slate-950 hover:border-slate-500'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-slate-100 font-bold text-sm truncate">
                      {tx.sender} → {tx.recipient}
                    </span>
                    <input
                      type="checkbox"
                      checked={isSelected}
                      readOnly
                      className="accent-emerald-500 pointer-events-none"
                    />
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 mb-1.5">
                    {tx.utxoId}
                  </div>
                  <div className="flex justify-between text-xs text-slate-300 font-mono mb-1.5">
                    <span>In: {tx.inputAmount}</span>
                    <span>Out: {tx.outputAmount}</span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 truncate mb-2">
                    Signed by: <span className="text-slate-200">{tx.signedBy}</span>{' '}
                    <span className="text-slate-500">({tx.signatureHex})</span>
                  </div>
                  <div className="inline-block text-xs font-mono px-2 py-0.5 rounded bg-slate-800/80 border border-slate-700 text-slate-300">
                    Fee: {tx.fee} Coins
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Interactive Merkle Tree & Root Visualization */}
        <div className="mt-4 pt-3 border-t border-slate-800">
          <MerkleTreeVisualizer
            blockLabel={
              inspectedBlock
                ? `Mined Block #${inspectedBlock.index} (${inspectedBlock.miner})`
                : `Live Candidate #${blockHeaderPreview?.index ?? '?'}`
            }
            isCandidate={!inspectedBlock}
            transactions={inspectedBlock ? inspectedBlock.transactions : selectedTxs}
            blockHash={inspectedBlock ? inspectedBlock.hash : currentHash}
            expectedRoot={inspectedBlock ? inspectedBlock.merkleRoot : undefined}
            onResetToCandidate={() => setInspectedBlockIndex(null)}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Block Inspector */}
        <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-4">
          <h3 className="text-zinc-100 font-semibold mb-3">Candidate Block Header #{blockHeaderPreview?.index ?? '?'}</h3>
          <pre className="text-xs text-zinc-300 bg-zinc-950 border border-zinc-800/80 rounded-lg p-3 overflow-auto max-h-40">
            {JSON.stringify(blockHeaderPreview, null, 2)}
          </pre>
          <div className="mt-3">
            <div className="text-zinc-400 text-xs mb-1">Nonce</div>
            <input
              type="number"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 font-mono text-sm text-zinc-100 focus:outline-none focus:border-emerald-500"
              value={nonce}
              min={0}
              max={MAX_NONCE}
              onChange={e => {
                const n = Math.min(MAX_NONCE, Math.max(0, parseInt(e.target.value) || 0));
                nonceRef.current = n;
                setNonce(n);
              }}
            />
          </div>
          <div className="mt-3 bg-zinc-950 border border-zinc-800/80 rounded-lg p-2.5">
            <div className="text-zinc-500 text-xs mb-1">Hash Output:</div>
            <div className={`font-mono text-xs break-all ${hashColor}`}>{currentHash || '—'}</div>
            {matchedTier > 0 && (
              <div className="mt-1.5 text-xs">
                <span className="text-emerald-400 font-semibold">Tier {matchedTier} match</span>
                <span className="text-zinc-500 ml-2 font-mono">
                  +{(TIER_CONFIG[matchedTier].reward * halvingMultiplier).toFixed(4).replace(/\.?0+$/, '')} subsidy
                  {selectedFees !== 0 ? ` + ${selectedFees} fees` : ''}
                </span>
              </div>
            )}
          </div>
          {currentHash.startsWith(myPrefixRef.current) && (
            <button
              onClick={submitCurrent}
              disabled={locked}
              className="mt-3 w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-zinc-950 font-semibold py-2.5 rounded-lg transition-colors text-sm"
            >
              Valid Hash — Submit Block
            </button>
          )}
          <div className="text-zinc-500 text-xs mt-2">
            Target: starts with <span className="text-amber-400 font-mono">{myPrefixRef.current}</span>
            <span className="text-zinc-600 ml-2">(~1 in {Math.pow(16, myPrefixRef.current.length)} attempts)</span>
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-col gap-3">
          <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-4">
            <h3 className="text-zinc-100 font-semibold mb-2">Mining Controls</h3>
            <div className="mb-3 rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-xs">
              <span className="text-zinc-400">Potential Reward: </span>
              <span className="text-emerald-300 font-mono font-semibold">
                {subsidy} (Subsidy) + {selectedFees} (Tx Fees) = {potentialReward} Coins
              </span>
            </div>
            <button
              onClick={stepNonce}
              disabled={locked || (!!tamperChallenge && !tamperDismissed)}
              className="w-full bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-100 font-medium text-sm py-2 rounded-lg mb-2 transition-colors"
            >
              Step Nonce (+1)
            </button>
            {player.hashRateLevel > 1 && (
              <button
                onClick={() => setMining(m => !m)}
                disabled={locked}
                className={`w-full py-2 rounded-lg font-semibold text-sm transition-colors ${mining ? 'bg-red-700 hover:bg-red-600 text-white' : 'bg-emerald-600 hover:bg-emerald-500 text-zinc-950'} disabled:opacity-40`}
              >
                {mining ? 'Stop Auto-Miner' : 'Start Auto-Miner'}
              </button>
            )}
            {player.hashRateLevel > 1 && (
              <div className="text-zinc-400 text-xs font-mono mt-2 text-center">
                Auto-miner: {HASH_RATES[player.hashRateLevel]} H/s (Level {player.hashRateLevel})
              </div>
            )}
          </div>

          {/* Upgrade Shop */}
          <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-4">
            <h3 className="text-zinc-100 font-semibold mb-1">Hardware Upgrades</h3>
            <p className="text-zinc-500 text-xs mb-3">Spend mined coins to automate hashing.</p>
            {[2, 3, 4].map(lvl => {
              const owned = player.hashRateLevel >= lvl;
              const canAfford = player.coinBalance >= UPGRADE_COSTS[lvl];
              return (
                <button
                  key={lvl}
                  onClick={() => upgrade(lvl)}
                  disabled={owned || !canAfford}
                  className="w-full mb-2 last:mb-0 bg-zinc-950 hover:bg-zinc-800/80 disabled:opacity-40 border border-zinc-800 rounded-lg px-3 py-2.5 text-left transition-colors"
                >
                  <div className="flex justify-between items-center">
                    <span className="text-amber-400 font-semibold text-sm">Level {lvl} — {HASH_RATES[lvl]} H/s</span>
                    {owned
                      ? <span className="text-emerald-400 font-mono text-xs">Active</span>
                      : <span className="text-zinc-400 font-mono text-xs">{UPGRADE_COSTS[lvl]} coins</span>
                    }
                  </div>
                  <div className="text-zinc-500 text-xs mt-0.5">
                    {HASH_RATES[lvl]} nonces/sec · target <span className="font-mono text-amber-300">{TIER_CONFIG[lvl].prefix}…</span> · {TIER_CONFIG[lvl].reward} coins/block
                  </div>
                  {!owned && !canAfford && (
                    <div className="text-red-400 text-xs mt-0.5">Need {UPGRADE_COSTS[lvl] - Math.floor(player.coinBalance)} more coins</div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
