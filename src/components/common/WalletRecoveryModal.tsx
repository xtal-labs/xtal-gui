import { useEffect, useRef, useState } from "react";
import { AlertCircle, LoaderCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ModalShell } from "@/components/ui/modal-shell";
import { tauriCommand } from "@/hooks/useTauriCommand";
import { recoveryProgress, type WalletSyncStatus } from "@/lib/walletRecovery";
import { useUiStore } from "@/stores/uiStore";

interface WalletRecoveryModalProps {
  walletName: string | null;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onRecovered: (walletName: string) => void;
}

export function WalletRecoveryModal({ walletName, open, onOpen, onClose, onRecovered }: WalletRecoveryModalProps) {
  const [status, setStatus] = useState<WalletSyncStatus | null>(null);
  const [password, setPassword] = useState("");
  const [searchFurther, setSearchFurther] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [complete, setComplete] = useState(false);
  const [pollError, setPollError] = useState(false);
  const recovering = busy || !!status?.recovery.running;
  const watch = (open && !complete) || recovering;

  const finish = useRef<(failure: string | null) => void>(() => {});
  finish.current = (failure) => {
    if (!walletName) return;
    setError(failure);
    setComplete(!failure);
    if (!failure) onRecovered(walletName);
    if (!open) {
      useUiStore.getState().addToast({
        type: failure ? "error" : "success",
        title: failure ? "Wallet recovery failed" : "Wallet recovery finished",
        message: failure ? `${walletName} · ${failure}` : walletName,
      });
    }
  };

  useEffect(() => {
    if (!watch || !walletName) return;
    let cancelled = false;
    let wasRunning = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const next = await tauriCommand<WalletSyncStatus>("get_wallet_sync_status");
        if (cancelled) return;
        setPollError(false);
        setStatus(next);
        // A manually started job has its own authoritative reply. Only infer
        // completion for a recovery already running when we opened the dialog.
        if (!busy && wasRunning && !next.recovery.running) {
          finish.current(next.recovery.error);
        }
        wasRunning = next.recovery.running;
      } catch {
        if (!cancelled) setPollError(true);
      }
      if (!cancelled) timer = setTimeout(poll, 1500);
    };
    void poll();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [watch, busy, walletName]);

  const close = () => {
    onClose();
    setPassword("");
    if (!recovering) {
      setStatus(null);
      setPollError(false);
      setError(null);
      setComplete(false);
      setSearchFurther(false);
    }
  };

  const recover = async (continueSearch = searchFurther) => {
    if (!walletName || recovering || !status || pollError) return;
    setBusy(true);
    setError(null);
    setComplete(false);
    setPassword("");
    try {
      await tauriCommand("recover_wallet", {
        request: { password, continue_search: continueSearch },
      });
      finish.current(null);
    } catch (err) {
      finish.current(String(err));
    } finally {
      setStatus(null);
      setBusy(false);
    }
  };

  const progress = pollError ? "Waiting for recovery status…" : recoveryProgress(status);
  if (!open) {
    if (!recovering) return null;
    return (
      <button type="button" onClick={onOpen}
        className="flex shrink-0 items-center gap-2 border-b border-border bg-background-secondary px-4 py-2 text-sm hover:bg-muted">
        <LoaderCircle className="size-4 shrink-0 animate-spin text-primary" />
        <span className="truncate">Recovering {walletName} · {progress}</span>
        <span className="ml-auto shrink-0 text-primary">View progress</span>
      </button>
    );
  }

  return (
    <ModalShell title="Recover wallet balance" cardClassName="max-w-md" onClose={close}>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Recover wallet balance</CardTitle>
          <Button variant="ghost" size="icon" onClick={close} aria-label="Close recovery">
            <X className="h-4 w-4" />
          </Button>
        </div>
        {walletName && <p className="break-all text-sm">Wallet · <strong>{walletName}</strong></p>}
      </CardHeader>
      <CardContent className="space-y-4">
        {!walletName ? <p>Load a wallet in the Wallet tab to start recovery.</p>
        : recovering ? <div role="status" className="space-y-3">
          <p className="tabular-nums">{progress}</p>
          <p className="text-sm text-foreground-muted">
            Balances and history may be incomplete. Keep Crystal open and this wallet loaded until recovery finishes.
          </p>
          <Button variant="outline" className="w-full" onClick={close}>Run in background</Button>
        </div> : complete ? <div role="status" className="text-sm">
          Recovery finished. If funds are still missing, you can continue searching for additional addresses.
        </div> : <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void recover(); }}>
          <p className="text-sm text-foreground-secondary">
            After restoring an older backup, use your wallet password to discover used addresses and rebuild wallet history.
          </p>
          <label className="block text-sm space-y-2">
            <span>Wallet password</span>
            <Input type="password" autoComplete="current-password" value={password}
              onChange={(event) => setPassword(event.target.value)} autoFocus />
          </label>
          {(error || status?.recovery.error) && <p role="alert" className="text-sm text-destructive">
            <AlertCircle className="inline h-4 w-4 mr-2" />{error || status?.recovery.error}
          </p>}
          {(!status || pollError) && <p role="status" className="text-sm text-foreground-muted">
            {pollError ? "Wallet sync unavailable. Retrying…" : "Checking wallet status…"}
          </p>}
          <Button type="submit" disabled={!status || pollError} className="w-full">{searchFurther ? "Continue searching" : "Start recovery"}</Button>
          {!searchFurther && <details className="text-sm space-y-2">
            <summary className="cursor-pointer">Still missing funds after recovery?</summary>
            <p className="text-foreground-muted">Continue checking additional addresses. This may take longer if many addresses were created without receiving funds.</p>
            <Button type="button" variant="outline" disabled={!status || pollError} onClick={() => void recover(true)}>Continue searching</Button>
          </details>}
        </form>}
        {complete && !recovering && <div className="flex gap-2">
          <Button variant="outline" onClick={() => { setComplete(false); setSearchFurther(true); }}>Continue searching</Button>
          <Button className="flex-1" onClick={close}>Done</Button>
        </div>}
      </CardContent>
    </ModalShell>
  );
}
