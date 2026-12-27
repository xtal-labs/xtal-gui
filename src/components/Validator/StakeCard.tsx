import { Eye, EyeOff, Plus, Minus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AmountDisplay } from "@/components/common";
import { formatXtalExact, addShards, toShards, type ShardAmount } from "@/lib/utils";
import { ACTIVE_STAKE_HINT, PendingStakeRow } from "./StakeSummary";

/** Stake the validator holds on one non-canonical ("sponsored") contract. */
interface SponsoredStakeCardRow {
  contract: string;
  label: string;
  total: ShardAmount;
  mature: ShardAmount;
  pending: ShardAmount;
}

interface StakeCardProps {
  activeStake: ShardAmount;
  /** Stake on every contract, active or not. */
  totalStake: ShardAmount;
  availableBalance: ShardAmount;
  pendingUnstake: ShardAmount;
  immatureBalance: ShardAmount;
  sponsoredStake: SponsoredStakeCardRow[];
  /** Any contract (canonical or sponsored) has withdrawable stake. */
  canUnstake: boolean;
  hideBalances: boolean;
  onToggleHide: () => void;
  onStake: () => void;
  onUnstake: () => void;
}

const MASKED_VALUE = "••••••";

function StakeCard({
  activeStake,
  totalStake,
  availableBalance,
  pendingUnstake,
  immatureBalance,
  sponsoredStake,
  canUnstake,
  hideBalances,
  onToggleHide,
  onStake,
  onUnstake,
}: StakeCardProps) {
  // Confirmed but height-locked, as the wallet tab counts it: young rewards and
  // withdrawals, plus unstake returns still inside their lock.
  const immature = addShards(immatureBalance, pendingUnstake);

  return (
    <Card variant="crystalline" className="bg-linear-to-br from-primary/10 via-transparent to-accent/10 border-primary/20 relative">
      <CardContent className="pt-6">
        {/* Hide/Reveal toggle button */}
        <Button
          variant="ghost"
          size="icon"
          onClick={onToggleHide}
          className="absolute top-3 right-3 h-8 w-8 text-foreground-muted hover:text-foreground"
          title={hideBalances ? "Show balances" : "Hide balances"}
        >
          {hideBalances ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </Button>

        <div className="text-center space-y-4">
          <div>
            <Tooltip>
              <TooltipTrigger asChild>
                <p className="text-sm font-heading tracking-wide text-foreground-secondary mb-2 cursor-help decoration-dotted underline-offset-4 underline">
                  YOUR ACTIVE STAKE
                </p>
              </TooltipTrigger>
              <TooltipContent className="max-w-[16rem] text-center">
                {ACTIVE_STAKE_HINT}
              </TooltipContent>
            </Tooltip>
            {hideBalances ? (
              <span className="text-2xl font-heading font-bold text-foreground">{MASKED_VALUE}</span>
            ) : (
              <AmountDisplay amount={activeStake} size="xl" showSymbol />
            )}
            <div className="mt-3 space-y-1.5 text-xs font-mono">
              <div className="flex items-center justify-between gap-3 text-foreground-muted">
                <span>Available</span>
                <span className="text-foreground">
                  {hideBalances ? MASKED_VALUE : formatXtalExact(availableBalance)} XTAL
                </span>
              </div>
              <PendingStakeRow activeStake={activeStake} totalStake={totalStake} hideBalances={hideBalances} />
              {sponsoredStake.map((row) => (
                <div key={row.contract} className="flex items-center justify-between gap-3 text-foreground-muted">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="cursor-help decoration-dotted underline-offset-4 underline truncate">
                        Sponsoring {row.label}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent className="max-w-[18rem] text-center space-y-0.5">
                      <p className="font-mono break-all">{row.contract}</p>
                      <p>
                        {hideBalances ? MASKED_VALUE : formatXtalExact(row.mature)} available to unstake ·{" "}
                        {hideBalances ? MASKED_VALUE : formatXtalExact(row.pending)} locked
                      </p>
                      <p>Included in your total stake.</p>
                    </TooltipContent>
                  </Tooltip>
                  <span className="text-foreground whitespace-nowrap">
                    {hideBalances ? MASKED_VALUE : formatXtalExact(row.total)} XTAL
                  </span>
                </div>
              ))}
              {immature > 0n && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-warning">Immature</span>
                  <span className="text-foreground">
                    {hideBalances ? MASKED_VALUE : formatXtalExact(immature)} XTAL
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-center gap-3">
            <Button
              variant="crystalline"
              size="sm"
              onClick={onStake}
              disabled={toShards(availableBalance) === 0n}
              className="text-foreground"
            >
              <Plus className="h-4 w-4 mr-1" />
              Stake
            </Button>
            <Button
              variant="outline-crystalline"
              size="sm"
              onClick={onUnstake}
              disabled={!canUnstake}
              className="text-foreground"
            >
              <Minus className="h-4 w-4 mr-1" />
              Unstake
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export { StakeCard };
