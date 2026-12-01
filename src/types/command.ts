import type { AppError } from "@/types/bindings/AppError";

/** An error from a command: a typed AppError from Rust, or an IPC failure that never reached Rust. */
export type CommandError = AppError | { kind: "Invoke"; message: string };

declare module "@tanstack/react-query" {
  interface Register {
    defaultError: CommandError;
  }
}

/** A fake backend command: gets the command's `request` and returns its answer, or throws its error. */
export type FakeHandler = (request: never) => unknown;

/** The fake backend (src/lib/fake-backend.ts) that UI tests and snapshots share. */
export type FakeBackend = {
  handle(command: string, args: unknown): Promise<unknown>;
  /** Sets what a command answers, also as the state its writes change, and drops its `on` or `fail`; for example `set("list_nicknames", [])`. */
  set(command: string, answer: unknown): FakeBackend;
  /** Replaces a command's handler for this test, for unusual states such as a request that never settles. */
  on(command: string, handler: FakeHandler): FakeBackend;
  /** Makes a command reject with `error` until changed. */
  fail(command: string, error: unknown): FakeBackend;
  /** Makes a command reject with `error` once, then answer as before. */
  failOnce(command: string, error: unknown): FakeBackend;
  /** Holds a command's answers until the returned release is called, to see the busy state; then it answers as usual. */
  hold(command: string): () => void;
  /** A command's current answer. */
  get(command: string): unknown;
};
