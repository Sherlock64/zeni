// Vitest setup: every UI test starts on a fresh fake backend (src/lib/fake-backend.ts) answering all commands.
import { installFakeBackend } from "@/lib/fake-backend";
import type { FakeBackend } from "@/types/command";

/** This test's fake backend; change it with `set`, `on`, `fail` or `failOnce` before rendering. */
export let backend: FakeBackend;

// Node-environment tests (scripts/) have no window to install into.
if (typeof window !== "undefined") {
  beforeEach(() => {
    backend = installFakeBackend();
  });
}
