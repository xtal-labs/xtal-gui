import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { PAGE_SIZE } from "../src/lib/pagination";
import { loadTransactionPage, refreshHistoryAfterReorg } from "../src/stores/transactionHistory";
import { useValidatorStore } from "../src/stores/validatorStore";
import { useWalletStore } from "../src/stores/walletStore";

Object.assign(globalThis, { window: {} });

afterEach(() => {
  clearMocks();
  useWalletStore.getState().reset();
  useValidatorStore.getState().reset();
});

function history(txid: string) {
  return {
    transactions: [{ txid, tx_type: "coinbase", amount: "50", confirmations: 1, timestamp: 100 }],
    total_count: 1,
    has_more: false,
  };
}

test("a reorg refreshes a loaded validator even without a main wallet", () => {
  useValidatorStore.getState().setLoaded(true, "validator", "validator-address");
  refreshHistoryAfterReorg([]);
  assert.equal(useValidatorStore.getState().refreshTrigger, 1);
  assert.equal(useWalletStore.getState().refreshTrigger, 0);
});

test("both cached lists evict disconnected UTXO entries and keep pending rows", () => {
  useWalletStore.getState().setLoaded(true, "miner");
  useValidatorStore.getState().setLoaded(true, "validator", "validator-address");
  const stores = [useWalletStore, useValidatorStore];
  const kinds = ["coinbase", "standard", "receive", "send", "stake", "unstake", "vm_withdrawal"] as const;
  const tx = { amount: "50", confirmations: 1, timestamp: 100 };
  const disconnected = kinds.map((txType) => ({ ...tx, txType, txid: txType }));
  for (const store of stores) {
    store.getState().setTransactionPage(1, [
      ...disconnected,
      { ...tx, txid: "retained", txType: "stake" },
      { ...tx, txid: "pending", txType: "send", confirmations: 0 },
    ], disconnected.length + 2);
  }
  refreshHistoryAfterReorg([...kinds, "pending", "unrelated"]);
  for (const store of stores) {
    const state = store.getState();
    assert.deepEqual(state.transactions.map((tx) => tx.txid), ["retained", "pending"]);
    assert.equal(state.transactionPagination.totalCount, 2);
  }
});

for (const surface of ["wallet", "validator"] as const) {
  const store = surface === "wallet" ? useWalletStore : useValidatorStore;
  const filters = surface === "wallet"
    ? { address: "miner-address", txTypeFilter: "mining_rewards" }
    : { address: "validator-address" };

  test(`${surface} ignores a pre-reorg page that finishes after the replacement`, async () => {
    useWalletStore.getState().setLoaded(true, "miner");
    useValidatorStore.getState().setLoaded(true, "validator", "validator-address");
    const stale = Promise.withResolvers<ReturnType<typeof history>>();
    mockIPC(() => stale.promise);
    const pending = loadTransactionPage(surface, 1, filters);
    refreshHistoryAfterReorg(["orphan"]);
    assert.equal(store.getState().refreshTrigger, 1);

    // The reorg removed the entire second page. Retain the address and
    // mining-reward filter while clamping back to the first page.
    const offsets: number[] = [];
    mockIPC((command, params) => {
      assert.equal(command, "get_transaction_history");
      const { offset, limit, ...actualFilters } = params as Record<string, unknown>;
      assert.deepEqual(actualFilters, filters);
      assert.equal(limit, PAGE_SIZE);
      offsets.push(offset as number);
      return offset ? { ...history("live"), transactions: [] } : history("live");
    });
    assert.equal(await loadTransactionPage(surface, 2, filters), 1);
    assert.deepEqual(offsets, [PAGE_SIZE, 0]);
    stale.resolve(history("orphan"));
    await pending;

    const state = store.getState();
    assert.deepEqual(state.transactions.map((tx) => tx.txid), ["live"]);
    assert.equal(state.transactionPagination.currentPage, 1);
    assert.equal(state.transactionPagination.totalCount, 1);
  });
}
