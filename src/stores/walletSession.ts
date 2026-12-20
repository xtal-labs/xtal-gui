import { tauriCommand } from "@/hooks/useTauriCommand";
import type {
  ValidatorBalanceInfo,
  ValidatorInfo,
  ValidatorWalletSummary,
  VmAccountBalance,
  WalletBalance,
  WalletStatus,
} from "@/types";
import { useValidatorStore } from "./validatorStore";
import { useWalletStore } from "./walletStore";

// The webview can restart independently of the node. Only reattach to
// existing sessions. A saved wallet or a mining reward target isn't one.
export async function restoreLoadedWallet() {
  const status = await tauriCommand<WalletStatus>("get_wallet_status");
  const wallet = useWalletStore.getState();
  if (!status.isLoaded || !status.walletName || wallet.isLoaded) return;

  wallet.setLoaded(true, status.walletName);
  return status.walletName;
}

async function restoreWalletBalances() {
  const name = await restoreLoadedWallet();
  if (name) await refreshWalletBalances(name);
}

// The dashboard can be visible while the wallet panel is unmounted.
export async function refreshWalletBalances(name: string) {
  await Promise.all([
    tauriCommand<WalletBalance>("get_wallet_balance").then((balance) => {
      const wallet = useWalletStore.getState();
      if (wallet.walletName === name) wallet.setBalance(balance);
    }),
    tauriCommand<VmAccountBalance>("get_vm_account_balance").then((balance) => {
      const wallet = useWalletStore.getState();
      if (wallet.walletName === name) wallet.setVmBalance(balance);
    }),
  ]);
}

export async function refreshValidatorBalance(address: string) {
  const info = await tauriCommand<ValidatorBalanceInfo>("get_validator_balance_info", { address });
  const validator = useValidatorStore.getState();
  if (validator.address !== address) return;
  validator.setBalanceInfo({
    availableBalance: info.availableBalance,
    withdrawableStake: info.withdrawableStake ?? info.matureStake,
    pendingStake: info.pendingStake,
    totalStake: info.totalStake,
    pendingUnstake: info.pendingUnstake,
    immatureBalance: info.immatureBalance,
    sponsoredStake: info.sponsoredStake ?? [],
  });
}

async function restoreLoadedValidator() {
  const services = await tauriCommand<ValidatorInfo[]>("list_validators");
  // The panel controls one validator. Never pick an arbitrary service when
  // several are registered, or confuse paused production with an unload.
  if (services.length !== 1) return;
  const [status] = services;
  const wallets = await tauriCommand<ValidatorWalletSummary[]>("list_validator_wallets");
  const matches = wallets.filter((wallet) => wallet.address === status.address);
  const validator = useValidatorStore.getState();
  if (!status.address || matches.length !== 1 || validator.isLoaded) return;

  validator.setLoaded(true, matches[0].name, status.address);
  validator.setValidatorInfo(status);
  validator.startSession();
  await refreshValidatorBalance(status.address);
}

export async function restoreWalletSessions() {
  // A failed wallet list or balance query must not hide another live session.
  await Promise.all([
    tauriCommand<string[]>("list_wallets")
      .then(useWalletStore.getState().setAvailableWallets)
      .catch((error) => console.error("Failed to list wallets:", error)),
    restoreWalletBalances().catch((error) => console.error("Failed to restore wallet:", error)),
    restoreLoadedValidator().catch((error) => console.error("Failed to restore validator:", error)),
  ]);
}
