//! Blockchain query commands
//!
//! Commands for querying blockchain state, blocks, and sync status.

use xtal::shards::Shards;

use std::collections::{HashMap, HashSet};

use serde::Serialize;
use tauri::State;
use xtal::address::encode_pkh;
use xtal::blockchain::constants::{
    LEAVES_PER_EPOCH, MIN_STAKE_LOCK_LEAVES, TARGET_SPACING, UNSTAKE_LOCK_LEAVES,
};
use xtal::blockchain::epoch_manager::EpochManager;
use xtal::blockchain::subsidy::RewardSplit;
use xtal::blockchain::{Block, BlockType, Blockchain};
use xtal::config::XTAL_MIN_STAKE_OUTPUT;
use xtal::consensus::validation::COINBASE_MATURITY;
use xtal::crypto::hash_public_key;
use xtal::difficulty::DEFAULT_STEM_DIFFICULTY_RATIO;
use xtal::fruit::core::{FruitTx, FruitTxRef};
use xtal::fruit::FruitHeaderWithSig;
use xtal::interfaces::ChainDataProvider;
use xtal::node::health::ChainHealth;
use xtal::node::sync::SyncState;
use xtal::storage::block_io::calculate_block_size;
use xtal::transaction::receipt::TransactionReceipt;
use xtal::transaction::BlockReceipts;
use xtal::transaction::Transaction;

use crate::commands::tx_detail_utils::extract_transaction_details;
use crate::commands::wallet::{
    build_transaction_detail_response, find_transaction_in_block_or_fruits,
    resolve_transaction_context, MaturityStatus, TransactionDetail, TransactionDetailParts,
    TransactionReceiptDetail,
};
use crate::state::AppState;

/// Best leaf info for the explorer hero card
#[derive(Debug, Clone, Serialize)]
pub struct BestLeafInfo {
    pub hash: String,
    pub leaf_height: u64,
    pub stem_height: u64,
    pub stems_since_last_leaf: u64,
    pub timestamp: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state_root: Option<String>,
    pub difficulty: u32,
    pub miner: String,
    pub tx_count: usize,
    pub froot: String,
}

/// Blockchain information response
#[derive(Debug, Clone, Serialize)]
pub struct BlockchainInfo {
    pub leaf_height: u64,
    pub stem_height: u64,
    pub stems_since_last_leaf: u64,
    pub best_block_hash: String,
    /// Whether the chain is current — see [`chain_is_current`].
    pub is_synced: bool,
    /// The raw health verdict behind `is_synced`, for callers that also see
    /// the sync phase and combine the two themselves.
    pub keeping_up: bool,
    pub peer_count: usize,
}

/// Whether the chain can be presented as current.
///
/// The sync machine's `Synced` is only reached at the end of a peer-driven
/// run, so a caught-up node that restarts with no peer ahead of it rests at
/// `Idle` forever. In that resting state the chain-health verdict — level
/// with every ready peer and still receiving blocks — is what says the node
/// is current. The verdict is deliberately not consulted mid-run or after a
/// failure: an active run is "syncing" even if it is only one leaf short, and
/// a failed run must stay visible until the machine clears it.
pub fn chain_is_current(sync_state: &SyncState, keeping_up: bool) -> bool {
    match sync_state {
        SyncState::Synced => true,
        SyncState::Idle => keeping_up,
        _ => false,
    }
}

/// Block summary for display
#[derive(Debug, Clone, Serialize)]
pub struct BlockSummary {
    pub hash: String,
    pub height: u64,
    pub leaf_height: u64,
    pub block_type: String,
    pub timestamp: u64,
    pub tx_count: usize,
    pub fruit_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
}

/// Transaction summary for block detail view
#[derive(Debug, Clone, Serialize)]
pub struct BlockTransactionSummary {
    pub txid: String,
    pub tx_type: String,
    pub total_output: Shards,
}

/// Fruit summary for stem block detail view
#[derive(Debug, Clone, Serialize)]
pub struct FruitSummary {
    pub hash: String,
    pub fruit_type: String,
    pub validator: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tx_count: Option<usize>,
    pub timestamp: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct FruitTransactionSummary {
    pub txid: String,
    pub tx_type: String,
    pub vm_type: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub amount: Option<Shards>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fee: Option<Shards>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<String>,
    pub nonce: u64,
}

/// Block detail payload for explorer
#[derive(Debug, Clone, Serialize)]
pub struct BlockDetail {
    pub hash: String,
    pub height: u64,
    pub leaf_height: u64,
    pub block_type: String,
    pub timestamp: u64,
    pub tx_count: usize,
    pub fruit_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub previous_hash: Option<String>,
    pub version: u32,
    pub nonce: u32,
    pub difficulty: u32,
    pub froot: String,
    pub merkle_root: String,
    pub miner: String,
    pub transactions: Vec<BlockTransactionSummary>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub fruits: Vec<FruitSummary>,
}

fn build_leaf_index(blockchain: &Blockchain) -> HashMap<[u8; 32], u64> {
    let leaf_chain = blockchain.get_leaf_chain();
    let mut index = HashMap::with_capacity(leaf_chain.len());
    for (idx, hash) in leaf_chain.iter().enumerate() {
        index.insert(*hash, idx as u64);
    }
    index
}

fn resolve_leaf_height(
    blockchain: &Blockchain,
    block: &Block,
    leaf_index: &HashMap<[u8; 32], u64>,
) -> Option<u64> {
    if block.is_leaf() {
        return leaf_index.get(&block.hash()).copied();
    }

    let mut cursor = block.header.previous_block_hash;
    let mut guard = 0u64;

    while guard < 10_000 {
        if let Some(height) = leaf_index.get(&cursor) {
            return Some(*height);
        }

        match blockchain.get_block_by_hash(&cursor) {
            Ok(prev) => {
                if prev.is_leaf() {
                    return leaf_index.get(&prev.hash()).copied();
                }
                cursor = prev.header.previous_block_hash;
            }
            Err(_) => return None,
        }

        guard += 1;
    }

    None
}

fn block_type_label(block_type: BlockType) -> &'static str {
    match block_type {
        BlockType::Stem => "Stem",
        BlockType::Leaf => "Leaf",
    }
}

fn summarize_block(
    blockchain: &Blockchain,
    block: &Block,
    height: u64,
    leaf_index: &HashMap<[u8; 32], u64>,
) -> BlockSummary {
    let leaf_height = resolve_leaf_height(blockchain, block, leaf_index).unwrap_or(0);
    let size = calculate_block_size(block).ok();

    BlockSummary {
        hash: hex::encode(block.hash()),
        height,
        leaf_height,
        block_type: block_type_label(block.block_type).to_string(),
        timestamp: block.header.timestamp,
        tx_count: block.transactions.len(),
        fruit_count: block.fruit_hashes.len(),
        size,
    }
}

fn tx_type_label(tx: &Transaction) -> &'static str {
    match tx {
        Transaction::Standard(_) => "standard",
        Transaction::Coinbase(_) => "coinbase",
        Transaction::ContractCall(_) => "contract_call",
        Transaction::ContractDeploy(_) => "contract_deploy",
        Transaction::Stake(_) => "stake",
        Transaction::Unstake(_) => "unstake",
        Transaction::AccountTransfer(_) => "account_transfer",
        Transaction::VmWithdrawal(_) => "vm_withdrawal",
    }
}

fn tx_type_has_maturity(tx_type: &str) -> bool {
    matches!(tx_type, "coinbase" | "vm_withdrawal")
}

fn tx_total_output(tx: &Transaction) -> u64 {
    match tx {
        Transaction::Standard(inner) => inner
            .outputs
            .iter()
            .fold(0u64, |acc, out| acc.saturating_add(out.amount)),
        Transaction::Stake(inner) => inner
            .outputs
            .iter()
            .fold(0u64, |acc, out| acc.saturating_add(out.amount)),
        Transaction::Unstake(inner) => inner
            .outputs
            .iter()
            .fold(0u64, |acc, out| acc.saturating_add(out.amount)),
        Transaction::Coinbase(inner) => {
            let mut total = inner.output().amount;
            for output in inner.stem_outputs() {
                total = total.saturating_add(output.amount);
            }
            for output in inner.fruit_outputs() {
                total = total.saturating_add(output.amount);
            }
            total
        }
        Transaction::ContractCall(inner) => inner.value,
        Transaction::ContractDeploy(_) => 0,
        Transaction::AccountTransfer(inner) => inner.amount,
        Transaction::VmWithdrawal(inner) => inner.output.amount,
    }
}

fn summarize_tx(tx: &Transaction) -> BlockTransactionSummary {
    let txid = tx
        .id()
        .map(hex::encode)
        .unwrap_or_else(|_| "unknown".to_string());

    BlockTransactionSummary {
        txid,
        tx_type: tx_type_label(tx).to_string(),
        total_output: tx_total_output(tx).into(),
    }
}

fn summarize_fruit(hash: &[u8; 32], fruit: &xtal::fruit::Fruit) -> FruitSummary {
    FruitSummary {
        hash: hex::encode(hash),
        fruit_type: fruit.fruit_type().to_string(),
        validator: hex::encode(hash_public_key(&fruit.header.producer_key.0)),
        tx_count: Some(fruit.transactions.len()),
        timestamp: fruit.header.timestamp,
    }
}

fn summarize_fruit_header(hash: &[u8; 32], header: &FruitHeaderWithSig) -> FruitSummary {
    FruitSummary {
        hash: hex::encode(hash),
        fruit_type: header.fruit_type().to_string(),
        validator: hex::encode(hash_public_key(&header.header.producer_key.0)),
        tx_count: None,
        timestamp: header.header.timestamp,
    }
}

fn lookup_live_stem_receipt(
    blockchain: &Blockchain,
    tx_hash: &[u8; 32],
) -> Option<TransactionReceipt> {
    for ((stem_hash, _nonce), _) in blockchain.get_stems_since_last_leaf() {
        let Some(metadata) = blockchain.get_stem_metadata(&stem_hash) else {
            continue;
        };

        for receipts in metadata.block_receipts.receipts_by_fruit.values() {
            if let Some(receipt) = receipts.iter().find(|receipt| receipt.tx_hash == *tx_hash) {
                return Some(receipt.clone());
            }
        }
    }

    None
}

fn parse_hash(hash: &str) -> Result<[u8; 32], String> {
    let cleaned = hash.trim_start_matches("0x");
    let bytes = hex::decode(cleaned).map_err(|e| format!("Invalid hash hex: {}", e))?;
    let arr: [u8; 32] = bytes
        .try_into()
        .map_err(|_| "Invalid hash length".to_string())?;
    Ok(arr)
}

/// Consensus parameters the walkthrough quotes in its explanations, read from
/// the node so the copy can never drift from what the chain enforces.
#[derive(Debug, Clone, Serialize)]
pub struct ConsensusParams {
    /// Target seconds between leaves.
    pub leaf_interval_secs: u64,
    /// Stems mined per leaf at target difficulty.
    pub stems_per_leaf: u16,
    pub leaves_per_epoch: u64,
    /// Leaves before a coinbase or VM-withdrawal output is spendable.
    pub coinbase_maturity_leaves: u64,
    /// Leaves a new stake stays locked before it counts and can be unstaked.
    pub min_stake_lock_leaves: u64,
    /// Leaves an unstaked output stays locked before it is spendable.
    pub unstake_lock_leaves: u64,
    /// Smallest stake output a user may create.
    pub min_stake_output: Shards,
    /// Share of the leaf subsidy paid to the leaf miner (0-100).
    pub leaf_miner_pct: u8,
    /// Share of the leaf subsidy pooled for credited stems (0-100).
    pub stem_pool_pct: u8,
    /// Share of the stem pool carved out for fruit producers (0-100).
    pub fruit_from_stem_pct: u8,
    /// Share of pooled VM fees paid to credited stems; the rest goes to fruit producers (0-100).
    pub miner_fee_pct: u8,
}

fn consensus_params() -> ConsensusParams {
    let split = RewardSplit::default();
    ConsensusParams {
        leaf_interval_secs: TARGET_SPACING,
        stems_per_leaf: DEFAULT_STEM_DIFFICULTY_RATIO,
        leaves_per_epoch: LEAVES_PER_EPOCH,
        coinbase_maturity_leaves: COINBASE_MATURITY,
        min_stake_lock_leaves: MIN_STAKE_LOCK_LEAVES,
        unstake_lock_leaves: UNSTAKE_LOCK_LEAVES,
        min_stake_output: XTAL_MIN_STAKE_OUTPUT.into(),
        leaf_miner_pct: split.leaf_miner_pct,
        stem_pool_pct: split.stem_pool_pct,
        fruit_from_stem_pct: split.fruit_from_stem_pct,
        miner_fee_pct: split.miner_fee_pct,
    }
}

/// Get the consensus parameters quoted by the walkthrough.
#[tauri::command]
pub async fn get_consensus_params() -> Result<ConsensusParams, String> {
    Ok(consensus_params())
}

/// Get current blockchain information
#[tauri::command]
pub async fn get_blockchain_info(state: State<'_, AppState>) -> Result<BlockchainInfo, String> {
    let blockchain = state.services.blockchain();

    let (tip_hash, leaf_height) = blockchain.get_chain_tip_hash_and_height();

    let best_hash = tip_hash
        .map(hex::encode)
        .unwrap_or_else(|| "unknown".to_string());

    // Get stem height (total block height including stems)
    let stem_height = blockchain.get_current_height();

    // Get count of stems since last leaf
    let stems_since_last_leaf = blockchain.get_stems_since_last_leaf().len() as u64;

    let keeping_up = state.services.chain_health().keeping_up;
    let is_synced = chain_is_current(&state.sync_state(), keeping_up);

    let peer_count = state.services.peer_manager.peer_count();

    Ok(BlockchainInfo {
        leaf_height,
        stem_height,
        stems_since_last_leaf,
        best_block_hash: best_hash,
        is_synced,
        keeping_up,
        peer_count,
    })
}

/// Chain-health verdict: whether this node is keeping up with the chain, and
/// the observations behind that answer.
///
/// Independent of the sync state machine, which rests at `Idle` after a
/// restart that found nothing to fetch. The frontend polls this so the sync
/// badge can flip to synced on a quiet restart, and back off it if the chain
/// stops reaching us between blocks.
#[tauri::command]
pub async fn get_chain_health(state: State<'_, AppState>) -> Result<ChainHealth, String> {
    Ok(state.services.chain_health())
}

/// Get best leaf info for the explorer hero card
#[tauri::command]
pub async fn get_best_leaf_info(
    state: State<'_, AppState>,
) -> Result<Option<BestLeafInfo>, String> {
    let blockchain = state.services.blockchain();

    let last_leaf = match blockchain.get_last_leaf() {
        Ok(Some(leaf)) => leaf,
        Ok(None) => return Ok(None),
        Err(e) => return Err(format!("Failed to get last leaf: {}", e)),
    };

    let leaf_height = blockchain.get_current_leaf_height();
    let stem_height = blockchain.get_current_height();
    let stems_since_last_leaf = blockchain.get_stems_since_last_leaf().len() as u64;

    let state_root = Some(hex::encode(blockchain.get_current_state_root()));

    Ok(Some(BestLeafInfo {
        hash: hex::encode(last_leaf.hash()),
        leaf_height,
        stem_height,
        stems_since_last_leaf,
        timestamp: last_leaf.header.timestamp,
        state_root,
        difficulty: last_leaf.header.difficulty.bits(),
        miner: encode_pkh(&last_leaf.header.miner_pkh),
        tx_count: last_leaf.transactions.len(),
        froot: hex::encode(last_leaf.header.froot),
    }))
}

/// Get current sync state
#[tauri::command]
pub async fn get_sync_state(state: State<'_, AppState>) -> Result<SyncState, String> {
    Ok(state.sync_state())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Amounts cross IPC as decimal strings; a JSON number would round in JS.
    #[test]
    fn consensus_params_serialize_stake_floor_as_shard_string() {
        let json = serde_json::to_value(consensus_params()).unwrap();
        assert_eq!(
            json["min_stake_output"],
            serde_json::Value::String(XTAL_MIN_STAKE_OUTPUT.to_string())
        );
    }

    /// The walkthrough describes the subsidy as "leaf share + stem pool"; the
    /// two must cover it exactly or the copy misstates the split.
    #[test]
    fn consensus_params_subsidy_shares_cover_the_whole_subsidy() {
        let params = consensus_params();
        assert_eq!(
            u16::from(params.leaf_miner_pct) + u16::from(params.stem_pool_pct),
            100
        );
        assert!(params.stems_per_leaf > 0);
    }

    /// The case this exists for: a caught-up node restarting with nothing to
    /// fetch never leaves Idle, and must read synced from the health verdict.
    #[test]
    fn idle_and_keeping_up_is_current() {
        assert!(chain_is_current(&SyncState::Idle, true));
    }

    #[test]
    fn idle_and_not_keeping_up_is_not_current() {
        assert!(!chain_is_current(&SyncState::Idle, false));
    }

    /// A finished run is synced on its own account; the verdict only matters
    /// where the machine has nothing to say.
    #[test]
    fn synced_is_current_regardless_of_verdict() {
        assert!(chain_is_current(&SyncState::Synced, false));
    }

    /// One leaf short during an active run is within the health tolerance,
    /// but the run is still in progress and must be shown as such.
    #[test]
    fn active_run_is_not_current_even_when_keeping_up() {
        let running = SyncState::SyncingHeaders {
            headers_received: 10,
            target_headers: 11,
        };
        assert!(!chain_is_current(&running, true));
    }

    #[test]
    fn failed_run_is_not_current_even_when_keeping_up() {
        let failed = SyncState::Failed {
            reason: "peer lost".to_string(),
        };
        assert!(!chain_is_current(&failed, true));
    }
}

/// Get recent blocks (newest first)
#[tauri::command]
pub async fn get_recent_blocks(
    state: State<'_, AppState>,
    limit: usize,
    offset: usize,
) -> Result<Vec<BlockSummary>, String> {
    if limit == 0 {
        return Ok(vec![]);
    }

    let blockchain = state.services.blockchain();
    let leaf_index = build_leaf_index(blockchain);
    let tip_height = blockchain.get_current_height();
    let mut results = Vec::with_capacity(limit);

    let mut current = tip_height.saturating_sub(offset as u64);

    loop {
        match blockchain.get_block_by_height(current) {
            Ok(Some(block)) => {
                results.push(summarize_block(blockchain, &block, current, &leaf_index));
                if results.len() >= limit {
                    break;
                }
            }
            Ok(None) => {}
            Err(e) => {
                return Err(format!("Failed to load block at height {}: {}", current, e));
            }
        }

        if current == 0 {
            break;
        }
        current = current.saturating_sub(1);
    }

    Ok(results)
}

/// Get block by total height (stem + leaf)
#[tauri::command]
pub async fn get_block_by_height(
    state: State<'_, AppState>,
    height: u64,
) -> Result<Option<BlockSummary>, String> {
    let blockchain = state.services.blockchain();
    let leaf_index = build_leaf_index(blockchain);

    match blockchain.get_block_by_height(height) {
        Ok(Some(block)) => Ok(Some(summarize_block(
            blockchain,
            &block,
            height,
            &leaf_index,
        ))),
        Ok(None) => Ok(None),
        Err(e) => Err(format!("Failed to get block: {}", e)),
    }
}

/// Get block by hash (summary)
#[tauri::command]
pub async fn get_block(
    state: State<'_, AppState>,
    hash: String,
) -> Result<Option<BlockSummary>, String> {
    let blockchain = state.services.blockchain();
    let leaf_index = build_leaf_index(blockchain);
    let cleaned = hash.trim_start_matches("0x").to_string();
    let hash_bytes = parse_hash(&cleaned)?;

    match blockchain.get_block(&cleaned) {
        Ok(Some(block)) => {
            let height = blockchain
                .get_block_height_by_hash(&hash_bytes)
                .map_err(|e| format!("Failed to get block height: {}", e))?;
            Ok(Some(summarize_block(
                blockchain,
                &block,
                height,
                &leaf_index,
            )))
        }
        Ok(None) => Ok(None),
        Err(e) => Err(format!("Failed to get block: {}", e)),
    }
}

/// Get block detail by hash
#[tauri::command]
pub async fn get_block_detail(
    state: State<'_, AppState>,
    hash: String,
) -> Result<Option<BlockDetail>, String> {
    let blockchain = state.services.blockchain();
    let leaf_index = build_leaf_index(blockchain);
    let cleaned = hash.trim_start_matches("0x").to_string();
    let hash_bytes = parse_hash(&cleaned)?;

    let block = match blockchain.get_block(&cleaned) {
        Ok(Some(block)) => block,
        Ok(None) => return Ok(None),
        Err(e) => return Err(format!("Failed to get block: {}", e)),
    };

    let height = blockchain
        .get_block_height_by_hash(&hash_bytes)
        .map_err(|e| format!("Failed to get block height: {}", e))?;

    let leaf_height = resolve_leaf_height(blockchain, &block, &leaf_index).unwrap_or(0);
    let size = calculate_block_size(&block).ok();
    let previous_hash = Some(hex::encode(block.header.previous_block_hash));

    let transactions = block
        .transactions
        .iter()
        .map(summarize_tx)
        .collect::<Vec<_>>();

    let fruits = if block.block_type == BlockType::Stem {
        block
            .fruit_hashes
            .iter()
            .filter_map(|h| {
                if let Some(fruit) = blockchain.get_fruit_by_hash(h, None) {
                    return Some(summarize_fruit(h, &fruit));
                }
                if let Ok(Some(hdr)) = blockchain.get_fruit_header_at(leaf_height, h) {
                    return Some(summarize_fruit_header(h, &hdr));
                }
                None
            })
            .collect()
    } else {
        Vec::new()
    };

    Ok(Some(BlockDetail {
        hash: hex::encode(block.hash()),
        height,
        leaf_height,
        block_type: block_type_label(block.block_type).to_string(),
        timestamp: block.header.timestamp,
        tx_count: block.transactions.len(),
        fruit_count: block.fruit_hashes.len(),
        size,
        previous_hash,
        version: block.header.version,
        nonce: block.header.nonce,
        difficulty: block.header.difficulty.bits(),
        froot: hex::encode(block.header.froot),
        merkle_root: hex::encode(block.header.merkle_root),
        miner: encode_pkh(&block.header.miner_pkh),
        transactions,
        fruits,
    }))
}

/// Get detailed transaction information for the explorer (no wallet required)
#[tauri::command]
pub async fn get_transaction_detail_explorer(
    state: State<'_, AppState>,
    txid: String,
    block_hash: Option<String>,
) -> Result<Option<TransactionDetail>, String> {
    let blockchain = state.services.blockchain();
    let leaf_index = build_leaf_index(blockchain);
    let txid_bytes = parse_hash(&txid)?;
    let txid_hex = hex::encode(txid_bytes);
    let current_leaf_height = blockchain.get_current_leaf_height();

    // Resolve the raw tx + block context.
    //
    // Fruits carry only VM transactions, which live in a stem's fruits (never the
    // leaf/UTXO tx-index). When an explicit block is given (block explorer) we search
    // it directly. Otherwise — e.g. a VM tx opened from the fruit detail panel, which
    // only knows the txid — resolve it the same way the wallet does: by scanning active
    // stems' fruits and the mempool via `resolve_transaction_context`.
    let (tx, block_hash_hex, leaf_height_opt, timestamp, confirmations, is_pending) =
        if let Some(hash) = block_hash {
            let cleaned = hash.trim_start_matches("0x").to_string();
            let block = match blockchain.get_block(&cleaned) {
                Ok(Some(block)) => block,
                Ok(None) => return Ok(None),
                Err(e) => return Err(format!("Failed to get block: {}", e)),
            };
            let leaf_height = resolve_leaf_height(blockchain, &block, &leaf_index);
            let Some(tx) = find_transaction_in_block_or_fruits(blockchain, &block, &txid_bytes)
            else {
                return Ok(None);
            };
            let confirmations = leaf_height
                .map(|height| current_leaf_height.saturating_sub(height) as u32 + 1)
                .unwrap_or(0);
            (
                tx,
                Some(cleaned),
                leaf_height,
                block.header.timestamp,
                confirmations,
                false,
            )
        } else {
            let mempool_tx = state
                .services
                .mempool()
                .get_transaction_by_hash(&txid_bytes)
                .map(|tx| tx.as_ref().clone());
            let resolved = match resolve_transaction_context(
                blockchain,
                &txid_bytes,
                current_leaf_height,
                None,
                None,
                mempool_tx,
                0,
            ) {
                Ok(resolved) => resolved,
                Err(_) => return Ok(None),
            };
            (
                resolved.tx,
                resolved.block_hash,
                resolved.block_height,
                resolved.timestamp,
                resolved.confirmations,
                resolved.is_pending,
            )
        };

    let stored_receipt = blockchain
        .get_receipt(&txid_bytes)
        .map_err(|e| format!("Failed to lookup receipt: {}", e))?;
    let raw_receipt = stored_receipt
        .as_ref()
        .map(|stored| stored.receipt.clone())
        .or_else(|| lookup_live_stem_receipt(blockchain, &txid_bytes));
    let receipt = stored_receipt
        .map(TransactionReceiptDetail::from)
        .or_else(|| raw_receipt.clone().map(TransactionReceiptDetail::from));
    let execution_status = receipt.as_ref().map(|detail| detail.status.clone());

    let details =
        extract_transaction_details(&tx, blockchain, is_pending, 0, None, raw_receipt.as_ref())?;

    let maturity_status = match leaf_height_opt {
        Some(creation_height) if tx_type_has_maturity(&details.tx_type) => {
            let age = current_leaf_height.saturating_sub(creation_height);
            let blocks_remaining = COINBASE_MATURITY.saturating_sub(age);
            Some(MaturityStatus {
                is_immature: blocks_remaining > 0,
                blocks_until_mature: blocks_remaining,
                kind: Some(details.tx_type.clone()),
                phase: Some("locked".to_string()),
            })
        }
        _ => None,
    };

    Ok(Some(build_transaction_detail_response(
        TransactionDetailParts {
            txid: txid_hex,
            tx: &tx,
            details,
            confirmations,
            timestamp,
            block_hash: block_hash_hex,
            block_height: leaf_height_opt,
            wallet_addresses: &HashSet::new(),
            execution_status,
            raw_receipt: raw_receipt.as_ref(),
            receipt,
            maturity_status,
        },
    )))
}

/// Fruit detail payload for the fruit detail panel
#[derive(Debug, Clone, Serialize)]
pub struct FruitDetail {
    pub hash: String,
    pub fruit_type: String,
    pub validator: String,
    pub timestamp: u64,
    pub nonce: u32,
    pub stem: String,
    pub merkle_root: String,
    pub difficulty_target: u32,
    pub gas_price: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tx_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub transactions: Option<Vec<FruitTransactionSummary>>,
    pub neighbors: Vec<String>,
}

fn summarize_fruit_transaction(tx: &FruitTx) -> FruitTransactionSummary {
    match tx.view() {
        FruitTxRef::AccountTransfer(at_tx) => FruitTransactionSummary {
            txid: hex::encode(tx.hash()),
            tx_type: "account_transfer".to_string(),
            vm_type: "Account Transfer".to_string(),
            amount: Some(at_tx.amount.into()),
            fee: Some(tx.gas_limit().saturating_mul(tx.gas_price()).into()),
            from: Some(hex::encode(hash_public_key(&at_tx.sender))),
            to: Some(hex::encode(at_tx.recipient)),
            nonce: at_tx.nonce,
        },
        FruitTxRef::ContractCall(cc_tx) => FruitTransactionSummary {
            txid: hex::encode(tx.hash()),
            tx_type: "contract_call".to_string(),
            vm_type: "Contract Call".to_string(),
            amount: Some(cc_tx.value.into()),
            fee: Some(tx.gas_limit().saturating_mul(tx.gas_price()).into()),
            from: Some(hex::encode(hash_public_key(&cc_tx.caller))),
            to: Some(hex::encode(cc_tx.contract_address)),
            nonce: cc_tx.nonce,
        },
        FruitTxRef::ContractDeploy(cd_tx) => FruitTransactionSummary {
            txid: hex::encode(tx.hash()),
            tx_type: "contract_deploy".to_string(),
            vm_type: "Contract Deploy".to_string(),
            amount: None,
            fee: Some(tx.gas_limit().saturating_mul(tx.gas_price()).into()),
            from: Some(hex::encode(hash_public_key(&cd_tx.sender))),
            to: cd_tx
                .calculate_contract_address()
                .map(|address| format!("0x{}", hex::encode(address))),
            nonce: cd_tx.nonce,
        },
    }
}

fn build_fruit_detail_from_header(
    hash: &[u8; 32],
    header: &FruitHeaderWithSig,
    tx_count: Option<usize>,
    transactions: Option<Vec<FruitTransactionSummary>>,
) -> FruitDetail {
    FruitDetail {
        hash: hex::encode(hash),
        fruit_type: header.fruit_type().to_string(),
        validator: hex::encode(hash_public_key(&header.header.producer_key.0)),
        timestamp: header.header.timestamp,
        nonce: header.header.nonce,
        stem: hex::encode(header.header.stem),
        merkle_root: hex::encode(header.header.merkle_root),
        difficulty_target: header.header.difficulty_target.bits(),
        gas_price: header.header.gas_price,
        tx_count,
        transactions,
        neighbors: header.neighbors.iter().map(hex::encode).collect(),
    }
}

/// Get detailed fruit information for the fruit detail panel
#[tauri::command]
pub async fn get_fruit_detail(
    state: State<'_, AppState>,
    hash: String,
    block_hash: String,
) -> Result<Option<FruitDetail>, String> {
    let blockchain = state.services.blockchain();
    let leaf_index = build_leaf_index(blockchain);
    let hash_bytes = parse_hash(&hash)?;

    let cleaned_block = block_hash.trim_start_matches("0x").to_string();
    let block = match blockchain.get_block(&cleaned_block) {
        Ok(Some(block)) => block,
        Ok(None) => return Ok(None),
        Err(e) => return Err(format!("Failed to get block: {}", e)),
    };
    let leaf_height = resolve_leaf_height(blockchain, &block, &leaf_index).unwrap_or(0);

    // Try full fruit first (has tx_count), using archival-capable lookup.
    if let Some(fruit) = blockchain.get_fruit_by_hash(&hash_bytes, None) {
        if let Ok(hdr) = FruitHeaderWithSig::from_fruit(&fruit) {
            return Ok(Some(build_fruit_detail_from_header(
                &hash_bytes,
                &hdr,
                Some(fruit.transactions.len()),
                Some(
                    fruit
                        .transactions
                        .iter()
                        .map(summarize_fruit_transaction)
                        .collect(),
                ),
            )));
        }
    }

    // Fall back to persisted header
    if let Ok(Some(hdr)) = blockchain.get_fruit_header_at(leaf_height, &hash_bytes) {
        return Ok(Some(build_fruit_detail_from_header(
            &hash_bytes,
            &hdr,
            None,
            None,
        )));
    }

    Ok(None)
}

// ─── Chain-strip visualizer (backbone + fruit body availability) ─────────────

/// One fruit as seen by the chain-strip visualizer.
///
/// The view exists to distinguish a fruit whose body (tx payload) is retrievable
/// from one that is only *referenced* — its carrier stem's receipt says it
/// carried transactions, but the body itself failed to archive. That gap is the
/// bug this surfaces, so both the "should have" count (`receipt_tx_count`) and the
/// actually-present count (`body_tx_count`) are reported.
#[derive(Debug, Clone, Serialize)]
pub struct StripFruit {
    pub hash: String,
    pub fruit_type: String,
    /// Whether the full fruit body is retrievable locally.
    pub body_present: bool,
    /// Whether at least the fruit header is retrievable locally. Header-only
    /// fruits are valid empty attestations, not orphans.
    pub header_present: bool,
    /// Transactions actually present in the body (None when the body is missing).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body_tx_count: Option<usize>,
    /// Transactions the carrier stem's receipt recorded for this fruit — what the
    /// body *should* contain. None for empty attestation fruits (no receipt).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub receipt_tx_count: Option<usize>,
}

/// One stem on the backbone, with every fruit it references.
#[derive(Debug, Clone, Serialize)]
pub struct StripStem {
    pub hash: String,
    pub height: u64,
    pub timestamp: u64,
    pub fruits: Vec<StripFruit>,
}

/// The gold leaf that caps a (stems → leaf) interval.
#[derive(Debug, Clone, Serialize)]
pub struct StripLeaf {
    pub hash: String,
    pub leaf_height: u64,
    pub timestamp: u64,
    pub tx_count: usize,
    pub froot: String,
}

/// One (stems → leaf) interval within an epoch. `leaf` is None for the open
/// interval at the chain tip: stems mined since the last leaf, not yet finalized.
#[derive(Debug, Clone, Serialize)]
pub struct StripInterval {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub leaf: Option<StripLeaf>,
    pub stems: Vec<StripStem>,
}

/// One epoch page for the visualizer: its (stems → leaf) intervals in order.
#[derive(Debug, Clone, Serialize)]
pub struct EpochStrip {
    pub epoch: u32,
    pub is_current: bool,
    pub intervals: Vec<StripInterval>,
}

/// Classify a single referenced fruit by body availability. `receipts` is the
/// carrier stem's receipt set, used to recover the fruit type when the body is
/// gone and to report the "should have had a payload" count.
fn summarize_strip_fruit(
    blockchain: &Blockchain,
    stem_hash: &[u8; 32],
    fruit_hash: &[u8; 32],
    probe_leaf_height: u64,
    receipts: Option<&BlockReceipts>,
) -> StripFruit {
    // Receipt cross-reference: authoritative fruit_hash → type → executed-tx count.
    let mut receipt_type: Option<String> = None;
    let mut receipt_tx_count: Option<usize> = None;
    if let Some(r) = receipts {
        for (fruit_type, subtree) in &r.fruit_subtrees {
            if subtree.fruit_hash == *fruit_hash {
                receipt_type = Some(fruit_type.to_string());
                receipt_tx_count = Some(r.receipts_by_fruit.get(fruit_type).map_or(0, |v| v.len()));
                break;
            }
        }
    }

    // Body availability: the whole point — is the tx payload actually retrievable?
    // Search ALL on-disk epochs (None), not just the carrier epoch: a fruit body can
    // be keyed under a different epoch, and an epoch-scoped miss would be a FALSE
    // "missing" alarm. This mirrors `cf_medic::audit_fruit_bodies`.
    let body = blockchain.get_fruit_by_hash(fruit_hash, None);
    let body_present = body.is_some();
    let body_tx_count = body.as_ref().map(|f| f.transactions.len());
    let header = body
        .is_none()
        .then(|| {
            blockchain
                .get_fruit_header_with_stem_context(stem_hash, fruit_hash)
                .or_else(|| {
                    blockchain
                        .get_fruit_header_at(probe_leaf_height, fruit_hash)
                        .ok()
                        .flatten()
                })
        })
        .flatten();
    let header_present = body_present || header.is_some();

    // Fruit type for coloring: body → persisted header → receipt subtree → unknown.
    let fruit_type = body
        .as_ref()
        .map(|f| f.fruit_type().to_string())
        .or_else(|| header.as_ref().map(|hdr| hdr.fruit_type().to_string()))
        .or(receipt_type)
        .unwrap_or_else(|| "Unknown".to_string());

    StripFruit {
        hash: hex::encode(fruit_hash),
        fruit_type,
        body_present,
        header_present,
        body_tx_count,
        receipt_tx_count,
    }
}

/// Summarize a run of stems (by hash) into backbone nodes with their fruits.
fn summarize_strip_stems(
    blockchain: &Blockchain,
    stem_hashes: &[[u8; 32]],
    probe_leaf_height: u64,
) -> Result<Vec<StripStem>, String> {
    let mut stems = Vec::with_capacity(stem_hashes.len());
    for stem_hash in stem_hashes {
        let stem_block = blockchain.get_block_by_hash(stem_hash).map_err(|e| {
            format!(
                "get_block_by_hash({}) failed: {}",
                hex::encode(stem_hash),
                e
            )
        })?;
        let height = blockchain.get_block_height_by_hash(stem_hash).unwrap_or(0);
        let snapshot = blockchain.get_stem_metadata(stem_hash);
        let receipts = snapshot.as_ref().map(|s| &s.block_receipts);

        let fruits = stem_block
            .fruit_hashes
            .iter()
            .map(|fruit_hash| {
                summarize_strip_fruit(
                    blockchain,
                    stem_hash,
                    fruit_hash,
                    probe_leaf_height,
                    receipts,
                )
            })
            .collect();

        stems.push(StripStem {
            hash: hex::encode(stem_hash),
            height,
            timestamp: stem_block.header.timestamp,
            fruits,
        });
    }
    Ok(stems)
}

/// Build the per-epoch "chain strip" for the backbone / fruit-body visualizer.
///
/// For each epoch in `[from_epoch, to_epoch]`, returns its (stems → leaf)
/// intervals with every referenced fruit classified by body availability — so the
/// UI can flag fruits whose payload failed to archive (header/receipt present,
/// body gone). Read-only.
#[tauri::command]
pub async fn get_epoch_strip(
    state: State<'_, AppState>,
    from_epoch: u32,
    to_epoch: u32,
) -> Result<Vec<EpochStrip>, String> {
    // Cap a single request so a stray range can't sweep the whole chain.
    const MAX_EPOCHS_PER_REQUEST: u32 = 16;

    if from_epoch > to_epoch {
        return Err(format!(
            "from_epoch ({}) must be <= to_epoch ({})",
            from_epoch, to_epoch
        ));
    }
    if to_epoch - from_epoch + 1 > MAX_EPOCHS_PER_REQUEST {
        return Err(format!(
            "requested {} epochs; max {} per request",
            to_epoch - from_epoch + 1,
            MAX_EPOCHS_PER_REQUEST
        ));
    }

    let blockchain = state.services.blockchain();
    let current_epoch = blockchain.get_current_epoch();

    let mut strips = Vec::with_capacity((to_epoch - from_epoch + 1) as usize);

    for epoch in from_epoch..=to_epoch {
        // Any height inside the epoch resolves the per-epoch fruit store, so a
        // single probe height works for every stem in the epoch.
        let probe_leaf_height = EpochManager::epoch_start_height(epoch);
        let end_h = EpochManager::epoch_end_height(epoch);
        let mut intervals: Vec<StripInterval> = Vec::new();

        for h in probe_leaf_height..=end_h {
            let leaf_block = match blockchain.get_leaf_by_height(h) {
                Ok(Some(b)) => b,
                Ok(None) => break, // no further persisted leaves in this epoch
                Err(e) => return Err(format!("get_leaf_by_height({}) failed: {}", h, e)),
            };
            let stem_hashes = blockchain
                .find_intervening_stem_hashes(leaf_block.hash())
                .map_err(|e| format!("find_intervening_stem_hashes failed: {}", e))?;
            let stems = summarize_strip_stems(blockchain, &stem_hashes, probe_leaf_height)?;
            intervals.push(StripInterval {
                leaf: Some(StripLeaf {
                    hash: hex::encode(leaf_block.hash()),
                    leaf_height: h,
                    timestamp: leaf_block.header.timestamp,
                    tx_count: leaf_block.transactions.len(),
                    froot: hex::encode(leaf_block.header.froot),
                }),
                stems,
            });
        }

        // Open tail: stems mined since the last leaf (only the current epoch has one).
        if epoch == current_epoch {
            let open_stem_hashes: Vec<[u8; 32]> = blockchain
                .get_stems_since_last_leaf()
                .into_iter()
                .map(|((stem_hash, _nonce), _height)| stem_hash)
                .collect();
            if !open_stem_hashes.is_empty() {
                let stems =
                    summarize_strip_stems(blockchain, &open_stem_hashes, probe_leaf_height)?;
                intervals.push(StripInterval { leaf: None, stems });
            }
        }

        strips.push(EpochStrip {
            epoch,
            is_current: epoch == current_epoch,
            intervals,
        });
    }

    Ok(strips)
}

/// Current epoch at the chain tip — the right-edge anchor for the visualizer.
#[tauri::command]
pub async fn get_current_epoch(state: State<'_, AppState>) -> Result<u32, String> {
    Ok(state.services.blockchain().get_current_epoch())
}
