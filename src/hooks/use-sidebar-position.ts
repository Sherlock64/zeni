import { useSyncExternalStore } from "react";
import type { SidebarPosition } from "@/types/ui";

const STORAGE_KEY = "zeni.sidebarPosition";
const listeners = new Set<() => void>();
let unsaved: SidebarPosition | null = null;

function sidebarPosition(): SidebarPosition {
  if (unsaved !== null) return unsaved;
  try {
    return localStorage.getItem(STORAGE_KEY) === "right" ? "right" : "left";
  } catch {
    return "left";
  }
}

export function setSidebarPosition(position: SidebarPosition) {
  try {
    localStorage.setItem(STORAGE_KEY, position);
    unsaved = null;
  } catch {
    unsaved = position;
  }
  listeners.forEach((listener) => listener());
}

export function useSidebarPosition(): SidebarPosition {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, sidebarPosition);
}
