// tauriCommand converts the sync service's response to camelCase recursively.
export interface WalletSyncStatus {
  currentHeight: number;
  targetHeight: number;
  isSyncing: boolean;
  recovery: {
    running: boolean;
    phase: string;
    pass: number;
    derivedKeys: number;
    error: string | null;
  };
}

/**
 * Show the wallet sync banner only when the wallet is more than one block
 * behind the tip. A one-block gap is the normal lag between a new block
 * landing and the wallet scan picking it up, so flagging it would flicker
 * on every block. Heights are on the total (stems + leaves) axis.
 */
export function showWalletSyncBanner(status: WalletSyncStatus | null): boolean {
  return (
    !!status &&
    (status.isSyncing || status.recovery.running) &&
    status.targetHeight - status.currentHeight > 1
  );
}

export function recoveryProgress(status: WalletSyncStatus | null) {
  if (!status?.recovery.running) return "Preparing recovery…";
  const { currentHeight, targetHeight, recovery } = status;
  const pass = recovery.pass > 1 ? `Pass ${recovery.pass} · ` : "";
  if (recovery.phase === "deriving") {
    return `${pass}Discovering addresses (${recovery.derivedKeys.toLocaleString()} added)…`;
  }
  if (!targetHeight) return `${pass}Waiting for chain height…`;
  return `${pass}Scanning blocks ${currentHeight.toLocaleString()} / ${targetHeight.toLocaleString()}`;
}
