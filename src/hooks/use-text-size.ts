import { useSyncExternalStore } from "react";
import type { TextSize } from "@/types/ui";

export const TEXT_SIZES: readonly TextSize[] = [90, 100, 115, 130, 150];
const STORAGE_KEY = "zeni.textSize";
const listeners = new Set<() => void>();
let chosen: TextSize = 100;
let current: TextSize = 100;
let max: TextSize = 150;

function loadTextSize(): TextSize {
  try {
    const saved = Number(localStorage.getItem(STORAGE_KEY));
    return TEXT_SIZES.find((size) => size === saved) ?? 100;
  } catch {
    return 100;
  }
}

function apply() {
  max = window.innerWidth <= 1200 || window.innerHeight <= 720 ? 100 : 150;
  current = chosen > max ? max : chosen;
  document.documentElement.style.fontSize = current === 100 ? "" : `${current}%`;
  listeners.forEach((listener) => listener());
}

export function setTextSize(size: TextSize) {
  chosen = size;
  apply();
  try {
    localStorage.setItem(STORAGE_KEY, String(size));
  } catch {
  }
}

function step(by: number) {
  const index = TEXT_SIZES.indexOf(current) + by;
  const next = TEXT_SIZES[Math.min(Math.max(index, 0), TEXT_SIZES.length - 1)];
  if (next !== current && next <= max) setTextSize(next);
}

function onKeyDown(event: KeyboardEvent) {
  if (!event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.key === "=" || event.key === "+") step(1);
  else if (event.key === "-") step(-1);
  else if (event.key === "0") setTextSize(100);
  else return;
  event.preventDefault();
}

export function initTextSize() {
  chosen = loadTextSize();
  apply();
  window.removeEventListener("resize", apply);
  window.addEventListener("resize", apply);
  window.removeEventListener("keydown", onKeyDown);
  window.addEventListener("keydown", onKeyDown);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTextSize(): TextSize {
  return useSyncExternalStore(subscribe, () => current);
}

export function useMaxTextSize(): TextSize {
  return useSyncExternalStore(subscribe, () => max);
}
