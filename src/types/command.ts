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

export type FakeTransferStatus = "suggested" | "linked" | "unlinked" | "dismissed";

export type FakeTransferSide = { accountName: string; postedDate: string; description: string };

export type FakeTransfer = {
  id: number;
  status: FakeTransferStatus;
  outflowId: number;
  inflowId: number;
  amountCents: number;
  from: FakeTransferSide;
  to: FakeTransferSide;
};

export type FakeTransferListRequest = { status: FakeTransferStatus; page: number; pageSize: number };

export type FakeTransferIdRequest = { id: number };
