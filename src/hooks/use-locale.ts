"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  LOCALE,
  LOCALE_STORAGE_KEY,
  getLocale,
  isLocale,
  setLocale,
  subscribeLocale,
  t,
  type Locale,
} from "@/lib/i18n";

function readStoredLocale(): Locale | null {
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : null;
  } catch {
    return null;
  }
}

/**
 * Subscribes the calling component to the runtime locale. Server render and first client render
 * both use the build-time default, so hydration matches; the stored preference is applied right
 * after mount and the component tree re-renders once.
 */
export function useLocale(): Locale {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, () => LOCALE);
  useEffect(() => {
    const stored = readStoredLocale();
    if (stored) setLocale(stored);
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = t("ui.brand");
  }, [locale]);
  return locale;
}

/** The user picked a language: apply it now and remember it for the next visit. */
export function chooseLocale(locale: Locale): void {
  setLocale(locale);
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Private mode or blocked storage: the choice still applies to this page.
  }
}
