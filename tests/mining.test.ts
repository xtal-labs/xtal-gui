import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { snakeToCamel } from "../src/lib/caseConvert";
import { useMiningStore } from "../src/stores/miningStore";
import type { MiningStats, MiningStatus, WsMiningStats } from "../src/types";

Object.assign(globalThis, { window: {} });
const state = useMiningStore.getState;
const idle = state().stats;
const running = { ...idle, isMining: true, hashRateHps: 1e6, stemsMined: 2, miningUptimeSeconds: 30 };
const status: MiningStatus = {
  isActive: true, walletName: "miner", miningAddress: null, threads: 3, maxThreads: 8,
};

afterEach(() => {
  clearMocks();
  state().reset();
});

test("start commits once, even with repeat clicks, a status refresh and queued idle stats", async () => {
  const start = Promise.withResolvers<void>();
  const calls: string[] = [];
  mockIPC((command, args) => {
    calls.push(command);
    assert.deepEqual(args, { threads: 3 });
    return start.promise;
  });
  state().setThreads(3);
  const pending = state().toggleMining("miner");
  await state().toggleMining("miner");
  state().setStats(running);
  assert.equal(state().isToggling, true);
  assert.equal(state().isActive, false);
  start.resolve();
  await pending;
  assert.deepEqual(calls, ["start_mining"]);
  assert.equal(state().isActive, true);
  assert.equal(state().isToggling, false);

  state().setStatus(status);
  state().setStats(idle);
  assert.equal(state().isActive, true);
  assert.equal(state().miningWalletName, "miner");
  state().setStats(running);
  assert.equal(state().hashRateHistory.length, 1);
  // Once confirmed, an external stop should take effect immediately.
  state().setStats(idle);
  assert.equal(state().isActive, false);
});

test("a stats snapshot without the WebSocket running flag cannot flip the button", () => {
  state().setStatus(status);
  const before = state();
  state().setStats({ hashRate: 12, hashRateMh: 0.000012, totalStems: 0 } as unknown as MiningStats);
  assert.equal(state(), before);
});

test("a mining_stats frame from the node fills every counter", () => {
  const frame: WsMiningStats = {
    is_mining: true, hash_rate_hps: 1e6, stems_mined: 2, leaves_mined: 1,
    stale_blocks: 3, mining_uptime_seconds: 30, thread_utilization_pct: 90,
  };
  state().setStats(snakeToCamel<MiningStats>(frame));
  assert.equal(state().isActive, true);
  for (const key of Object.keys(idle) as Array<keyof MiningStats>) {
    assert.ok(state().stats[key], key);
  }
});

test("stop preserves history and ignores stale running frames until live confirmation", async () => {
  mockIPC((command) => {
    assert.equal(command, "stop_mining");
    return null;
  });
  state().setStatus(status);
  state().setStats(running);
  const history = state().hashRateHistory;
  await state().toggleMining(null);
  state().setStats({ ...running, miningUptimeSeconds: 31 });
  state().setStatus(status);
  assert.equal(state().isActive, false);
  assert.equal(state().miningWalletName, null);
  assert.equal(state().stats.hashRateHps, 0);
  assert.equal(state().hashRateHistory, history);
  state().setStats({ ...running, isMining: false, miningUptimeSeconds: 32 });
  const stopped = state();
  state().setStats({ ...running, isMining: false, miningUptimeSeconds: 33 });
  assert.equal(state(), stopped);
  state().setStats(running);
  assert.equal(state().isActive, true);
});

test("an unconfirmed start cannot stick when every live frame reports idle", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  mockIPC(() => null);
  await state().toggleMining("miner");
  state().setStats(idle);
  assert.equal(state().isActive, true);
  t.mock.timers.tick(3000);
  state().setStats(idle);
  assert.equal(state().isActive, false);
  assert.equal(state().miningWalletName, null);
});

test("failed commands leave the previous session and wallet intact and allow retries", async () => {
  mockIPC(() => { throw new Error("command failed"); });
  await assert.rejects(state().toggleMining("miner"), /command failed/);
  assert.equal(state().isToggling, false);
  assert.equal(state().isActive, false);
  assert.equal(state().miningWalletName, null);
  state().setStatus(status);
  state().setStats(running);
  await assert.rejects(state().toggleMining(null), /command failed/);
  assert.equal(state().isToggling, false);
  assert.equal(state().isActive, true);
  assert.equal(state().miningWalletName, "miner");
  assert.equal(state().stats, running);
});
