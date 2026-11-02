"use client";

import { useEffect } from "react";
import { useStoredFlag } from "@/hooks/use-stored-flag";

export const ORIGINAL_THEME_KEY = "classroom-original-theme-v1";

export function ThemeController() {
  const [original] = useStoredFlag(ORIGINAL_THEME_KEY);
  useEffect(() => {
    document.documentElement.dataset.theme = original ? "original" : "classroom-lab";
  }, [original]);
  return null;
}
