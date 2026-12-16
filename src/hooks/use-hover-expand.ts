import { useSyncExternalStore } from "react";

const STORAGE_KEY = "zeni.hoverExpand";
const listeners = new Set<() => void>();
let unsaved: boolean | null = null;

function hoverExpand(): boolean {
  if (unsaved !== null) return unsaved;
  try {
    return localStorage.getItem(STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function setHoverExpand(on: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, String(on));
    unsaved = null;
  } catch {
    unsaved = on;
  }
  listeners.forEach((listener) => listener());
}

export function useHoverExpand(): boolean {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, hoverExpand);
}
