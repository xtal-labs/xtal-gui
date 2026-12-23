import React from "react";
import {
  FileStack,
  FileCheck,
  Cherry,
  Leaf,
  Database,
  Coins,
  Play,
  Check,
  AlertCircle,
  Clock,
  Zap,
  Users,
} from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { SYNC_PHASE_LABEL, syncPhaseDetail } from "@/lib/syncStatus";
import { cn } from "@/lib/utils";
import { useBlockchainStore } from "@/stores";
import type { SyncProgress, SyncPhase, SyncPhaseInfo } from "@/types";

interface SyncProgressPanelProps {
  progress: SyncProgress;
}

// Phase-specific colors: Headers=gray, Fruits=green, Leaves=blue
const PHASE_COLORS: Record<string, { bg: string; text: string; completedBg: string; completedText: string }> = {
  syncing_headers: {
    bg: "bg-foreground-muted/20",
    text: "text-foreground-muted",
    completedBg: "bg-foreground-muted/30",
    completedText: "text-foreground-secondary",
  },
  syncing_fruit_headers: {
    bg: "bg-success/20",
    text: "text-success",
    completedBg: "bg-success/30",
    completedText: "text-success",
  },
  syncing_fruits: {
    bg: "bg-success/20",
    text: "text-success",
    completedBg: "bg-success/30",
    completedText: "text-success",
  },
  syncing_leaves: {
    bg: "bg-info/20",
    text: "text-info",
    completedBg: "bg-info/30",
    completedText: "text-info",
  },
  downloading_state: {
    bg: "bg-purple-500/20",
    text: "text-purple-500",
    completedBg: "bg-purple-500/30",
    completedText: "text-purple-500",
  },
  reconciling_utxos: {
    bg: "bg-warning/20",
    text: "text-warning",
    completedBg: "bg-warning/30",
    completedText: "text-warning",
  },
  executing_to_tip: {
    bg: "bg-primary/20",
    text: "text-primary",
    completedBg: "bg-primary/30",
    completedText: "text-primary",
  },
};

// Phase configuration for full sync path
const FULL_SYNC_PHASES: SyncPhaseInfo[] = [
  {
    id: "syncing_headers",
    label: "HEADERS",
    shortLabel: "HEADERS",
    description: "Downloading block headers",
    order: 1,
  },
  {
    id: "syncing_fruit_headers",
    label: "FRUIT HEADERS",
    shortLabel: "FRUIT HDRS",
    description: "Downloading fruit headers",
    order: 2,
  },
  {
    id: "syncing_fruits",
    label: "FRUITS",
    shortLabel: "FRUITS",
    description: "Downloading fruit bodies",
    order: 3,
  },
  {
    id: "syncing_leaves",
    label: "LEAVES",
    shortLabel: "LEAVES",
    description: "Processing leaf blocks",
    order: 4,
  },
];

// Phase configuration for state sync path
const STATE_SYNC_PHASES: SyncPhaseInfo[] = [
  {
    id: "syncing_headers",
    label: "HEADERS",
    shortLabel: "HEADERS",
    description: "Downloading block headers",
    order: 1,
  },
  {
    id: "syncing_fruit_headers",
    label: "FRUIT HEADERS",
    shortLabel: "FRUIT HDRS",
    description: "Downloading fruit headers",
    order: 2,
  },
  {
    id: "downloading_state",
    label: "STATE",
    shortLabel: "STATE",
    description: "Downloading state snapshot",
    order: 3,
  },
  {
    id: "reconciling_utxos",
    label: "UTXOS",
    shortLabel: "UTXOS",
    description: "Reconciling UTXOs up to the checkpoint",
    order: 4,
  },
  {
    id: "executing_to_tip",
    label: "EXECUTE",
    shortLabel: "EXECUTE",
    description: "Executing blocks up to the tip",
    order: 5,
  },
];

// Map phases to icons
const PHASE_ICONS: Record<string, React.ElementType> = {
  syncing_headers: FileStack,
  syncing_fruit_headers: FileCheck,
  syncing_fruits: Cherry,
  syncing_leaves: Leaf,
  downloading_state: Database,
  reconciling_utxos: Coins,
  executing_to_tip: Play,
};

// Helper functions
function formatSpeed(phase: SyncPhase, itemsPerSecond?: number): string {
  if (!itemsPerSecond) return "--";
  const units: Record<string, string> = {
    syncing_headers: "hdrs/s",
    syncing_fruit_headers: "stems/s",
    syncing_fruits: "stems/s",
    syncing_leaves: "leaves/s",
    downloading_state: "chunks/s",
    reconciling_utxos: "stems/s",
    executing_to_tip: "blks/s",
  };
  return `${itemsPerSecond.toFixed(1)} ${units[phase] || "items/s"}`;
}

function formatEta(seconds?: number): string {
  if (!seconds || seconds <= 0) return "--";
  if (seconds < 60) return `~${Math.round(seconds)}s`;
  if (seconds < 3600) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.round(seconds % 60);
    return `~${mins}m ${secs}s`;
  }
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  return `~${hours}h ${mins}m`;
}

function formatTimeAgo(timestamp?: number): string {
  if (!timestamp) return "--";
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m ago`;
}

function getPhaseStatus(
  currentPhase: SyncPhase,
  targetPhase: SyncPhase,
  phases: SyncPhaseInfo[]
): "completed" | "active" | "pending" | "failed" {
  if (currentPhase === "failed") return "failed";
  if (currentPhase === "synced") return "completed";
  if (currentPhase === "idle") return "pending";

  const currentOrder = phases.find((p) => p.id === currentPhase)?.order ?? 0;
  const targetOrder = phases.find((p) => p.id === targetPhase)?.order ?? 0;

  if (targetOrder < currentOrder) return "completed";
  if (targetOrder === currentOrder) return "active";
  return "pending";
}

function getPhaseProgress(phase: SyncPhase, progress: SyncProgress): number {
  switch (phase) {
    case "syncing_headers":
      if (progress.totalHeaders !== undefined && progress.headersReceived !== undefined) {
        return progress.totalHeaders > 0
          ? (progress.headersReceived / progress.totalHeaders) * 100
          : 0;
      }
      return 0;
    case "syncing_fruit_headers":
    case "syncing_fruits":
      if (progress.stemsComplete !== undefined && progress.stemsPending !== undefined) {
        const total = progress.stemsComplete + progress.stemsPending;
        return total > 0 ? (progress.stemsComplete / total) * 100 : 0;
      }
      return 0;
    case "syncing_leaves":
      if (progress.totalLeaves !== undefined && progress.leavesReceived !== undefined) {
        return progress.totalLeaves > 0
          ? (progress.leavesReceived / progress.totalLeaves) * 100
          : 0;
      }
      return 0;
    case "downloading_state":
      if (progress.totalChunks !== undefined && progress.chunksDownloaded !== undefined) {
        return progress.totalChunks > 0
          ? (progress.chunksDownloaded / progress.totalChunks) * 100
          : 0;
      }
      return 0;
    case "reconciling_utxos":
      if (progress.totalStems !== undefined && progress.stemsProcessed !== undefined) {
        return progress.totalStems > 0
          ? (progress.stemsProcessed / progress.totalStems) * 100
          : 0;
      }
      return 0;
    case "executing_to_tip":
      if (progress.targetHeight !== undefined && progress.blocksExecuted !== undefined && progress.pivotHeight !== undefined) {
        const total = progress.targetHeight - progress.pivotHeight;
        return total > 0 ? (progress.blocksExecuted / total) * 100 : 0;
      }
      return 0;
    default:
      return 0;
  }
}

// Phase Step Component
const PhaseStep = React.memo(function PhaseStep({
  phase,
  status,
  isLast,
  nextPhaseCompleted,
}: {
  phase: SyncPhaseInfo;
  status: "completed" | "active" | "pending" | "failed";
  isLast: boolean;
  nextPhaseCompleted: boolean;
}) {
  const Icon = PHASE_ICONS[phase.id] ?? FileStack;
  const colors = PHASE_COLORS[phase.id] ?? PHASE_COLORS.syncing_headers;
  const isCompleted = status === "completed";

  return (
    <div className="flex-1 flex flex-col items-center relative">
      {/* Connector line - always show, color based on completion */}
      {!isLast && (
        <div
          className={cn(
            "absolute top-4 left-[calc(50%+16px)] right-[calc(-50%+16px)] h-0.5",
            isCompleted && nextPhaseCompleted ? "bg-border" : "bg-border"
          )}
        />
      )}

      {/* Icon container - use phase-specific colors */}
      <div
        className={cn(
          "relative z-10 w-8 h-8 flex items-center justify-center chamfered-sm transition-all",
          status === "failed" && "bg-destructive/20 text-destructive",
          status === "active" && cn(colors.bg, colors.text, "animate-pulse"),
          status === "pending" && "bg-muted text-foreground-muted",
          status === "completed" && cn(colors.completedBg, colors.completedText)
        )}
      >
        {status === "completed" ? (
          <Check className="h-4 w-4" />
        ) : status === "failed" ? (
          <AlertCircle className="h-4 w-4" />
        ) : (
          <Icon className="h-4 w-4" />
        )}
      </div>

      {/* Label - use phase-specific colors */}
      <span
        className={cn(
          "mt-1.5 text-[10px] font-heading font-medium tracking-wider",
          status === "failed" && "text-destructive",
          status === "active" && colors.text,
          status === "pending" && "text-foreground-muted",
          status === "completed" && colors.completedText
        )}
      >
        {phase.label}
      </span>
    </div>
  );
});

export function SyncProgressPanel({ progress }: SyncProgressPanelProps) {
  // Determine which sync path we're on
  const isStateSyncPath =
    progress.phase === "downloading_state" ||
    progress.phase === "reconciling_utxos" ||
    progress.phase === "executing_to_tip";

  const phases = isStateSyncPath ? STATE_SYNC_PHASES : FULL_SYNC_PHASES;
  // The store's flag folds the node's chain-health verdict into the phase: a
  // caught-up node that restarts with nothing to fetch never leaves `idle`,
  // and reads synced here only once that verdict says it is keeping up.
  const isSynced = useBlockchainStore((s) => s.isSynced);
  const isIdle = progress.phase === "idle" && !isSynced;
  const isFailed = progress.phase === "failed";
  const isActive = !isSynced && !isIdle && !isFailed;

  const currentPhaseProgress = getPhaseProgress(progress.phase, progress);

  return (
    <Card variant="crystalline">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base font-heading tracking-wide">
            SYNC STATUS
          </CardTitle>
          <Badge
            variant={
              isSynced
                ? "synced"
                : isFailed
                ? "destructive"
                : isIdle
                ? "secondary"
                : "syncing"
            }
            diamond
            pulse={isActive}
          >
            {isSynced ? "SYNCED" : isFailed ? "FAILED" : isIdle ? "IDLE" : "SYNCING"}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Phase Timeline */}
        <div className="flex px-2">
          {phases.map((phase, index) => {
            const status = isSynced
              ? "completed"
              : getPhaseStatus(progress.phase, phase.id, phases);
            const nextPhase = phases[index + 1];
            const nextStatus = nextPhase
              ? isSynced
                ? "completed"
                : getPhaseStatus(progress.phase, nextPhase.id, phases)
              : "pending";
            return (
              <PhaseStep
                key={phase.id}
                phase={phase}
                status={status}
                isLast={index === phases.length - 1}
                nextPhaseCompleted={nextStatus === "completed"}
              />
            );
          })}
        </div>

        {/* Active Phase Detail */}
        {isActive && (
          <div className="mt-4 p-3 chamfered-sm bg-muted/50 space-y-3">
            {/* Phase label */}
            <div className="flex items-center justify-between">
              <span className="text-sm font-heading font-medium text-foreground">
                {SYNC_PHASE_LABEL[progress.phase]}
              </span>
              <span className="text-sm font-mono tabular-nums text-foreground-secondary">
                {currentPhaseProgress.toFixed(1)}%
              </span>
            </div>

            {/* Progress bar */}
            <Progress value={currentPhaseProgress} variant="info" />

            {/* Stats row */}
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono text-foreground-secondary">
                {syncPhaseDetail(progress)}
              </span>
              <div className="flex items-center gap-3">
                {progress.itemsPerSecond !== undefined && (
                  <span className="flex items-center gap-1 text-foreground-secondary">
                    <Zap className="h-3 w-3" />
                    <span className="font-mono">
                      {formatSpeed(progress.phase, progress.itemsPerSecond)}
                    </span>
                  </span>
                )}
                {progress.estimatedSecondsRemaining !== undefined && (
                  <span className="flex items-center gap-1 text-foreground-secondary">
                    <Clock className="h-3 w-3" />
                    <span className="font-mono">
                      {formatEta(progress.estimatedSecondsRemaining)}
                    </span>
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Synced state */}
        {isSynced && (
          <div className="mt-2 p-3 chamfered-sm bg-success/10 flex items-center justify-center">
            <Check className="h-4 w-4 text-success mr-2" />
            <span className="text-sm font-heading text-success">
              {progress.phase === "synced"
                ? "Blockchain fully synchronized"
                : "Chain is current with connected peers"}
            </span>
          </div>
        )}

        {/* Idle state — sync has not begun */}
        {isIdle && (
          <div className="mt-2 p-3 chamfered-sm bg-muted flex items-center justify-center">
            <span className="text-sm font-heading text-foreground-secondary">
              Waiting for peers to begin synchronization
            </span>
          </div>
        )}

        {/* Failed state */}
        {isFailed && (
          <div className="mt-2 p-3 chamfered-sm bg-destructive/10 space-y-2">
            <div className="flex items-center">
              <AlertCircle className="h-4 w-4 text-destructive mr-2" />
              <span className="text-sm font-heading text-destructive">
                Sync failed
              </span>
            </div>
            {progress.failureReason && (
              <p className="text-xs text-destructive/80 font-mono">
                {progress.failureReason}
              </p>
            )}
          </div>
        )}

        {/* Footer stats */}
        <div className="flex items-center justify-between pt-2 border-t border-border/50 text-xs text-foreground-muted">
          {progress.syncPeer && (
            <span className="flex items-center gap-1">
              <Users className="h-3 w-3" />
              <span className="font-mono">
                {progress.syncPeer.slice(0, 12)}...
              </span>
            </span>
          )}
          {progress.startedAt && (
            <span className="flex items-center gap-1">
              <Clock className="h-3 w-3" />
              <span className="font-mono">
                Started {formatTimeAgo(progress.startedAt)}
              </span>
            </span>
          )}
          {!progress.syncPeer && !progress.startedAt && (
            <span className="font-mono">
              Overall: {isSynced ? "100" : progress.progressPercent.toFixed(1)}%
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export default SyncProgressPanel;
