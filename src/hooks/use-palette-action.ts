import { useEffect, useSyncExternalStore } from "react";
import type { PaletteAction } from "@/types/ui";

const listeners = new Set<() => void>();
let requested: PaletteAction | null = null;

export function requestPaletteAction(action: PaletteAction | null) {
  requested = action;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePaletteAction(action: PaletteAction, run: () => void, ready = true) {
  const pending = useSyncExternalStore(subscribe, () => requested);
  useEffect(() => {
    if (pending !== action || requested !== action || !ready) return;
    requestPaletteAction(null);
    setTimeout(run);
  });
}
