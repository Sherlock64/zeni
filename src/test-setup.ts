// Vitest setup: every UI test starts on a fresh fake backend (src/lib/fake-backend.ts) answering all commands.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { installFakeBackend } from "@/lib/fake-backend";
import type { FakeBackend } from "@/types/command";

/** This test's fake backend; change it with `set`, `on`, `fail` or `failOnce` before rendering. */
export let backend: FakeBackend;

/** A promise that never settles: `backend.on(command, never)` keeps a command loading. */
export const never = () => new Promise<never>(() => {});

/** Renders `ui` in a fresh query client that doesn't retry; returns the client. */
export function renderWithClient(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const result = render(createElement(QueryClientProvider, { client }, ui));
  return { client, ...result };
}

// Node-environment tests (scripts/) have no window to install into.
if (typeof window !== "undefined") {
  // jsdom lacks what Radix needs: ResizeObserver (radio groups, selects), scrollIntoView and pointer capture (selects).
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};

  beforeEach(() => {
    backend = installFakeBackend();
  });
}
