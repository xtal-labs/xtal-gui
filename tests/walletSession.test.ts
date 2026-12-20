import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { tauriCommand } from "../src/hooks/useTauriCommand";
import { recoveryProgress, type WalletSyncStatus } from "../src/lib/walletRecovery";
import { refreshWalletBalances } from "../src/stores/walletSession";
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

test("recovery uses the converted block heights and nested key count", async () => {
  const recovery = { running: true, phase: "deriving", pass: 1, derived_keys: 128, error: null };
  mockIPC((command) => {
    assert.equal(command, "get_wallet_sync_status");
    return { current_height: 15670, target_height: 98452, recovery };
  });
  const read = () => tauriCommand<WalletSyncStatus>("get_wallet_sync_status");
  assert.match(recoveryProgress(await read()), /128 added/);
  recovery.phase = "scanning";
  recovery.pass = 2;
  assert.equal(recoveryProgress(await read()),
    `Pass 2 · Scanning blocks ${(15670).toLocaleString()} / ${(98452).toLocaleString()}`);
  assert.match(recoveryProgress(null), /Preparing/);
  assert.match(recoveryProgress({ ...await read(), targetHeight: 0 }), /Waiting/);
});

test("a background balance refresh cannot overwrite a different wallet or validator", async () => {
  const wallet = useWalletStore.getState();
  wallet.setLoaded(true, "miner");
  useValidatorStore.getState().setLoaded(true, "validator", "validator-address");
  mockIPC((command) => {
    if (command === "get_wallet_balance") return { total: "100", pending: "0" };
    assert.equal(command, "get_vm_account_balance");
    return { balance: "25" };
  });
  await refreshWalletBalances("miner");
  assert.equal(useWalletStore.getState().balance.total, "100");
  assert.equal(useWalletStore.getState().vmBalance?.balance, "25");

  const pending = refreshWalletBalances("miner");
  wallet.setLoaded(false, null);
  wallet.setLoaded(true, "another");
  await pending;
  assert.equal(useWalletStore.getState().balance.total, "0");
  assert.equal(useWalletStore.getState().vmBalance, null);
  assert.equal(useValidatorStore.getState().refreshTrigger, 0);
});

test("a slow wallet history read cannot replace the post-recovery page", async () => {
  useWalletStore.getState().setLoaded(true, "miner");
  useValidatorStore.getState().setLoaded(true, "validator", "validator-address");
  const pending = Promise.withResolvers<ReturnType<typeof history>>();
  mockIPC(() => pending.promise);
  const earlier = loadTransactionPage("wallet", 1, {});
  const validator = loadTransactionPage("validator", 1, { address: "validator-address" });
  mockIPC(() => history("recovered"));
  await loadTransactionPage("wallet", 1, {});
  pending.resolve(history("earlier"));
  assert.equal(await earlier, undefined);
  assert.equal(await validator, 1);
  assert.equal(useWalletStore.getState().transactions[0].txid, "recovered");
  assert.equal(useValidatorStore.getState().transactions[0].txid, "earlier");
});
