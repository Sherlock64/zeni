import type { PlanKind } from "@/types/bindings/PlanKind";
import type { AppError } from "@/types/bindings/AppError";
import type { LinkStatus } from "@/types/bindings/LinkStatus";
import type { ListTransferLinksRequest } from "@/types/bindings/ListTransferLinksRequest";
import type { TransferLinkRequest } from "@/types/bindings/TransferLinkRequest";
import type { TransferLinkRow } from "@/types/bindings/TransferLinkRow";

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

export type FakeTransferStatus = LinkStatus;

export type FakeTransfer = TransferLinkRow & { status: LinkStatus; outflowId: number; inflowId: number };

export type FakeTransferListRequest = ListTransferLinksRequest;

export type FakeTransferIdRequest = TransferLinkRequest;

export type FakeTransferRowsRequest = { outflowId: number; inflowId: number };

export type FakeSpending = { categoryId: number | null; cents: number; count?: number; owner?: string };

export type FakePlan = { owner: string; kind: PlanKind; amountCents: number };

export type FakeReal = { owner: string; savedCents: number; receivedCents: number };
