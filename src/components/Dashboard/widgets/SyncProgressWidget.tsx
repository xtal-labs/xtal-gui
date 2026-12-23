import { Activity } from "lucide-react";

import { WidgetIcon, WidgetShell } from "@/components/Dashboard/WidgetShell";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { SYNC_PHASE_LABEL, deriveSyncStatus, syncPhaseDetail } from "@/lib/syncStatus";
import { useBlockchainStore, useNetworkStore } from "@/stores";
import type { WidgetProps } from "./registry";

export default function SyncProgressWidget({ shellProps }: WidgetProps) {
  const isSynced = useBlockchainStore((s) => s.isSynced);
  const syncProgress = useBlockchainStore((s) => s.syncProgress);
  const leafHeight = useBlockchainStore((s) => s.leafHeight);
  const peerCount = useNetworkStore((s) => s.peerCount);

  const status = deriveSyncStatus(isSynced, peerCount, syncProgress.phase);
  const syncing = status === "syncing";
  const syncPercent = syncProgress.progressPercent ?? (isSynced ? 100 : 0);

  return (
    <WidgetShell
      title="SYNC PROGRESS"
      icon={<WidgetIcon icon={Activity} />}
      headerRight={
        status === "synced" ? (
          <Badge variant="success" diamond>
            SYNCED
          </Badge>
        ) : status === "syncing" ? (
          <Badge variant="syncing" diamond pulse>
            {SYNC_PHASE_LABEL[syncProgress.phase]}
          </Badge>
        ) : status === "no_peers" ? (
          <Badge variant="no_peers" diamond>
            NO PEERS
          </Badge>
        ) : (
          <Badge variant="secondary" diamond>
            IDLE
          </Badge>
        )
      }
      {...shellProps}
    >
      {syncing ? (
        <div className="space-y-3">
          <Progress value={syncPercent} variant="info" />
          <div className="flex items-center justify-between text-sm">
            <span className="text-foreground-secondary font-mono">
              {syncPhaseDetail(syncProgress)}
            </span>
            <span className="font-heading font-medium tabular-nums">
              {syncPercent.toFixed(1)}%
            </span>
          </div>
        </div>
      ) : status === "synced" ? (
        <p className="text-sm text-foreground-muted font-mono">
          Chain is up to date at leaf height {leafHeight.toLocaleString()}
        </p>
      ) : (
        <p className="text-sm text-foreground-muted font-mono">
          {status === "no_peers"
            ? "Waiting for peers to sync from"
            : "Sync has not started"}{" "}
          — local leaf height {leafHeight.toLocaleString()}
        </p>
      )}
    </WidgetShell>
  );
}
