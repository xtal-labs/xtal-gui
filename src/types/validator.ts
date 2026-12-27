/**
 * Validator types for the Validator tab
 *
 * NOTE: All monetary amounts are in shards (base units).
 * Format them with formatXtalExact()/formatXtalFull(), which stay exact above 2^53.
 */

/** Per-fruit production count from backend */
export interface FruitProductionCount {
  fruitType: string;
  fruitsProduced: number;
}

/** Validator information returned from list_validators */
export interface ValidatorInfo {
  address: string;
  effectiveStake: string; // In shards
  isActive: boolean;
  activeProductions: string[];
  totalFruitsProduced: number;
  productionStats: FruitProductionCount[];
}

/** Result of starting a validator */
export interface ValidatorStartResult {
  address: string;
  eligibleFruits: string[];
  startedCount: number;
}

/** Fruit specification for UI display */
export interface FruitSpec {
  fruitType: string;
  minStake: string; // In shards
  targetIntervalSecs: number;
  maxSizeBytes: number;
  maxFuel: number;
  emoji: string;
}

/** Fruit eligibility information */
export interface EligibleFruit {
  fruitType: string;
  isEligible: boolean;
  minStake: string; // In shards
  shortfall: string; // In shards
  emoji: string;
}

/** Production status for a single fruit type */
export interface FruitProduction {
  fruitType: string;
  isActive: boolean;
  isEligible: boolean;
  fruitsProduced: number;
  minStake: string; // In shards
  shortfall: string; // In shards
  emoji: string;
}

/** Complete validator status for UI state */
export interface ValidatorStatus {
  isLoaded: boolean;
  isRunning: boolean;
  address: string | null;
  walletName: string | null;
  totalStake: string; // In shards
  effectiveStake: string; // In shards
  totalFruitsProduced: number;
  productions: FruitProduction[];
}

/** Summary of a validator wallet (from list_validator_wallets) */
export interface ValidatorWalletSummary {
  name: string;
  address: string;
  walletType: string;
}

/** Result of creating a validator wallet */
export interface ValidatorWalletCreationResult {
  walletName: string;
  mnemonic: string[];
  address: string;
  masterSeed?: string;
}

/** Network-wide validator statistics */
export interface NetworkValidatorStats {
  currentEpoch: number;
  totalStaked: string; // In shards
  validatorCount: number;
}

/** Staking income: fruit rewards, which arrive already staked */
export interface ValidatorEarnings {
  validatorAddress: string;
  totalEarned: string; // In shards
  coinbaseCount: number; // Coinbases that paid a fruit reward
}

/** Stake a validator holds on one non-canonical ("sponsored") contract. */
export interface SponsoredStakeEntry {
  /** 0x-prefixed lowercase hex contract address */
  contract: string;
  mature: string;   // Unstakeable from this contract now (shards)
  pending: string;  // Locked or immature on this contract (shards)
  total: string;    // mature + pending (shards)
}

/** Validator balance breakdown */
export interface ValidatorBalanceInfo {
  validatorAddress: string;
  availableBalance: string;  // UTXO balance (unstaked, available to stake)
  withdrawableStake: string; // Default contract stake available to unstake
  pendingStake: string;      // Locked on the default contract, possibly active
  totalStake: string;        // Stake on every contract, mature + pending
  pendingUnstake: string;    // Pending unstake (locked)
  immatureBalance: string;   // Confirmed non-stake outputs not spendable yet
  /** Stake on contracts other than the canonical staking contract (never in withdrawableStake). */
  sponsoredStake: SponsoredStakeEntry[];
}

/** Expected fruit production at the measured stem cadence */
export interface ProductionEstimate {
  expectedIntervalSeconds: number | null; // Null when no fruit is expected
  expectedIntervalLabel: string;
  fruitsPerHourLabel: string;
  expectedStemsLabel: string;
  winProbabilityLabel: string;
}

/** Fruit production statistics with dynamic difficulty */
export interface FruitProductionStats {
  fruitType: string;
  minStake: string; // In shards
  targetIntervalSeconds: number;

  // Difficulty bits, as text like "0x2000a853"
  baseDifficultyBits: string;      // Current epoch
  referenceDifficultyBits: string; // For comparison

  networkStakeUnits: number;
  networkEstimate: ProductionEstimate;

  // Personalized stats (when validator address is provided).
  // There is no estimate below the minimum stake.
  validator: { estimate: ProductionEstimate | null } | null;
}

/** Chain-derived difficulty for one historical epoch */
export interface FruitDifficultyEpochPoint {
  epoch: number;
  difficultyBits: number;
}

/** Session-only per-epoch difficulty snapshot for a fruit type */
export interface FruitDifficultyHistoryPoint {
  epoch: number;
  timestamp: number;
  difficultyBits: number;
  referenceDifficultyBits: number;
  expectedIntervalSeconds: number | null;
  networkStakeUnits: number;
}

/** A fruit produced by the local validator during this session */
export interface ProducedFruit {
  hash: string;
  fruitType: string;
  transactionCount: number | null; // Null when the node cannot tell
  timestamp: number;       // Stem timestamp (inherited from the stem this fruit is affixed to)
  producedAt: number;      // Local timestamp when production notification was received
  anchorStemHash: string;  // Stem block this fruit is affixed to
}
