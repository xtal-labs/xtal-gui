import type { ConsensusParams } from "@/types";

type LockWindows = Pick<ConsensusParams, "coinbaseMaturityLeaves" | "unstakeLockLeaves">;

function lockWindow(txType: string, params: LockWindows): number | null {
  switch (txType) {
    case "coinbase":
    case "vm_withdrawal":
      return params.coinbaseMaturityLeaves;
    case "unstake":
      return params.unstakeLockLeaves;
    default:
      return null;
  }
}

/**
 * Leaves left before a mining reward, VM withdrawal or unstake return can be
 * spent, or null when there is no countdown to show.
 */
export function leavesUntilMature(
  { txType, confirmations }: { txType: string; confirmations: number },
  params: LockWindows | null
): number | null {
  if (!params || confirmations === 0) return null;
  const window = lockWindow(txType, params);
  if (window === null) return null;

  // Confirmations count the containing leaf; maturity counts the leaves after it.
  const remaining = window - (confirmations - 1);
  return remaining > 0 ? remaining : null;
}
