import { useSyncExternalStore } from "react";

export function savedSetting<T extends string | boolean | number>(storageKey: string, parse: (saved: string | null) => T) {
  const listeners = new Set<() => void>();
  let unsaved: T | null = null;

  function read(): T {
    if (unsaved !== null) return unsaved;
    try {
      return parse(localStorage.getItem(storageKey));
    } catch {
      return parse(null);
    }
  }

  function save(value: T) {
    try {
      localStorage.setItem(storageKey, String(value));
      unsaved = null;
    } catch {
      unsaved = value;
    }
    listeners.forEach((listener) => listener());
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return [save, () => useSyncExternalStore(subscribe, read)] as const;
}
