import { useEffect, useState } from "react";
import { tauriCommand } from "@/hooks/useTauriCommand";
import type { ConsensusParams } from "@/types";

// Constant for the life of the process, so every row shares one request, and
// rows mounted after it lands render with the values straight away.
let loaded: ConsensusParams | null = null;
let request: Promise<ConsensusParams> | null = null;

/** The node's consensus parameters, or null until they have loaded. */
export function useConsensusParams(): ConsensusParams | null {
  const [params, setParams] = useState(loaded);

  useEffect(() => {
    if (params) return;
    request ??= tauriCommand<ConsensusParams>("get_consensus_params").then(
      (result) => (loaded = result)
    );
    request.then(setParams).catch((error) => {
      request = null;
      console.error("Failed to load consensus parameters:", error);
    });
  }, [params]);

  return params;
}
