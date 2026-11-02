import type { ClassroomSnapshot } from "@/lib/classroom-types";

type RunwaySnapshot = Readonly<{
  hasPlaybackBegun: boolean;
  playback: Pick<ClassroomSnapshot["playback"], "kind">;
  production: Pick<ClassroomSnapshot["production"], "kind">;
  policy: Pick<ClassroomSnapshot["policy"], "startupRunwayScenes">;
  lesson: Readonly<{ targetSceneCount: number }> | null;
  scenes: readonly Pick<ClassroomSnapshot["scenes"][number], "kind">[];
}>;

export function playbackRunway(snapshot: RunwaySnapshot | null, startupScenes: number): number {
  if (!snapshot) return startupScenes;
  // Refill after a real provider underrun instead of playing each isolated arrival immediately.
  const nominal = snapshot.hasPlaybackBegun && snapshot.playback.kind !== "buffering"
    ? 0
    : Math.min(snapshot.policy.startupRunwayScenes, snapshot.lesson?.targetSceneCount ?? Infinity);
  if (snapshot.production.kind !== "draining") return nominal;
  const remaining = snapshot.scenes.filter((scene) => scene.kind === "generating" || scene.kind === "ready").length;
  return Math.min(nominal, remaining);
}
