"use client";

import { useEffect, useState } from "react";
import type { RecordingSummary } from "@/lib/classroom-contract";

export type RecordingsState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; recordings: readonly RecordingSummary[] }>
  | Readonly<{ kind: "error" }>;

// The library renders whatever the server lists, but a half-written entry must not blank the page:
// anything without the fields the card reads is dropped instead of rendered as `undefined`.
function isRecording(value: unknown): value is RecordingSummary {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<RecordingSummary>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.title === "string" &&
    typeof candidate.topic === "string" &&
    typeof candidate.thumbnailUrl === "string" &&
    typeof candidate.sceneCount === "number" &&
    typeof candidate.availableClips === "number" &&
    typeof candidate.clipSeconds === "number" &&
    (candidate.kind === "lesson" || candidate.kind === "partial" || candidate.kind === "clip") &&
    (candidate.language === "zh-CN" || candidate.language === "en")
  );
}

/** Loads the saved-lesson catalogue (`GET /api/recordings`) while the replay library is showing. */
export function useRecordings(enabled: boolean): RecordingsState {
  const [state, setState] = useState<RecordingsState>({ kind: "loading" });
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    fetch("/api/recordings", { cache: "no-store", signal: controller.signal })
      .then((response) => response.json())
      .then((payload: unknown) => {
        if (cancelled) return;
        const listed =
          typeof payload === "object" &&
          payload !== null &&
          Array.isArray((payload as { recordings?: unknown }).recordings)
            ? (payload as { recordings: readonly unknown[] }).recordings
            : null;
        if (!listed) {
          setState({ kind: "error" });
          return;
        }
        setState({ kind: "ready", recordings: listed.filter(isRecording) });
      })
      .catch(() => {
        if (!cancelled) setState({ kind: "error" });
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [enabled]);
  return state;
}
