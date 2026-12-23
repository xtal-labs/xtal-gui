import type { SyncPhase, SyncProgress } from "@/types";

/** User-facing sync status shared by every sync badge in the app. */
export type SyncStatus = "synced" | "syncing" | "no_peers" | "idle";

/** Display name of each sync phase. */
export const SYNC_PHASE_LABEL: Record<SyncPhase, string> = {
  idle: "Idle",
  syncing_headers: "Downloading Headers",
  syncing_fruit_headers: "Downloading Fruit Headers",
  syncing_fruits: "Downloading Fruits",
  syncing_leaves: "Processing Leaves",
  downloading_state: "Downloading State",
  reconciling_utxos: "Reconciling UTXOs",
  executing_to_tip: "Executing Blocks",
  synced: "Synced",
  failed: "Failed",
};

/** How far the current phase has come, e.g. "12 / 40 leaves". */
export function syncPhaseDetail(progress: SyncProgress): string {
  const count = (n?: number) => (n ?? 0).toLocaleString();
  const stems = (progress.stemsComplete ?? 0) + (progress.stemsPending ?? 0);
  const blocks = (progress.targetHeight ?? 0) - (progress.pivotHeight ?? 0);

  switch (progress.phase) {
    case "syncing_headers":
      return `${count(progress.headersReceived)} / ${count(progress.totalHeaders)} headers`;
    case "syncing_fruit_headers":
      return `${count(progress.stemsComplete)} / ${count(stems)} validated`;
    case "syncing_fruits":
      return `${count(progress.stemsComplete)} / ${count(stems)} stems`;
    case "syncing_leaves":
      return `${count(progress.leavesReceived)} / ${count(progress.totalLeaves)} leaves`;
    case "downloading_state":
      return `${count(progress.chunksDownloaded)} chunks`;
    case "reconciling_utxos":
      return `${count(progress.stemsProcessed)} / ${count(progress.totalStems)} stems`;
    case "executing_to_tip":
      return `${count(progress.blocksExecuted)} / ${count(blocks)} blocks`;
    default:
      return "";
  }
}

/**
 * Whether the chain can be presented as current.
 *
 * The sync machine's `synced` is only reached at the end of a peer-driven run.
 * A restart gets one from its first ready peer, but until it finishes, or when
 * every peer is behind this node, the machine rests at `idle`. There the node's
 * chain-health verdict (`keepingUp`: level with every ready peer and still
 * receiving blocks) is what says the chain is current. The verdict is
 * deliberately ignored mid-run and after a failure: an active run is "syncing"
 * even when it is only one leaf short, and a failed run stays visible until the
 * machine clears it.
 *
 * Mirrors `chain_is_current` in `src-tauri/src/commands/blockchain.rs`.
 */
export function isChainCurrent(phase: SyncPhase, keepingUp: boolean): boolean {
  if (phase === "synced") return true;
  if (phase === "idle") return keepingUp;
  return false;
}

/**
 * Derive the sync status shown to the user.
 *
 * `isSynced` is the store's `isChainCurrent` result and is the only thing that
 * may report `synced`. A bare `idle` phase is never evidence that the chain is
 * up to date; it only reads as synced once the health verdict says so.
 */
export function deriveSyncStatus(
  isSynced: boolean,
  peerCount: number,
  phase: SyncPhase
): SyncStatus {
  if (isSynced) return "synced";
  if (peerCount === 0) return "no_peers";
  if (phase === "idle") return "idle";
  return "syncing";
}
