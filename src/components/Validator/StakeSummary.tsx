import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useConsensusParams } from "@/hooks/useConsensusParams";
import { formatXtalExact, subShards, type ShardAmount } from "@/lib/utils";

export const ACTIVE_STAKE_HINT =
  "Stake across all contracts that counts toward fruit production this epoch. " +
  "It updates at each epoch boundary and can include locked fruit rewards.";

interface ProductionStake {
  activeStake: ShardAmount;
  totalStake: ShardAmount;
}

/** Both the card and the modal show the same net increase over the epoch snapshot. */
export function PendingStakeRow({
  activeStake,
  totalStake,
  hideBalances = false,
}: ProductionStake & { hideBalances?: boolean }) {
  const pending = subShards(totalStake, activeStake);
  if (pending <= 0n) return null;

  return (
    <div className="flex items-center justify-between gap-3">
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="text-warning cursor-help decoration-dotted underline-offset-4 underline">
            Pending stake
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-[16rem] text-center">
          Total stake above this epoch’s active amount. New stake counts at the first
          epoch boundary when its stake lock has expired and you meet the network minimum.
        </TooltipContent>
      </Tooltip>
      <span className="font-mono text-foreground">
        {hideBalances ? "••••••" : formatXtalExact(pending)} XTAL
      </span>
    </div>
  );
}

export interface SponsoredStakeRow {
  contract: string;
  label: string;
  total: ShardAmount;
}

export function StakeSummary({
  activeStake,
  totalStake,
  totalWithdrawable,
  sponsoredStake,
}: ProductionStake & {
  totalWithdrawable: ShardAmount;
  sponsoredStake: SponsoredStakeRow[];
}) {
  const params = useConsensusParams();
  const locked = subShards(totalStake, totalWithdrawable);
  const snapshotExceedsTotal = subShards(activeStake, totalStake) > 0n;

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <span>Total stake</span>
        <span className="font-mono font-semibold text-foreground">{formatXtalExact(totalStake)} XTAL</span>
      </div>
      {sponsoredStake.map((row) => (
        <div key={row.contract} className="flex items-center justify-between gap-3 pl-3 text-xs">
          <span className="truncate">Sponsoring {row.label}</span>
          <span className="font-mono">{formatXtalExact(row.total)} XTAL</span>
        </div>
      ))}
      <div className="h-px bg-border/60 my-2" />
      <div className="flex items-center justify-between gap-3">
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="cursor-help decoration-dotted underline-offset-4 underline">Active stake</span>
          </TooltipTrigger>
          <TooltipContent className="max-w-[16rem] text-center">{ACTIVE_STAKE_HINT}</TooltipContent>
        </Tooltip>
        <span className="font-mono text-foreground">{formatXtalExact(activeStake)} XTAL</span>
      </div>
      <PendingStakeRow activeStake={activeStake} totalStake={totalStake} />
      {snapshotExceedsTotal && (
        <p className="text-xs">After an unstake, active stake updates at the next epoch boundary.</p>
      )}
      <div className="h-px bg-border/60 my-2" />
      <div className="flex items-center justify-between gap-3">
        <span>Can unstake now</span>
        <span className="font-mono text-foreground">{formatXtalExact(totalWithdrawable)} XTAL</span>
      </div>
      {locked > 0n && (
        <>
          <div className="flex items-center justify-between gap-3">
            <span>Locked stake</span>
            <span className="font-mono text-foreground">{formatXtalExact(locked)} XTAL</span>
          </div>
          <p className="text-xs leading-relaxed">
            {params
              ? `Fruit rewards are auto-staked. They can count toward production at the first epoch boundary when they’re at least ${params.minStakeLockLeaves} leaves old. You can unstake them at ${params.coinbaseMaturityLeaves} leaves old.`
              : "Auto-staked fruit rewards can count toward production while still locked for unstaking."}
          </p>
        </>
      )}
      {sponsoredStake.length > 0 && (
        <p className="text-xs">Totals include all contracts. Unstake from one contract at a time.</p>
      )}
    </>
  );
}
