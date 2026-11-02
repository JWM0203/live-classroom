"use client";

import { useCallback, useSyncExternalStore } from "react";

type FlagStore = { value: boolean; loaded: boolean; listeners: Set<() => void> };

const stores = new Map<string, FlagStore>();

function storeFor(key: string): FlagStore {
  let store = stores.get(key);
  if (!store) {
    store = { value: false, loaded: false, listeners: new Set() };
    stores.set(key, store);
  }
  return store;
}

function readFlag(key: string): boolean {
  const store = storeFor(key);
  if (!store.loaded && typeof window !== "undefined") {
    try {
      store.value = window.localStorage.getItem(key) === "1";
    } catch {
      store.value = false;
    }
    store.loaded = true;
  }
  return store.value;
}

/**
 * A boolean UI preference remembered in localStorage. Server render and hydration see `false`;
 * React then re-renders once with the stored value (useSyncExternalStore handles that hand-off),
 * so there is no setState-in-effect and no hydration mismatch.
 */
export function useStoredFlag(key: string): [boolean, (value: boolean) => void] {
  const value = useSyncExternalStore(
    (listener) => {
      const store = storeFor(key);
      store.listeners.add(listener);
      return () => {
        store.listeners.delete(listener);
      };
    },
    () => readFlag(key),
    () => false,
  );
  const setValue = useCallback(
    (next: boolean) => {
      const store = storeFor(key);
      store.value = next;
      store.loaded = true;
      try {
        window.localStorage.setItem(key, next ? "1" : "0");
      } catch {
        // Storage may be blocked; the setting still applies to this page.
      }
      for (const listener of store.listeners) listener();
    },
    [key],
  );
  return [value, setValue];
}
