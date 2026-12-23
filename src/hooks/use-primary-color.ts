import { useSyncExternalStore } from "react";
import type { ColorPreset } from "@/types/ui";

export const PRIMARY_COLORS: readonly ColorPreset[] = [
  { name: "Emerald", value: "#10b981" },
  { name: "Teal", value: "#14b8a6" },
  { name: "Sky", value: "#0ea5e9" },
  { name: "Blue", value: "#3b82f6" },
  { name: "Violet", value: "#8b5cf6" },
  { name: "Pink", value: "#ec4899" },
  { name: "Lime", value: "#84cc16" },
];
export const HEX_COLOR_ERROR = "Enter # and six digits or letters a to f, like #1a2b3c.";
const STORAGE_KEY = "zeni.primaryColor";
const listeners = new Set<() => void>();
let current = PRIMARY_COLORS[0].value;

export function parseHexColor(text: string): string | null {
  return /^#[0-9a-f]{6}$/i.test(text) ? text.toLowerCase() : null;
}

function loadPrimaryColor(): string {
  try {
    return parseHexColor(localStorage.getItem(STORAGE_KEY) ?? "") ?? PRIMARY_COLORS[0].value;
  } catch {
    return PRIMARY_COLORS[0].value;
  }
}

function apply(value: string) {
  current = value;
  document.documentElement.style.setProperty("--primary", value);
  listeners.forEach((listener) => listener());
}

export function setPrimaryColor(value: string) {
  apply(value);
  try {
    localStorage.setItem(STORAGE_KEY, value);
  } catch {
  }
}

export function initPrimaryColor() {
  apply(loadPrimaryColor());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePrimaryColor(): string {
  return useSyncExternalStore(subscribe, () => current);
}
