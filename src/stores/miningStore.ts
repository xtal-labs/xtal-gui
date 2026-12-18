import { create } from "zustand";
import { tauriCommand } from "@/hooks/useTauriCommand";
import type { MiningStatus, MiningStats, MiningHistoryPoint, MinedBlock } from "@/types";

// 24 hours worth of data at 500ms intervals
const MAX_HISTORY_POINTS = 172800;

// Maximum mined blocks to keep in memory
const MAX_MINED_BLOCKS = 100;

interface MiningState {
  // Status
  isActive: boolean;
  threads: number;
  maxThreads: number;

  isToggling: boolean;
  awaitingLiveUntil: number;

  // Snapshotted wallet name (locked at mining start)
  miningWalletName: string | null;

  // Stats
  stats: MiningStats;

  // History for charts
  hashRateHistory: MiningHistoryPoint[];

  // Mined blocks history
  minedBlocks: MinedBlock[];

  // Actions
  setStatus: (status: MiningStatus) => void;
  setStats: (stats: MiningStats) => void;
  toggleMining: (walletName: string | null) => Promise<void>;
  setThreads: (threads: number) => void;
  addMinedBlock: (block: MinedBlock) => void;
  setMinedBlocks: (blocks: MinedBlock[]) => void;
  reset: () => void;
}

const initialStats: MiningStats = {
  isRunning: false,
  hashRate: 0,
  hashRateMH: 0,
  stemsFound: 0,
  leavesFound: 0,
  staleBlocks: 0,
  uptime: 0,
};

const initialState = {
  isActive: false,
  threads: 1,
  maxThreads: navigator.hardwareConcurrency || 4,
  isToggling: false,
  awaitingLiveUntil: 0,
  miningWalletName: null as string | null,
  stats: initialStats,
  hashRateHistory: [],
  minedBlocks: [] as MinedBlock[],
};

// Allow a few 500ms broadcasts for queued pre-command frames to drain.
// The first matching live frame releases the guard early.
const LIVE_GRACE_MS = 2000;

function ignoreSnapshot(state: MiningState, running: boolean): boolean {
  return state.isToggling || typeof running !== "boolean" ||
    (running !== state.isActive && Date.now() < state.awaitingLiveUntil);
}

// Session counters reset on start. Keep the final counts and chart on stop.
function sessionStats(stats: MiningStats, running: boolean): MiningStats {
  if (running === stats.isRunning) return stats;
  return running
    ? { ...initialStats, isRunning: true }
    : { ...stats, isRunning: false, hashRate: 0, hashRateMH: 0 };
}

function miningStatsEqual(a: MiningStats, b: MiningStats): boolean {
  return (
    a.isRunning === b.isRunning &&
    a.hashRate === b.hashRate &&
    a.hashRateMH === b.hashRateMH &&
    a.stemsFound === b.stemsFound &&
    a.leavesFound === b.leavesFound &&
    a.staleBlocks === b.staleBlocks &&
    a.uptime === b.uptime &&
    a.lastBlockTime === b.lastBlockTime &&
    a.averageBlockTime === b.averageBlockTime
  );
}

export const useMiningStore = create<MiningState>((set, get) => ({
  ...initialState,

  toggleMining: async (walletName) => {
    const { isActive, isToggling, threads } = get();
    if (isToggling) return;

    // A stop may wait for the worker to join. Keep the last confirmed UI
    // (including its wallet) until the command succeeds, even across tab changes.
    set({ isToggling: true });
    try {
      if (isActive) await tauriCommand("stop_mining");
      else await tauriCommand("start_mining", { threads });
    } catch (error) {
      set({ isToggling: false });
      throw error;
    }

    set((state) => ({
      isToggling: false,
      isActive: !isActive,
      miningWalletName: isActive ? null : walletName,
      stats: sessionStats(state.stats, !isActive),
      awaitingLiveUntil: Date.now() + LIVE_GRACE_MS,
    }));
  },

  setStatus: (status) =>
    set((state) => {
      if (ignoreSnapshot(state, status.isActive)) return state;
      return {
        isActive: status.isActive,
        stats: sessionStats(state.stats, status.isActive),
        threads: status.threads,
        maxThreads: status.maxThreads,
        miningWalletName: status.isActive ? status.walletName : null,
      };
    }),

  setStats: (incoming) =>
    set((state) => {
      const isActive = incoming.isRunning;
      if (ignoreSnapshot(state, isActive)) return state;

      // The backend's uptime keeps ticking even when stopped. Don't wake
      // the idle panel or display a stale rate from the previous session.
      const stats = isActive ? incoming : {
        ...incoming, hashRate: 0, hashRateMH: 0, uptime: state.stats.uptime,
      };
      if (miningStatsEqual(state.stats, stats)) {
        return state.awaitingLiveUntil ? { awaitingLiveUntil: 0 } : state;
      }

      const update = { stats, isActive, awaitingLiveUntil: 0 };
      if (!isActive) return { ...update, miningWalletName: null };
      if (stats.hashRate <= 0) return update;

      const point = { timestamp: Date.now(), hashRate: stats.hashRate };
      return {
        ...update,
        hashRateHistory: [...state.hashRateHistory, point].slice(-MAX_HISTORY_POINTS),
      };
    }),

  setThreads: (threads) => set({ threads }),

  addMinedBlock: (block) =>
    set((state) => ({
      minedBlocks: [block, ...state.minedBlocks].slice(0, MAX_MINED_BLOCKS),
    })),

  setMinedBlocks: (blocks) =>
    set({
      minedBlocks: blocks.slice(0, MAX_MINED_BLOCKS),
    }),

  reset: () => set(initialState),
}));
