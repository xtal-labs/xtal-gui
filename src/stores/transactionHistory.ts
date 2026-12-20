import { tauriCommand } from "@/hooks/useTauriCommand";
import { PAGE_SIZE, getPageOffset, normalizePage } from "@/lib/pagination";
import type { TransactionHistoryResponse } from "@/types";
import { useValidatorStore } from "./validatorStore";
import { useWalletStore } from "./walletStore";

const stores = { wallet: useWalletStore, validator: useValidatorStore };
let chainRevision = 0;
// A slow query started during recovery can return after the refreshed page.
// Compare completed reads so frequent block updates can't starve a large wallet.
let nextRead = 0;
const lastApplied = { wallet: 0, validator: 0 };

// A query started on the disconnected branch can finish after the new page,
// even if its original panel has since been unmounted.
export function refreshHistoryAfterReorg(removedUtxoTxids: string[]) {
  chainRevision++;
  const removed = new Set(removedUtxoTxids);
  for (const store of Object.values(stores)) {
    const state = store.getState();
    if (!state.isLoaded) continue;

    // Only the mounted panel will refetch now. Also evict disconnected
    // rows from the other panel's cached page before it can be reopened.
    const kept = state.transactions.filter((tx) => tx.confirmations === 0 || !removed.has(tx.txid));
    const dropped = state.transactions.length - kept.length;
    if (dropped) {
      const { currentPage, totalCount } = state.transactionPagination;
      state.setTransactionPage(currentPage, kept, Math.max(0, totalCount - dropped));
    }
    state.triggerRefresh();
  }
}

export async function loadTransactionPage(
  surface: keyof typeof stores,
  requestedPage: number,
  filters: { address?: string; txTypeFilter?: string }
) {
  const revision = chainRevision;
  const read = ++nextRead;
  const store = stores[surface];
  const { walletName } = store.getState();
  let page = normalizePage(requestedPage);

  for (;;) {
    const result = await tauriCommand<TransactionHistoryResponse>("get_transaction_history", {
      ...filters,
      limit: PAGE_SIZE,
      offset: getPageOffset(page),
    });
    const current = store.getState();
    if (read < lastApplied[surface] || revision !== chainRevision ||
        !current.isLoaded || current.walletName !== walletName) {
      return;
    }

    // Dropping transactions can remove the entire page. Keep the same address
    // and transaction filter when fetching the new last page.
    const lastPage = Math.max(1, Math.ceil(result.totalCount / PAGE_SIZE));
    if (page > lastPage) {
      page = lastPage;
      continue;
    }
    lastApplied[surface] = read;
    current.setTransactionPage(page, result.transactions, result.totalCount);
    return page;
  }
}
