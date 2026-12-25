import { useState } from "react";
import { ArrowUpFromLine } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DepositModal } from "@/components/Wallet/DepositModal";
import { useWalletStore } from "@/stores";
import type { AbiMethod } from "@/types/contract";

/** The bridge's deposit method. The wallet's deposit flow signs and tracks it. */
export function DepositPanel({ method }: { method: AbiMethod }) {
  const walletLoaded = useWalletStore((state) => state.isLoaded);
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="font-heading font-semibold tracking-wide text-base">
          {method.displayName || method.name}
        </h3>
        <p className="text-sm text-foreground-secondary">
          Move XTAL from a wallet output to its owner&apos;s VM account, less the bridge fee
        </p>
      </div>
      <Button className="w-full" disabled={!walletLoaded} onClick={() => setIsOpen(true)}>
        <ArrowUpFromLine className="h-4 w-4" />
        {walletLoaded ? "Deposit to VM" : "Load a wallet to deposit"}
      </Button>
      <DepositModal isOpen={isOpen} onClose={() => setIsOpen(false)} initialMode="utxo" />
    </div>
  );
}
