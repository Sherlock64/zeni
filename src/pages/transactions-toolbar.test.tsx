import { screen, waitFor } from "@testing-library/react";
import { TransactionsPage } from "@/pages/transactions";
import type { Transaction } from "@/types/bindings/Transaction";
import { backend, renderWithClient } from "@/test-setup";

// Real ImportControls and CategorizeActions here (the page test mocks them), to check the one toolbar they share.
const row: Transaction = {
  id: 1,
  importId: 1,
  accountId: 1,
  accountName: "Checking",
  postedDate: "2026-10-31",
  amountCents: -1850,
  description: "CORNER COFFEE",
  memo: "Card purchase",
  transactionType: null,
  runningBalanceCents: null,
  nickname: null,
  categoryId: null,
  category: null,
  setBy: null,
  reviewed: false,
  note: null,
};

beforeEach(() => backend.set("list_transactions", { rows: [row], total: 1 }));

test("filters, import and categorize buttons share one left-aligned wrapping toolbar", async () => {
  renderWithClient(<TransactionsPage />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Categorize now" })).toBeTruthy());
  const names = ["Filters", "Import history", "Import file", "Categorize now", "Recategorize all"];
  const toolbar = screen.getByRole("button", { name: "Filters" }).parentElement!;
  for (const name of names) {
    expect(screen.getByRole("button", { name }).parentElement).toBe(toolbar);
  }
  expect(toolbar.classList.contains("flex-wrap")).toBe(true);
  expect(toolbar.classList.contains("justify-end")).toBe(false);
});
