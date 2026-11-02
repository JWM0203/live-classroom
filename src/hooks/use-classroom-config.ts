"use client";

import { useEffect, useState } from "react";
import type { ClassroomConfigStatus } from "@/lib/classroom-contract";

export type ClassroomConfigState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; config: ClassroomConfigStatus }>
  | Readonly<{ kind: "error" }>;

function configOf(payload: unknown): ClassroomConfigStatus | null {
  if (typeof payload !== "object" || payload === null) return null;
  const config = (payload as { config?: unknown }).config;
  if (typeof config !== "object" || config === null) return null;
  const candidate = config as Partial<ClassroomConfigStatus>;
  if (typeof candidate.keyConfigured !== "boolean") return null;
  if (typeof candidate.liveDisabled !== "boolean") return null;
  if (typeof candidate.pricing !== "object" || candidate.pricing === null) return null;
  return config as ClassroomConfigStatus;
}

/**
 * `GET /api/classroom/config` — what both entrances need before a session exists: whether the key
 * is present, whether the live door is closed on this machine, and what a lesson costs. Read-only:
 * nothing here can change the server's mind, so a failure only degrades the copy, never the guard.
 */
export function useClassroomConfig(): ClassroomConfigState {
  const [state, setState] = useState<ClassroomConfigState>({ kind: "loading" });
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    fetch("/api/classroom/config", { cache: "no-store", signal: controller.signal })
      .then((response) => response.json())
      .then((payload: unknown) => {
        if (cancelled) return;
        const config = configOf(payload);
        setState(config ? { kind: "ready", config } : { kind: "error" });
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
  }, []);
  return state;
}
