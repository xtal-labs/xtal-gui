import { memo, useLayoutEffect, useRef } from "react";
import { Loader2, Lock, RefreshCw } from "lucide-react";
import { Pagination } from "@/components/common/Pagination";
import { Button } from "@/components/ui/button";
import { getPageOffset, PAGE_SIZE } from "@/lib/pagination";
import { cn, formatXtalExact, truncateAddress, truncateHash, XTAL_DECIMALS } from "@/lib/utils";
import type { WalletUtxo, WalletUtxoPage } from "@/types/contract";

const outputId = (u: WalletUtxo) => `${u.txid}:${u.vout}`;

export function selectedOutput(outputs: WalletUtxo[], selected: string) {
  return outputs.find(u => u.isEligible && outputId(u) === selected);
}

function outputSummary(result: WalletUtxoPage, page: number) {
  if (!result.totalCount) return "No unspent outputs in this wallet.";
  if (!result.eligibleCount) return "No outputs are available for direct deposit.";
  const offset = getPageOffset(page);
  const range = result.totalCount > PAGE_SIZE
    ? `${(offset + 1).toLocaleString()}–${(offset + result.outputs.length).toLocaleString()} of `
    : "";
  const noun = result.totalCount === 1 ? "output" : "outputs";
  return `${range}${result.totalCount.toLocaleString()} ${noun} · ${result.eligibleCount.toLocaleString()} available`;
}

interface Props {
  result: WalletUtxoPage | null;
  page: number;
  selected: string;
  busy: boolean;
  error: string | null;
  onRefresh: () => void;
  onPageChange: (page: number) => void;
  onSelect: (id: string) => void;
}

export const DepositUtxoPicker = memo(function DepositUtxoPicker({
  result, page, selected, busy, error, onRefresh, onPageChange, onSelect,
}: Props) {
  const checkedRow = useRef<HTMLLabelElement>(null);
  const loaded = result !== null;
  // Returning from review remounts the list. Restore the selected row without
  // pulling the user back to it on every background update.
  useLayoutEffect(() => {
    checkedRow.current?.scrollIntoView({ block: "nearest" });
  }, [loaded]);

  if (!result && !error) {
    return <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin" /> Loading outputs…</p>;
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        {error ? (
          <p role="alert" className="break-words text-sm text-destructive">{error}</p>
        ) : result && (
          <p className="text-sm text-foreground-secondary" role="status">
            {outputSummary(result, page)}
          </p>
        )}
        <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label="Refresh outputs" title="Refresh outputs" disabled={busy} onClick={onRefresh}>
          <RefreshCw />
        </Button>
      </div>
      {result && result.totalCount > 0 && (
        <>
          <div role="radiogroup" aria-label="UTXO to deposit" className="max-h-[clamp(7rem,100vh-24rem,18.5rem)] space-y-2 overflow-y-auto pr-1">
            {result.outputs.map(u => {
              const id = outputId(u);
              const checked = u.isEligible && id === selected;
              return (
                <label
                  key={id}
                  ref={checked ? checkedRow : null}
                  className={cn(
                    "flex items-center gap-3 border px-3 py-2.5 chamfered-sm focus-within:border-ring",
                    checked ? "border-primary bg-primary/10" : "border-border",
                    u.isEligible && !busy ? "cursor-pointer hover:bg-muted/50" : "cursor-not-allowed text-foreground-secondary",
                  )}
                >
                  <input
                    type="radio"
                    name="deposit-utxo"
                    value={id}
                    checked={checked}
                    disabled={busy || !u.isEligible}
                    onChange={() => onSelect(id)}
                    className="size-4 shrink-0 cursor-inherit accent-primary"
                  />
                  <span className="min-w-0 flex-1 space-y-1.5">
                    <span className="flex flex-wrap items-center justify-between gap-x-2">
                      <span className="font-mono text-base font-semibold tabular-nums">
                        {formatXtalExact(u.amount, { maxDecimals: XTAL_DECIMALS })} XTAL
                      </span>
                      <span className="text-xs text-foreground-secondary">Output #{u.vout}</span>
                    </span>
                    <span className="flex flex-wrap justify-between gap-x-3 gap-y-1 font-mono text-xs text-foreground-secondary">
                      <span title={id}>TxID {truncateHash(u.txid)}</span>
                      <span title={u.address}>Owner {truncateAddress(u.address)}</span>
                    </span>
                    {!u.isEligible && (
                      <span className="flex items-center gap-1 text-xs text-foreground-secondary dark:text-warning">
                        <Lock className="size-3 shrink-0" />{u.ineligibleReason || "Unavailable"}
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
          <Pagination
            currentPage={page}
            totalPages={Math.ceil(result.totalCount / PAGE_SIZE)}
            onPageChange={onPageChange}
            isLoading={busy}
            className="flex-wrap py-0"
          />
        </>
      )}
    </div>
  );
});
