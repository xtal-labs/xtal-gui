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
