import { useSyncExternalStore } from "react";

const STORAGE_KEY = "zeni.commandPalette";
const listeners = new Set<() => void>();
let unsaved: boolean | null = null;

function commandPalette(): boolean {
  if (unsaved !== null) return unsaved;
  try {
    return localStorage.getItem(STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

export function setCommandPalette(on: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, String(on));
    unsaved = null;
  } catch {
    unsaved = on;
  }
  listeners.forEach((listener) => listener());
}

export function useCommandPalette(): boolean {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, commandPalette);
}
