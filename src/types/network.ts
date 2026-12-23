/**
 * Network-related types
 */

export interface NetworkStatus {
  isConnected: boolean;
  peerCount: number;
  inboundCount: number;
  outboundCount: number;
  networkType: NetworkType;
  localAddress?: string;
  externalAddress?: string;
}

export type NetworkType = "Mainnet" | "Testnet" | "Regtest";

export interface Peer {
  id: string;
  address: string;
  port: number;
  direction: PeerDirection;
  state: PeerState;
  version?: string;
  userAgent?: string;
  services?: string[];
  latency?: number; // ms
  connectedAt?: number; // Unix seconds
  lastSeen?: number;
  bytesReceived?: number;
  bytesSent?: number;
  bestHeight?: number;
}

export type PeerDirection = "inbound" | "outbound";

export type PeerState =
  | "connected"  // Handshake not started
  | "handshaking"
  | "ready"  // Handshake complete, ready for protocol
  | "disconnected";

export interface PeerHistoryPoint {
  timestamp: number;
  totalPeers: number;
  inbound: number;
  outbound: number;
}

export interface BandwidthStats {
  bytesReceived: number;
  bytesSent: number;
  receivedPerSecond: number;
  sentPerSecond: number;
}
