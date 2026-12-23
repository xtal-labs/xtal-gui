/**
 * Node WebSocket message types.
 *
 * The node API streams JSON frames over ws://localhost:{apiPort}/ws. Each frame
 * is an envelope `{ type, data, timestamp }`. `NodeWsMessage` is the
 * discriminated union of every frame the GUI handles, so a `switch (msg.type)`
 * narrows `msg.data` to the matching payload without per-case casts.
 *
 * These types mirror what the node sends: every key is snake_case, and a block,
 * a fruit or a production row is the same object as in the REST answers. Some
 * fields the GUI has no use for are left out.
 */

import type { BlockType, PeerDirection, PeerState, SyncPhase } from "@/types";

/** Common envelope fields present on every frame. */
interface WsEnvelope<T extends string, D> {
  type: T;
  data: D;
  timestamp: number; // Unix seconds, when the frame was sent
}

/** `blockchain_info` payload. */
export interface WsBlockchainInfo {
  leaf_height: number;
  height: number;
  latest_leaf?: {
    hash: string;
  };
  stem_work_info?: {
    stem_count_since_last_leaf: number;
  };
  /** Chain-health verdict, refreshed with every block. */
  keeping_up?: boolean;
}

/** `stem_provider_info` payload. */
export interface WsStemProviderInfo {
  latest_stem_hash: string | null;
  current_epoch: number;
  stems_since_last_leaf: Array<{
    hash: string;
    nonce: number;
    timestamp: number;
  }>;
}

/** A block, as in the rows of `/api/blocks`. */
export interface WsBlock {
  hash: string;
  height: number;
  leaf_height: number;
  block_type: BlockType;
  timestamp: number;
  nonce: number;
  transaction_count: number | null;
  fruit_count: number | null;
}

/** `new_block` payload. */
export interface WsNewBlock {
  block: WsBlock;
  /** The fruits a stem carries. Empty for a leaf. */
  fruits: Array<{
    hash: string;
    fruit_type: string;
  }>;
  mined_by_local_node: boolean;
}

/** `mining_stats` payload: this node's own miner. */
export interface WsMiningStats {
  is_mining: boolean;
  hash_rate_hps: number; // Hashes per second
  stems_mined: number;
  leaves_mined: number;
  stale_blocks: number;
  mining_uptime_seconds: number; // Length of the mining session
  thread_utilization_pct: number;
}

/** `sync_progress` payload. Each phase sends its own fields only. */
export interface WsSyncProgress {
  phase: SyncPhase;
  progress_percent: number;
  // Headers phase
  headers_received?: number;
  total_headers?: number;
  // Fruit header and fruit phases
  stems_pending?: number;
  stems_complete?: number;
  // Leaves phase
  leaves_received?: number;
  total_leaves?: number;
  sync_epoch?: number;
  // State sync
  pivot_height?: number;
  chunks_downloaded?: number;
  // UTXO reconciliation
  stems_processed?: number;
  total_stems?: number;
  // Execution
  blocks_executed?: number;
  target_height?: number;
  // Error
  failure_reason?: string;
  // Read by the GUI, but not sent by the node
  started_at?: number;
  state_root?: string;
  total_chunks?: number;
  items_per_second?: number;
  estimated_seconds_remaining?: number;
  bytes_downloaded?: number;
  bytes_total?: number;
  sync_peer?: string;
  peer_count?: number;
}

/** A single peer entry inside a `peers_update` payload. */
export interface WsPeerStats {
  peer_id: string;
  addresses: string[];
  direction: PeerDirection;
  state: PeerState;
  connected_at: number; // Unix seconds, when the current connection opened
  last_seen: number;
  bytes_sent: number;
  bytes_received: number;
  latency_ms: number;
  leaf_height: number;
  protocol_version: number | null;
  user_agent: string | null;
}

/** `peers_update` payload. Only clients on the node's own machine get `peers`. */
export interface WsPeersUpdate {
  connected_peers: number;
  inbound_peers: number;
  outbound_peers: number;
  peers: WsPeerStats[];
}

/** A fruit, the same object in every REST answer. */
export interface WsFruit {
  hash: string;
  fruit_type: string;
  epoch: number | null; // Epoch of the anchor stem, null when the node does not know that stem
  anchor_stem_hash: string; // Stem the fruit was built on
  validator_address: string;
  validator_signature: string;
  transaction_count: number | null; // Null when the node keeps only the header
  size: number | null; // Bytes, null like transaction_count
  timestamp: number; // Same as the anchor stem's
  state: "waiting" | "carried" | "expired";
  carrier_stem_hash: string | null; // Stem that included the fruit
  carrier_stem_height: number | null;
  finalizing_leaf_height: number | null; // Leaf that makes the carrier final
}

/** `fruit_produced` payload. */
export interface WsFruitProduced {
  fruit: WsFruit;
}

/** Expected fruit production at the measured stem cadence. */
export interface WsProductionEstimate {
  expected_interval_seconds: number | null; // Null when no fruit is expected
  expected_interval_label: string;
  fruits_per_hour_label: string;
  expected_stems_label: string;
  win_probability_label: string;
}

/** One fruit type's difficulty and outlook, as in `/api/fruits/difficulties`. */
export interface WsFruitDifficulty {
  fruit_type: string;
  min_stake: string; // In shards
  target_interval_seconds: number;
  base_difficulty_bits: string; // Text like "0x2000a853"
  reference_difficulty_bits: string;
  network_stake_units: number;
  network_estimate: WsProductionEstimate;
  validator: null; // Set only when asked about one validator
}

/** `validator_network_stats` payload. */
export interface WsValidatorNetworkStats {
  current_epoch: number;
  total_effective_stake: string; // In shards
  validator_count: number;
  fruits: WsFruitDifficulty[];
}

/**
 * Discriminated union of every node WebSocket frame the GUI handles.
 * Switch on `type` to narrow `data`.
 */
export type NodeWsMessage =
  | WsEnvelope<"blockchain_info", WsBlockchainInfo>
  | WsEnvelope<"stem_provider_info", WsStemProviderInfo>
  | WsEnvelope<"new_block", WsNewBlock>
  | WsEnvelope<"mining_stats", WsMiningStats>
  | WsEnvelope<"sync_progress", WsSyncProgress>
  | WsEnvelope<"peers_update", WsPeersUpdate>
  | WsEnvelope<"fruit_produced", WsFruitProduced>
  | WsEnvelope<"validator_network_stats", WsValidatorNetworkStats>
  | WsEnvelope<"connection", undefined>;
