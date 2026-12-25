//! Shared transaction detail helpers for wallet + explorer commands.

use std::collections::hash_map::Entry;

use xtal::address_format::{format_script_address, format_utxo_address, parse_utxo_address_input};
use xtal::blockchain::Blockchain;
use xtal::config::CONTRACT_ADDRESS;
use xtal::crypto::hash_public_key;
use xtal::interfaces::ChainDataProvider;
use xtal::node::services::Services;
use xtal::script::{
    extract_p2sh_redeem_script, extract_pubkey_from_script_sig, p2sh_script_hash,
    p2sh_script_pubkey, parse_multisig_script, parse_stake_or_unstake_script, Script,
};
use xtal::storage::types::SpentCoins;
use xtal::transaction::receipt::TransactionReceipt;
use xtal::transaction::{ContractCallTransaction, CurrencyType, Transaction, TxIn, TxOut};
use xtal::wallet::database::models::InputDetail;

use crate::commands::wallet::{decode_cage_deposit_outpoint, TransactionInput, TransactionOutput};

/// A transaction's type, value flow and fee, as read from its body.
pub struct TransactionDetails {
    pub tx_type: String,
    pub inputs: Vec<TransactionInput>,
    pub outputs: Vec<TransactionOutput>,
    /// `None` when one of the inputs has no known value.
    pub total_input: Option<u64>,
    pub total_output: u64,
    pub fee: Option<u64>,
}

/// The coins a transaction spends, and the one a CAGE deposit brings in, as far as
/// they are known. `leaf` is the leaf that holds the transaction.
///
/// The undo record of that leaf has them all. What it cannot answer is looked for in
/// the transactions that created the coins, and then in `stored`, the wallet's own
/// note of the inputs.
pub fn known_coins(
    services: &Services,
    tx: &Transaction,
    leaf: Option<&[u8; 32]>,
    stored: Option<&str>,
) -> SpentCoins {
    let stored = stored
        .and_then(InputDetail::deserialize_list)
        .unwrap_or_default();
    let mut coins = services
        .storage()
        .coins_spent_by(tx, leaf)
        .unwrap_or_default();
    let deposit = match tx {
        Transaction::ContractCall(call) => decode_cage_deposit_outpoint(call),
        _ => None,
    };
    let spent = tx.input_refs().map(|(txid, index)| (*txid, index));
    for position in spent.chain(deposit) {
        if let Entry::Vacant(unknown) = coins.entry(position) {
            let coin = resolve_output(services.blockchain(), &position.0, position.1)
                .or_else(|| stored_coin(&stored, &position));
            if let Some(coin) = coin {
                unknown.insert(coin);
            }
        }
    }
    coins
}

/// A coin as the wallet noted it. It noted 0 for one that it did not know.
fn stored_coin(stored: &[InputDetail], (txid, index): &([u8; 32], u16)) -> Option<TxOut> {
    let txid = hex::encode(txid);
    let noted = stored
        .iter()
        .find(|input| input.txid == txid && input.index == *index && input.amount > 0)?;
    let address = noted.address.as_deref();
    Some(TxOut {
        amount: noted.amount,
        currency: CurrencyType::XTAL,
        script_pubkey: address
            .and_then(|address| parse_utxo_address_input(address).ok())
            .map_or_else(Script::new, |address| address.script_pubkey()),
    })
}

/// An output that is still unspent, or that the transaction index leads to.
pub fn resolve_output(blockchain: &Blockchain, txid: &[u8; 32], index: u16) -> Option<TxOut> {
    if let Ok(Some(coin)) = blockchain.get_utxo(txid, index) {
        return Some(coin.into());
    }
    let source = blockchain.get_transaction(txid).ok().flatten()?;
    source
        .utxo_outputs()
        .get(usize::from(index))
        .map(|output| (*output).clone())
}

/// What a transaction's inputs are worth, or `None` if one of them is not known.
fn input_total(inputs: &[TransactionInput]) -> Option<u64> {
    inputs
        .iter()
        .try_fold(0u64, |total, input| total.checked_add(input.amount?.get()))
}

/// Describe a transaction. `coins` holds what it spends, and `receipt` says how it ran.
pub fn extract_transaction_details(
    tx: &Transaction,
    coins: &SpentCoins,
    receipt: Option<&TransactionReceipt>,
) -> TransactionDetails {
    let (tx_type, inputs, outputs) = match tx {
        Transaction::Standard(std_tx) => (
            "standard",
            extract_inputs(&std_tx.inputs, coins),
            extract_outputs(&std_tx.outputs, "p2pkh"),
        ),
        Transaction::Stake(stake_tx) => (
            "stake",
            extract_inputs(&stake_tx.inputs, coins),
            extract_outputs(&stake_tx.outputs, "stake"),
        ),
        Transaction::Unstake(unstake_tx) => (
            "unstake",
            extract_inputs(&unstake_tx.inputs, coins),
            extract_outputs(&unstake_tx.outputs, "unstake"),
        ),
        Transaction::Coinbase(cb_tx) => {
            let mined = std::iter::once(cb_tx.output())
                .chain(cb_tx.stem_outputs())
                .map(|out| (out, "coinbase"));
            // Validator rewards are staked for them.
            let staked = cb_tx.fruit_outputs().iter().map(|out| (out, "stake"));
            let outputs = mined
                .chain(staked)
                .enumerate()
                .map(|(index, (out, script_type))| plain_output(index as u16, out, script_type))
                .collect();
            ("coinbase", vec![], outputs)
        }
        Transaction::ContractCall(call) => match cage_deposit_input(call, coins, receipt) {
            Some(input) => ("vm_deposit", vec![input], vec![]),
            None => ("contract_call", vec![], vec![]),
        },
        Transaction::ContractDeploy(_) => ("contract_deploy", vec![], vec![]),
        Transaction::AccountTransfer(at_tx) => (
            "account_transfer",
            vec![],
            vec![TransactionOutput {
                index: 0,
                amount: at_tx.amount.into(),
                currency: "XTAL".to_string(),
                address: Some(format!("0x{}", hex::encode(at_tx.recipient.as_bytes()))),
                script_type: "account".to_string(),
                is_mine: false,
                sponsored_contract: None,
            }],
        ),
        Transaction::VmWithdrawal(vw_tx) => (
            "vm_withdrawal",
            vec![],
            vec![plain_output(0, &vw_tx.output, "vm_withdrawal")],
        ),
    };

    TransactionDetails {
        tx_type: tx_type.to_string(),
        total_input: input_total(&inputs),
        total_output: outputs.iter().map(|output| output.amount.get()).sum(),
        inputs,
        outputs,
        fee: tx.fee(coins, receipt),
    }
}

/// An output whose kind follows from the transaction rather than from its script.
fn plain_output(index: u16, out: &TxOut, script_type: &str) -> TransactionOutput {
    TransactionOutput {
        index,
        amount: out.amount.into(),
        currency: "XTAL".to_string(),
        address: format_script_address(&out.script_pubkey),
        script_type: script_type.to_string(),
        is_mine: false,
        sponsored_contract: None,
    }
}

/// The coin a CAGE deposit brings in. `None` for any other call.
///
/// The receipt is bound by consensus and notes the coin as it was, so it stays right
/// after a leaf has removed the coin. Before the call has run there is no receipt, and
/// the coin is looked up.
fn cage_deposit_input(
    call: &ContractCallTransaction,
    coins: &SpentCoins,
    receipt: Option<&TransactionReceipt>,
) -> Option<TransactionInput> {
    let position = decode_cage_deposit_outpoint(call)?;
    receipt.and_then(vm_deposit_input_from_receipt).or_else(|| {
        let coin = coins.get(&position);
        Some(TransactionInput {
            txid: hex::encode(position.0),
            output_index: position.1,
            address: coin.and_then(|coin| format_script_address(&coin.script_pubkey)),
            amount: coin.map(|coin| coin.amount.into()),
            is_mine: false,
            redeem_script_type: None,
        })
    })
}

/// Decode P2SH redeem-script details from a spending input's `script_sig`.
///
/// Returns `(p2sh_address, redeem_label)` when the unlocking script carries a
/// redeem script that classifies as a recognized type. Requiring a recognized
/// redeem type doubles as the P2SH guard: a plain P2PKH/stake `<sig> <pubkey>`
/// unlocking script's final push (a 32-byte pubkey) does not parse as a known
/// script, so it is never mistaken for a P2SH spend.
fn decode_p2sh_input(script_sig: &Script) -> Option<(String, String)> {
    let redeem = extract_p2sh_redeem_script(script_sig)?;
    let label = redeem_script_label(&redeem)?;
    let address = format_script_address(&p2sh_script_pubkey(&p2sh_script_hash(&redeem)))?;
    Some((address, label))
}

/// Human-readable label for a recognized P2SH redeem script, or `None` when the
/// script is not a type we surface (which also rejects non-P2SH unlocking data).
fn redeem_script_label(redeem: &Script) -> Option<String> {
    // classify_type() is the unified discriminant; only the multisig arm needs the extra
    // m-of-n detail layered on via parse_multisig_script.
    match redeem.classify_type() {
        "unknown" => None,
        "multisig" => parse_multisig_script(redeem)
            .map(|info| format!("{}-of-{} multisig", info.threshold, info.total_signers)),
        other => Some(other.to_string()),
    }
}

/// Describe inputs. `coins` holds what they spend.
pub fn extract_inputs(tx_inputs: &[TxIn], coins: &SpentCoins) -> Vec<TransactionInput> {
    let mut inputs = Vec::new();
    for inp in tx_inputs {
        // Decode any P2SH redeem script in the unlocking script up front: it both labels
        // the input and lets us reconstruct the address when the coin is not known.
        let p2sh = decode_p2sh_input(&inp.script_sig);
        let coin = coins.get(&(inp.tx_id, inp.output_index));

        // Address precedence: the coin -> reconstructed P2SH -> embedded pubkey.
        let address = coin
            .and_then(|coin| format_script_address(&coin.script_pubkey))
            .or_else(|| p2sh.as_ref().map(|(addr, _)| addr.clone()))
            .or_else(|| {
                extract_pubkey_from_script_sig(&inp.script_sig)
                    .map(|vk| format_utxo_address(&hash_public_key(&vk)))
            });

        inputs.push(TransactionInput {
            txid: hex::encode(inp.tx_id),
            output_index: inp.output_index,
            address,
            amount: coin.map(|coin| coin.amount.into()),
            is_mine: false,
            redeem_script_type: p2sh.map(|(_, label)| label),
        });
    }
    inputs
}

/// Build a deposit `TransactionInput` from the first `ConsumedUtxo` in a receipt.
/// `None` when the receipt has none.
fn vm_deposit_input_from_receipt(receipt: &TransactionReceipt) -> Option<TransactionInput> {
    let consumed = receipt.consumed_utxos.first()?;
    Some(TransactionInput {
        txid: hex::encode(consumed.position.tx_id),
        output_index: consumed.position.output_index,
        address: Some(format_utxo_address(&consumed.owner)),
        amount: Some(consumed.amount.into()),
        is_mine: false,
        redeem_script_type: None,
    })
}

/// Extract output details from TxOut array
/// The contract a stake/unstake output backs when it is not the canonical
/// staking contract, i.e. stake that sponsors gas-free calls to that contract.
fn sponsored_contract_of(out: &TxOut) -> Option<String> {
    parse_stake_or_unstake_script(&out.script_pubkey)
        .filter(|info| info.contract != CONTRACT_ADDRESS)
        .map(|info| format!("0x{}", hex::encode(info.contract)))
}

pub fn extract_outputs(tx_outputs: &[TxOut], script_type: &str) -> Vec<TransactionOutput> {
    tx_outputs
        .iter()
        .enumerate()
        .map(|(idx, out)| {
            // A standard transaction can pay to a P2SH (e.g. multisig) address, so label
            // those correctly instead of inheriting the transaction-level default.
            // classify_type() is the single script classifier reused for both outputs and
            // redeem scripts; we use it only to detect the structural P2SH exception so the
            // tx-context default (coinbase/account/stake/…) still passes through otherwise.
            let resolved_type = if out.script_pubkey.classify_type() == "p2sh" {
                "p2sh"
            } else {
                script_type
            };
            TransactionOutput {
                index: idx as u16,
                amount: out.amount.into(),
                currency: format!("{:?}", out.currency),
                address: format_script_address(&out.script_pubkey),
                script_type: resolved_type.to_string(),
                is_mine: false,
                sponsored_contract: sponsored_contract_of(out),
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use xtal::blockchain::processing::utxo_verifier::ConsumedUtxo;
    use xtal::fruit::core::FruitType;
    use xtal::script::p2pkh_script_pubkey;
    use xtal::shards::Shards;
    use xtal::storage::types::UtxoPosition;
    use xtal::transaction::receipt::TxStatus;
    use xtal::transaction::StandardTransaction;

    fn make_receipt_with_consumed(consumed: Vec<ConsumedUtxo>) -> TransactionReceipt {
        let mut receipt =
            TransactionReceipt::new([1u8; 32], 10, FruitType::Apple, 0, TxStatus::Success, 5_000);
        receipt.consumed_utxos = consumed;
        receipt
    }

    #[test]
    fn vm_deposit_input_from_receipt_uses_first_consumed_utxo() {
        let owner = [0x11; 20];
        let consumed = ConsumedUtxo {
            position: UtxoPosition {
                tx_id: [0xAB; 32],
                output_index: 4,
            },
            amount: 12_345_678,
            currency: CurrencyType::XTAL,
            owner,
        };
        let receipt = make_receipt_with_consumed(vec![consumed]);

        let input = vm_deposit_input_from_receipt(&receipt)
            .expect("receipt with one consumed UTXO should yield a deposit input");

        assert_eq!(input.txid, hex::encode([0xAB; 32]));
        assert_eq!(input.output_index, 4);
        assert_eq!(input.amount, Some(Shards(12_345_678)));
        assert_eq!(
            input.address.as_deref(),
            Some(format_utxo_address(&owner)).as_deref()
        );
        assert!(!input.is_mine);
    }

    #[test]
    fn vm_deposit_input_from_receipt_returns_none_when_empty() {
        let receipt = make_receipt_with_consumed(vec![]);
        assert!(vm_deposit_input_from_receipt(&receipt).is_none());
    }

    fn payment(outputs: &[u64]) -> Transaction {
        let spend = |tag| TxIn {
            tx_id: [tag; 32],
            output_index: 0,
            script_sig: Script::new(),
        };
        let outputs = outputs.iter().map(|amount| coin(*amount)).collect();
        Transaction::Standard(StandardTransaction::new(vec![spend(1), spend(2)], outputs))
    }

    fn coin(amount: u64) -> TxOut {
        TxOut {
            amount,
            currency: CurrencyType::XTAL,
            script_pubkey: p2pkh_script_pubkey(&[9; 20]),
        }
    }

    /// The sum of the inputs that were found used to stand in for all of them.
    #[test]
    fn one_unknown_input_leaves_the_total_and_the_fee_unknown() {
        let tx = payment(&[500]);
        let mut coins = SpentCoins::from([(([1; 32], 0), coin(600))]);
        let details = extract_transaction_details(&tx, &coins, None);
        assert_eq!(details.inputs[0].amount, Some(Shards(600)));
        assert_eq!(details.inputs[1].amount, None);
        assert_eq!((details.total_input, details.fee), (None, None));

        coins.insert(([2; 32], 0), coin(50));
        let details = extract_transaction_details(&tx, &coins, None);
        assert_eq!((details.total_input, details.fee), (Some(650), Some(150)));
        assert_eq!(details.total_output, 500);
    }

    #[test]
    fn a_stored_input_answers_for_its_own_coin_only() {
        let noted = |tag, amount| InputDetail {
            txid: hex::encode([tag; 32]),
            index: 0,
            amount,
            address: Some(format_utxo_address(&[9; 20])),
        };
        let stored = [noted(2, 50), noted(3, 0)];
        assert!(stored_coin(&stored, &([1; 32], 0)).is_none());
        assert!(stored_coin(&stored, &([2; 32], 1)).is_none());
        // The wallet noted 0 for a coin it did not know.
        assert!(stored_coin(&stored, &([3; 32], 0)).is_none());
        let found = stored_coin(&stored, &([2; 32], 0)).unwrap();
        assert_eq!(
            (found.amount, found.script_pubkey),
            (50, coin(50).script_pubkey)
        );
    }
}
