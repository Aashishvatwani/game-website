import { useEffect, useState } from 'react';
import { MempoolTx } from '../types';
import { computeMerkleTree, MerkleNode, MerkleTreeDetails } from '../utils/crypto';

interface Props {
  blockLabel: string;
  isCandidate: boolean;
  transactions: MempoolTx[];
  blockHash?: string;
  expectedRoot?: string;
  onResetToCandidate?: () => void;
}

function formatHash(hash: string, showFull: boolean, previewLen = 10): string {
  if (!hash) return '—';
  if (showFull) return hash;
  return `${hash.slice(0, previewLen)}…${hash.slice(-5)}`;
}

export default function MerkleTreeVisualizer({
  blockLabel,
  isCandidate,
  transactions,
  blockHash,
  expectedRoot,
  onResetToCandidate,
}: Props) {
  const [tree, setTree] = useState<MerkleTreeDetails>({
    root: '',
    isEmpty: transactions.length === 0,
    leaves: [],
    branches: [],
  });
  const [showFullHashes, setShowFullHashes] = useState(false);

  useEffect(() => {
    let cancelled = false;
    computeMerkleTree(transactions).then(res => {
      if (!cancelled) setTree(res);
    });
    return () => {
      cancelled = true;
    };
  }, [transactions]);

  const rootMatchesExpected = !expectedRoot || (tree.root !== '' && tree.root === expectedRoot);
  const hasBranches = tree.branches.length > 0;

  return (
    <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-amber-400 font-bold text-sm">🌳 Merkle Tree Visualization</span>
          <span
            className={`text-xs font-mono px-2 py-0.5 rounded border ${
              isCandidate
                ? 'bg-emerald-950/60 border-emerald-700/70 text-emerald-300'
                : 'bg-slate-900 border-slate-600 text-slate-300'
            }`}
          >
            {blockLabel}
          </span>
          <span className="text-[11px] font-mono text-slate-400 bg-slate-900 border border-slate-800 px-2 py-0.5 rounded">
            {transactions.length} tx{transactions.length === 1 ? '' : 's'} · {hasBranches ? '3 levels' : tree.isEmpty ? '1 level' : '2 levels'}
          </span>
          {!isCandidate && expectedRoot && tree.root && (
            <span
              className={`text-xs font-mono px-2 py-0.5 rounded border ${
                rootMatchesExpected
                  ? 'bg-emerald-950/60 border-emerald-700 text-emerald-300'
                  : 'bg-red-950/70 border-red-600 text-red-300'
              }`}
            >
              {rootMatchesExpected ? '✓ Root Verified' : '✕ Root Mismatch'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!isCandidate && onResetToCandidate && (
            <button
              type="button"
              onClick={onResetToCandidate}
              className="text-xs px-2.5 py-1 rounded bg-emerald-900/60 hover:bg-emerald-800/70 border border-emerald-600/60 text-emerald-200 transition-colors"
            >
              ← Back to Live Candidate
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowFullHashes(v => !v)}
            className="text-xs px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 transition-colors"
          >
            {showFullHashes ? 'Compact Hashes' : 'Full SHA-256'}
          </button>
        </div>
      </div>

      {/* Block Header Linkage Banner */}
      <div className="flex flex-col items-center">
        {blockHash && (
          <>
            <div className="w-full max-w-2xl rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
              <span className="text-slate-400">
                Block Hash <span className="text-slate-600">(index + prevHash + merkleRoot + nonce)</span>
              </span>
              <span className="text-emerald-300 break-all">{formatHash(blockHash, showFullHashes, 14)}</span>
            </div>
            <div className="flex flex-col items-center text-slate-600 text-[10px] font-mono my-1">
              <span>▲ feeds into header</span>
            </div>
          </>
        )}

        {/* Root Node */}
        <div
          key={tree.root}
          className="w-full max-w-xl rounded-lg border-2 border-amber-500/70 bg-amber-950/35 px-4 py-2.5 text-center shadow-sm"
        >
          <div className="flex items-center justify-center gap-2 mb-1">
            <span className="text-[11px] uppercase tracking-wider font-bold text-amber-300">
              Merkle Root
            </span>
            <span className="text-[10px] font-mono text-amber-400/80 bg-amber-950/80 border border-amber-700/50 px-1.5 py-0.5 rounded">
              {tree.isEmpty
                ? 'SHA256("EMPTY_BLOCK")'
                : hasBranches
                  ? 'SHA256(Branch 1 + Branch 2)'
                  : 'SHA256(Leaf 1 + Leaf 2)'}
            </span>
          </div>
          <div className="font-mono text-xs text-amber-200 break-all select-all">
            {tree.root ? formatHash(tree.root, showFullHashes, 18) : 'computing…'}
          </div>
        </div>

        {/* Empty Block */}
        {tree.isEmpty ? (
          <div className="flex flex-col items-center w-full max-w-xl">
            <svg viewBox="0 0 200 36" className="w-40 h-9 overflow-visible" aria-hidden="true">
              <line x1="100" y1="0" x2="100" y2="36" stroke="#f59e0b" strokeOpacity="0.55" strokeWidth="2" />
            </svg>
            <div className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-center text-xs font-mono text-slate-400">
              <div className="text-slate-300 font-bold mb-0.5">EMPTY_BLOCK</div>
              <div>No transactions packed — constant leaf input</div>
            </div>
          </div>
        ) : hasBranches ? (
          /* 3-Level Tree (3 or 4 transactions): Root -> 2 Branches -> 4 Leaves -> Txs */
          <div className="w-full flex flex-col items-center">
            <ForkConnector label="B1 + B2" rightDashed={false} maxWidthClass="max-w-xl" />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 w-full">
              {tree.branches.map((branch, branchIdx) => {
                const leftLeaf = tree.leaves[branchIdx * 2];
                const rightLeaf = tree.leaves[branchIdx * 2 + 1];
                return (
                  <div key={branch.label} className="flex flex-col items-center bg-slate-900/35 border border-slate-800/80 rounded-xl p-3">
                    {/* Intermediate Branch Node */}
                    <div className="w-full rounded-lg border border-sky-600/70 bg-sky-950/25 px-3 py-2 text-center">
                      <div className="flex items-center justify-between text-[11px] font-mono mb-1">
                        <span className="text-sky-300 font-bold">{branch.label}</span>
                        <span className="text-slate-400">{branch.formula}</span>
                      </div>
                      <div className="font-mono text-xs text-sky-200 break-all select-all">
                        {formatHash(branch.hash, showFullHashes, 14)}
                      </div>
                    </div>

                    <ForkConnector
                      label={rightLeaf?.isDuplicated ? `L${branchIdx * 2 + 1} + L${branchIdx * 2 + 1}` : `L${branchIdx * 2 + 1} + L${branchIdx * 2 + 2}`}
                      rightDashed={!!rightLeaf?.isDuplicated}
                      maxWidthClass="max-w-xs"
                    />

                    {/* Pair of Leaves under this Branch */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full">
                      {[leftLeaf, rightLeaf].map((leaf, offset) =>
                        leaf ? (
                          <LeafColumn
                            key={`${branchIdx}-${offset}`}
                            leaf={leaf}
                            transactions={transactions}
                            showFullHashes={showFullHashes}
                            compact
                          />
                        ) : null,
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* 2-Level Tree (1 or 2 transactions): Root -> 2 Leaves -> Txs */
          <div className="w-full max-w-2xl flex flex-col items-center">
            <ForkConnector
              label={tree.leaves[1]?.isDuplicated ? 'L1 + L1' : 'L1 + L2'}
              rightDashed={!!tree.leaves[1]?.isDuplicated}
              maxWidthClass="max-w-md"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
              {tree.leaves.map((leaf, idx) => (
                <LeafColumn
                  key={idx}
                  leaf={leaf}
                  transactions={transactions}
                  showFullHashes={showFullHashes}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ForkConnector({
  label,
  rightDashed,
  maxWidthClass,
}: {
  label: string;
  rightDashed: boolean;
  maxWidthClass: string;
}) {
  return (
    <svg viewBox="0 0 400 44" className={`w-full ${maxWidthClass} h-11 overflow-visible`} aria-hidden="true">
      <path
        d="M 200 0 C 200 22, 95 20, 95 44"
        fill="none"
        stroke="#10b981"
        strokeOpacity="0.6"
        strokeWidth="2"
      />
      <path
        d="M 200 0 C 200 22, 305 20, 305 44"
        fill="none"
        stroke={rightDashed ? '#f59e0b' : '#10b981'}
        strokeOpacity="0.6"
        strokeWidth="2"
        strokeDasharray={rightDashed ? '5 4' : undefined}
      />
      <rect x="152" y="11" width="96" height="18" rx="4" fill="#0f172a" stroke="#475569" strokeWidth="1" />
      <text x="200" y="23" textAnchor="middle" fill="#fcd34d" fontSize="9.5" fontFamily="monospace">
        {label}
      </text>
    </svg>
  );
}

function LeafColumn({
  leaf,
  transactions,
  showFullHashes,
  compact = false,
}: {
  leaf: MerkleNode;
  transactions: MempoolTx[];
  showFullHashes: boolean;
  compact?: boolean;
}) {
  const tx = leaf.txIndex !== undefined ? transactions[leaf.txIndex] : undefined;
  const dupSourceTx = leaf.isDuplicated ? transactions[transactions.length - 1] : undefined;

  return (
    <div className="flex flex-col items-center">
      <div
        className={`w-full rounded-lg p-2.5 text-center ${
          leaf.isDuplicated
            ? 'border border-dashed border-amber-600/80 bg-amber-950/20'
            : 'border border-emerald-700/80 bg-slate-900'
        }`}
      >
        <div className="flex items-center justify-between text-[11px] font-mono mb-1 gap-1">
          <span className={leaf.isDuplicated ? 'text-amber-300 font-bold' : 'text-emerald-400 font-bold'}>
            {leaf.label}
          </span>
          <span className="text-slate-500 truncate">{leaf.formula}</span>
        </div>
        <div
          className={`font-mono text-xs break-all select-all ${
            leaf.isDuplicated ? 'text-amber-200' : 'text-emerald-200'
          }`}
        >
          {formatHash(leaf.hash, showFullHashes, compact ? 10 : 14)}
        </div>
      </div>

      <div
        className={`h-4 w-px ${
          leaf.isDuplicated ? 'border-l border-dashed border-amber-600/60' : 'bg-emerald-700/60'
        }`}
      />
      <div className="text-[10px] font-mono text-slate-500 mb-1">
        {leaf.isDuplicated ? '↺ odd leaf duplicated' : '▲ SHA-256'}
      </div>

      {leaf.isDuplicated && dupSourceTx ? (
        <div className="w-full rounded-lg border border-dashed border-amber-700/60 bg-slate-900/50 p-2 text-center text-[11px] text-amber-300/80">
          <div className="font-bold mb-0.5">Bitcoin Odd-Leaf Rule</div>
          <div className="text-slate-400">
            Paired copy of {dupSourceTx.sender} → {dupSourceTx.recipient}
          </div>
        </div>
      ) : tx && leaf.txIndex !== undefined ? (
        <TxLeafCard tx={tx} label={`Tx ${leaf.txIndex + 1}`} />
      ) : null}
    </div>
  );
}

function TxLeafCard({ tx, label }: { tx: MempoolTx; label: string }) {
  return (
    <div className="w-full rounded-lg border border-slate-700 bg-slate-900/90 p-2.5 text-xs">
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="font-bold text-slate-200 truncate">
          {label}: {tx.sender} → {tx.recipient}
        </span>
        <span className="font-mono px-1.5 py-0.5 rounded text-[11px] bg-slate-800 border border-slate-700 text-slate-300">
          Fee {tx.fee}
        </span>
      </div>
      <div className="flex justify-between font-mono text-[11px] text-slate-400">
        <span>In: {tx.inputAmount}</span>
        <span>Out: {tx.outputAmount}</span>
      </div>
      {tx.utxoId && (
        <div className="font-mono text-[10px] text-slate-500 mt-1 truncate">
          {tx.utxoId} · Signed: {tx.signedBy}
        </div>
      )}
    </div>
  );
}
