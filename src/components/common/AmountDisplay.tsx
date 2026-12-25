import { formatXtalFull, cn, type ShardAmount } from "@/lib/utils";

interface AmountDisplayProps {
  amount: ShardAmount | null | undefined; // in shards; nothing when it is not known
  className?: string;
  showSymbol?: boolean;
  size?: "sm" | "md" | "lg" | "xl";
  positive?: boolean;
  negative?: boolean;
}

const sizeClasses = {
  sm: "text-sm",
  md: "text-base",
  lg: "text-xl font-semibold",
  xl: "text-3xl font-bold",
};

export function AmountDisplay({
  amount,
  className,
  showSymbol = true,
  size = "md",
  positive,
  negative,
}: AmountDisplayProps) {
  if (amount === null || amount === undefined) {
    return (
      <span className={cn(sizeClasses[size], "text-foreground-muted italic", className)}>
        Unknown
      </span>
    );
  }

  const displayAmount = formatXtalFull(amount);

  const colorClass = positive
    ? "text-success"
    : negative
    ? "text-destructive"
    : "text-foreground";

  return (
    <span
      className={cn(
        "font-mono tabular-nums",
        sizeClasses[size],
        colorClass,
        className
      )}
    >
      {positive && "+"}
      {negative && "-"}
      {displayAmount}
      {showSymbol && (
        <span className="ml-1 text-foreground-secondary font-sans font-normal">
          XTAL
        </span>
      )}
    </span>
  );
}

export default AmountDisplay;
