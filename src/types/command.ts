import type { AppError } from "@/types/bindings/AppError";

export type CommandError = AppError | { kind: "Invoke"; message: string };

declare module "@tanstack/react-query" {
  interface Register {
    defaultError: CommandError;
  }
}

export type FakeHandler = (request: never) => unknown;

export type FakeBackend = {
  handle(command: string, args: unknown): Promise<unknown>;
  set(command: string, answer: unknown): FakeBackend;
  on(command: string, handler: FakeHandler): FakeBackend;
  fail(command: string, error: unknown): FakeBackend;
  failOnce(command: string, error: unknown): FakeBackend;
  hold(command: string): () => void;
  get(command: string): unknown;
};
