"use client";

import { CLASSROOM_CONFIG } from "@/lib/classroom-config";
import { t, type MessageKey } from "@/lib/i18n";
import type { ClassroomSnapshot } from "@/lib/classroom-types";

type StatusPanelProps = Readonly<{ snapshot: ClassroomSnapshot | null }>;

const PHASE_KEYS: Record<ClassroomSnapshot["phase"], MessageKey> = {
  idle: "phase.idle",
  preparing: "phase.preparing",
  priming: "phase.priming",
  live: "phase.live",
  buffering: "phase.buffering",
  draining: "phase.draining",
  complete: "phase.complete",
};

function ms(value: number | null): string {
  return value === null ? t("status.notAvailable") : `${(value / 1000).toFixed(1)} s`;
}

// Read-only view of what the server reports: production/playback phase, scene states, how many
// seconds of clips are decoded ahead of the playhead, and the local cost estimate. It never
// re-derives anything the runtime does not already expose.
export function StatusPanel({ snapshot }: StatusPanelProps) {
  if (!snapshot) return null;
  const counts = { generating: 0, ready: 0, playing: 0, played: 0 };
  for (const scene of snapshot.scenes) {
    if (scene.kind in counts) counts[scene.kind as keyof typeof counts] += 1;
  }
  const bufferedSeconds = snapshot.metrics.readyScenes * CLASSROOM_CONFIG.clipDurationSeconds;
  const rows: readonly [string, string][] = [
    [t("status.phase"), t(PHASE_KEYS[snapshot.phase])],
    [t("status.scenes"), t("status.sceneCounts", counts)],
    [t("status.buffer"), t("status.seconds", { n: bufferedSeconds })],
    [t("status.spend"), t("status.cents", { cents: snapshot.metrics.estimatedSpendCents })],
    [t("status.lastGeneration"), ms(snapshot.metrics.latestGenerationMs)],
    [t("status.averageDecode"), ms(snapshot.metrics.averageBrowserReadyMs)],
    [t("status.underruns"), String(snapshot.metrics.bufferUnderruns)],
  ];
  return (
    <aside aria-label={t("status.title")} className="status-panel">
      <h2 className="status-title">{t("status.title")}</h2>
      <dl className="status-list">
        {rows.map(([label, value]) => (
          <div className="status-row" key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}
