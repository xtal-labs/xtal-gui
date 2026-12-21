import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StakeCard } from "../src/components/Validator/StakeCard";
import { TooltipProvider } from "../src/components/ui/tooltip";
import { tauriCommand } from "../src/hooks/useTauriCommand";
import { recoveryProgress, type WalletSyncStatus } from "../src/lib/walletRecovery";
import { refreshValidatorBalance, refreshWalletBalances } from "../src/stores/walletSession";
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

const xtal = (amount: number) => String(BigInt(amount) * 10n ** 9n);

/**
 * The stake card's rows as the user sees them, amounts in whole XTAL. Each
 * argument overrides an otherwise empty validator.
 */
async function stakeCardRows(activeStake: number, balance: Record<string, unknown>) {
  const store = useValidatorStore.getState();
  store.setLoaded(true, "validator", "validator-address");
  store.setValidatorInfo({
    address: "validator-address",
    effectiveStake: xtal(activeStake),
    isActive: true,
    activeProductions: [],
    totalFruitsProduced: 0,
    productionStats: [],
  });
  mockIPC((command) => {
    assert.equal(command, "get_validator_balance_info");
    return {
      available_balance: "0",
      withdrawable_stake: "0",
      pending_stake: "0",
      total_stake: "0",
      pending_unstake: "0",
      immature_balance: "0",
      sponsored_stake: [],
      ...balance,
    };
  });
  await refreshValidatorBalance("validator-address");
  const state = useValidatorStore.getState();
  const markup = renderToStaticMarkup(createElement(TooltipProvider, null, createElement(StakeCard, {
    ...state,
    activeStake: state.effectiveStake,
    sponsoredStake: state.sponsoredStake.map((entry) => ({ ...entry, label: "sponsor" })),
    canUnstake: true,
    hideBalances: false,
    onToggleHide() {},
    onStake() {},
    onUnstake() {},
  })));
  const text = markup.replace(/<svg.*?<\/svg>/g, "").replace(/<[^>]*>/g, "|").replace(/\|+/g, "|");
  return Object.fromEntries(
    [...text.matchAll(/\|([^|\d]+)\|([\d,.]+) XTAL/g)].map(([, label, amount]) => [label, Number(amount.replaceAll(",", ""))])
  );
}

test("the stake card gives every balance one row and hides the empty ones", async () => {
  assert.deepEqual(await stakeCardRows(0, {}), { Available: 0 });
  assert.deepEqual(
    await stakeCardRows(20, {
      available_balance: xtal(1),
      withdrawable_stake: xtal(20),
      pending_stake: xtal(300),
      total_stake: xtal(320),
      pending_unstake: xtal(4000),
      immature_balance: xtal(50_000),
    }),
    {
      Available: 1,
      "Pending stake": 300,
      // Unstake returns still in their lock count as immature, as in the wallet.
      Immature: 54_000,
    }
  );
});

test("pending stake is all stake that consensus does not count yet", async () => {
  const pending = async (activeStake: number, balance: Record<string, unknown>) =>
    (await stakeCardRows(activeStake, balance))["Pending stake"];

  const locked = { pending_stake: xtal(2000), total_stake: xtal(2000) };
  assert.equal(await pending(0, locked), 2000, "just staked");
  const matured = { withdrawable_stake: xtal(2000), total_stake: xtal(2000) };
  assert.equal(await pending(0, matured), 2000, "matured, before the epoch boundary");
  assert.equal(await pending(2000, matured), undefined, "active");

  const belowMinimum = { withdrawable_stake: xtal(500), total_stake: xtal(500) };
  assert.equal(await pending(0, belowMinimum), 500, "below the network minimum");

  // Consensus counts unstaked coins until the boundary, so active is the larger.
  const unstaked = await stakeCardRows(2000, {
    withdrawable_stake: xtal(500),
    total_stake: xtal(500),
    pending_unstake: xtal(1500),
  });
  assert.deepEqual(unstaked, { Available: 0, Immature: 1500 });
});

test("sponsored stake is itemised below the stake it is part of", async () => {
  const sponsored = {
    withdrawable_stake: xtal(2000),
    total_stake: xtal(2500),
    sponsored_stake: [{ contract: "0x07", mature: "0", pending: xtal(500), total: xtal(500) }],
  };
  assert.deepEqual(await stakeCardRows(2000, sponsored), {
    Available: 0,
    "Pending stake": 500,
    "Sponsoring sponsor": 500,
  });
  assert.deepEqual(await stakeCardRows(2500, sponsored), {
    Available: 0,
    "Sponsoring sponsor": 500,
  });
});
