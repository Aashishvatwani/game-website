import { MempoolTx } from '../types';

export interface MerkleNode {
  hash: string;
  label: string;
  formula: string;
  isDuplicated?: boolean;
  txIndex?: number;
}

export interface MerkleTreeDetails {
  root: string;
  isEmpty: boolean;
  leaves: MerkleNode[];
  branches: MerkleNode[];
}

export async function sha256Hex(data: string): Promise<string> {
  const encoded = new TextEncoder().encode(data);
  const buf = await window.crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(buf))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeMerkleTree(txs: MempoolTx[]): Promise<MerkleTreeDetails> {
  if (txs.length === 0) {
    const root = await sha256Hex('EMPTY_BLOCK');
    return { root, isEmpty: true, leaves: [], branches: [] };
  }

  const rawLeafHashes = await Promise.all(txs.map(tx => sha256Hex(JSON.stringify(tx))));
  const leaves: MerkleNode[] = rawLeafHashes.map((hash, i) => ({
    hash,
    label: `Leaf ${i + 1}`,
    formula: `SHA256(Tx ${i + 1})`,
    txIndex: i,
  }));

  if (leaves.length % 2 === 1) {
    const last = leaves[leaves.length - 1];
    leaves.push({
      hash: last.hash,
      label: `${last.label} (Dup)`,
      formula: 'Odd leaf copied',
      isDuplicated: true,
    });
  }

  // If 2 leaves (1 or 2 txs), hash them directly to produce the root (no intermediate branch layer)
  if (leaves.length === 2) {
    const root = await sha256Hex(leaves[0].hash + leaves[1].hash);
    return { root, isEmpty: false, leaves, branches: [] };
  }

  // 4 leaves (3 or 4 txs): compute 2 intermediate branch nodes, then the root
  const branches: MerkleNode[] = [];
  for (let i = 0; i < leaves.length; i += 2) {
    const left = leaves[i];
    const right = leaves[i + 1];
    const branchHash = await sha256Hex(left.hash + right.hash);
    branches.push({
      hash: branchHash,
      label: `Branch ${i / 2 + 1}`,
      formula: `SHA256(L${i + 1} + ${right.isDuplicated ? `L${i + 1}` : `L${i + 2}`})`,
    });
  }

  // If branches somehow had odd count (> 4 txs), fold iteratively; for 3-4 txs branches.length === 2
  let currentHashes = branches.map(b => b.hash);
  while (currentHashes.length > 1) {
    if (currentHashes.length % 2 === 1) {
      currentHashes.push(currentHashes[currentHashes.length - 1]);
    }
    const next: string[] = [];
    for (let i = 0; i < currentHashes.length; i += 2) {
      next.push(await sha256Hex(currentHashes[i] + currentHashes[i + 1]));
    }
    currentHashes = next;
  }

  return {
    root: currentHashes[0],
    isEmpty: false,
    leaves,
    branches,
  };
}

export async function computeMerkleRoot(txs: MempoolTx[]): Promise<string> {
  const { root } = await computeMerkleTree(txs);
  return root;
}
