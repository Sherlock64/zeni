import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { formatCents } from "@/lib/money";
import { TransactionsPage } from "@/pages/transactions";
import type { Account } from "@/types/bindings/Account";
import type { Category } from "@/types/bindings/Category";
import type { Transaction } from "@/types/bindings/Transaction";
import { invalidate } from "@/lib/query-keys";
import { backend, renderWithClient, settle } from "@/test-setup";
import type { TransactionPage } from "@/types/bindings/TransactionPage";

vi.mock("@/components/import-controls", () => ({ ImportControls: () => null }));
vi.mock("@/components/categorize-actions", () => ({ CategorizeActions: () => <p>Categorize actions</p> }));
beforeEach(() => {
  backend.set("list_categories", categories);
});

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
  linkedAccount: null,
  lineCount: 0,
  attachmentCount: 0,
  discrepancyCents: 0,
};
const category = (id: number, name: string): Category => ({
  id,
  name,
  description: "",
  kind: "spending",
  sortOrder: id,
  rowCount: 0,
  nicknameCount: 0,
  budgetMonthCount: 0,
  builtIn: false,
  cardPayment: false,
});
const categories = [category(4, "Groceries"), category(5, "Dining out")];
const renderPage = () => renderWithClient(<TransactionsPage />).client;
const rowsOf = (count: number, change: (index: number) => Partial<Transaction> = () => ({})) =>
  Array.from({ length: count }, (_, i) => ({
    ...row,
    id: count - i,
    description: `ROW ${i + 1}`,
    postedDate: new Date(Date.UTC(2026, 9, 31 - i)).toISOString().slice(0, 10),
    ...change(i),
  }));
const setRows = (rows: Transaction[]) => backend.set("list_transactions", { rows, total: rows.length });
const emptyState = () =>
  within(screen.getByRole("heading", { name: "No transactions match" }).closest<HTMLElement>('[data-slot="empty"]')!);
const pick = async (label: string, option: string | RegExp) => {
  fireEvent.click(await screen.findByRole("combobox", { name: label }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const combo = (label: string) => screen.getByRole("combobox", { name: label }).textContent;
const accounts: Account[] = [
  { id: 1, name: "Bills", kind: "savings", owner: "Zed", bankName: "Example Bank" },
  { id: 2, name: "Spare", kind: "checking", owner: "", bankName: "Example Bank" },
  { id: 3, name: "Daily", kind: "checking", owner: "Amy", bankName: "Example Bank" },
];
const setAccountRows = () => {
  backend.set("list_accounts", accounts);
  setRows(rowsOf(3, (i) => ({ accountId: accounts[i].id, accountName: accounts[i].name, amountCents: [-500, -900, -100][i] })));
};
const shown = () => screen.queryAllByText(/^ROW \d+$/).map((element) => element.textContent);

test("shows rows newest first with formatted amounts, hiding type and balance when absent", async () => {
  backend.set("list_transactions", {
    rows: [row, { ...row, id: 2, amountCents: 245000, description: "PAYROLL", memo: null }],
    total: 2,
  });
  renderPage();
  expect(screen.getByRole("status").textContent).toBe("Loading transactions…");
  expect(await screen.findByText("CORNER COFFEE")).toBeTruthy();
  expect(screen.getByText("-$18.50")).toBeTruthy();
  expect(screen.getByText("$2,450.00")).toBeTruthy();
  expect(screen.getAllByText("Oct 31, 2026")).toHaveLength(2);
  expect(screen.queryByRole("columnheader", { name: "Type" })).toBeNull();
  expect(screen.queryByRole("columnheader", { name: "Balance" })).toBeNull();
  expect(screen.getByRole("columnheader", { name: /Date/ }).getAttribute("aria-sort")).toBe("descending");
  expect(screen.getByText("2 transactions")).toBeTruthy();
  expect(screen.getByText("Page 1 of 1")).toBeTruthy();
});

test("shows type and running balance when a row has them", async () => {
  backend.set("list_transactions", {
    rows: [row, { ...row, id: 2, transactionType: "POS", runningBalanceCents: 123456 }],
    total: 2,
  });
  renderPage();
  expect(await screen.findByRole("columnheader", { name: "Type" })).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Balance" })).toBeTruthy();
  expect(screen.getByText("POS")).toBeTruthy();
  expect(screen.getByText("$1,234.56")).toBeTruthy();
});

test("sort headers reorder the rows and set aria-sort", async () => {
  setRows(rowsOf(3, (i) => ({ amountCents: [-500, 9000, -100][i], description: ["ROW 1", "ROW 2", "ROW 10"][i] })));
  renderPage();
  await waitFor(() => expect(shown()).toEqual(["ROW 1", "ROW 2", "ROW 10"]));
  fireEvent.click(screen.getByRole("button", { name: "Date" }));
  await waitFor(() => expect(shown()).toEqual(["ROW 10", "ROW 2", "ROW 1"]));
  expect(screen.getByRole("columnheader", { name: /Date/ }).getAttribute("aria-sort")).toBe("ascending");

  fireEvent.click(screen.getByRole("button", { name: "Amount" }));
  await waitFor(() => expect(shown()).toEqual(["ROW 2", "ROW 10", "ROW 1"]));
  expect(screen.getByRole("columnheader", { name: /Date/ }).hasAttribute("aria-sort")).toBe(false);
  expect(screen.getByRole("columnheader", { name: /Amount/ }).getAttribute("aria-sort")).toBe("descending");

  fireEvent.click(screen.getByRole("button", { name: "Description" }));
  await waitFor(() => expect(shown()).toEqual(["ROW 1", "ROW 10", "ROW 2"]));
});

test("the date range filters the rows, and search filters them once typing pauses", async () => {
  setRows(rowsOf(5, (i) => ({ memo: i === 2 || i === 3 ? "Coffee beans" : null })));
  renderPage();
  await waitFor(() => expect(shown()).toHaveLength(5));
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-10-28" } });
  fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-10-30" } });
  await waitFor(() => expect(shown()).toEqual(["ROW 2", "ROW 3", "ROW 4"]));

  vi.useFakeTimers();
  try {
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: " cof" } });
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: " coffee " } });
    await act(() => vi.advanceTimersByTimeAsync(299));
    expect(shown()).toEqual(["ROW 2", "ROW 3", "ROW 4"]);
    await act(() => vi.advanceTimersByTimeAsync(1));
    await act(() => vi.advanceTimersByTimeAsync(10));
  } finally {
    vi.useRealTimers();
  }
  await waitFor(() => expect(shown()).toEqual(["ROW 3", "ROW 4"]));
});

test("a backwards date range keeps the last good rows and flags the To field", async () => {
  setRows([row]);
  renderPage();
  await screen.findByText("CORNER COFFEE");
  const from = screen.getByLabelText("From") as HTMLInputElement;
  const to = screen.getByLabelText("To") as HTMLInputElement;
  fireEvent.change(to, { target: { value: "2026-10-31" } });

  fireEvent.change(from, { target: { value: "2026-11-05" } });
  const error = screen.getByText("To date must be on or after the From date");
  expect(to.getAttribute("aria-invalid")).toBe("true");
  expect(to.getAttribute("aria-describedby")).toBe(error.id);
  expect(from.value).toBe("2026-11-05");
  await settle();
  expect(screen.getByText("CORNER COFFEE")).toBeTruthy();

  fireEvent.change(to, { target: { value: "2026-11-30" } });
  expect(await screen.findByRole("heading", { name: "No transactions match" })).toBeTruthy();
  expect(screen.queryByText("To date must be on or after the From date")).toBeNull();
  expect(to.hasAttribute("aria-invalid")).toBe(false);
});

test("pages forward and back, keeping the previous page shown while loading", async () => {
  setRows(rowsOf(120));
  renderPage();
  expect(await screen.findByText("Page 1 of 3")).toBeTruthy();
  expect(screen.getByText("120 transactions")).toBeTruthy();
  expect(shown()[0]).toBe("ROW 1");
  const previous = screen.getByRole("button", { name: "Previous" });
  expect(previous.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(previous);
  await settle();
  expect(screen.getByText("Page 1 of 3")).toBeTruthy();

  const release = backend.hold("list_transactions");
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await settle();
  expect(shown()[0]).toBe("ROW 1");
  release();
  await waitFor(() => expect(shown()[0]).toBe("ROW 51"));
  expect(screen.getByText("Page 2 of 3")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("Page 3 of 3")).toBeTruthy();
  const next = screen.getByRole("button", { name: "Next" });
  await waitFor(() => expect(screen.getByRole("button", { name: "Previous" }).getAttribute("aria-disabled")).toBe("false"));
  expect(next.getAttribute("aria-disabled")).toBe("true");
  expect(shown()).toHaveLength(20);
  fireEvent.click(next);
  await settle();
  expect(screen.getByText("Page 3 of 3")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Previous" }));
  await waitFor(() => expect(shown()[0]).toBe("ROW 51"));
});

test("steps back to the last page when a refetch shrinks the total", async () => {
  setRows(rowsOf(57));
  const client = renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  expect(await screen.findByText("Page 2 of 2")).toBeTruthy();

  setRows(rowsOf(45));
  await act(() => invalidate(client, "import"));
  await waitFor(() => expect(shown()[0]).toBe("ROW 1"));
  expect(screen.getByText("Page 1 of 1")).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "No transactions match" })).toBeNull();
});

test("announces the result once the fetch settles", async () => {
  setRows(rowsOf(57));
  renderPage();
  const status = screen.getByRole("status");
  await waitFor(() => expect(status.textContent).toBe("57 transactions, page 1 of 2"));
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "2027-01-01" } });
  await waitFor(() => expect(status.textContent).toBe("No transactions match"));
  expect(screen.getByRole("status")).toBe(status);
});

test("shows the empty state with no transactions at all", async () => {
  backend.set("list_transactions", { rows: [], total: 0 });
  renderPage();
  expect(await screen.findByRole("heading", { level: 2, name: "No transactions yet" })).toBeTruthy();
  expect(screen.getByText("Import an OFX, QFX or CSV file to get started.")).toBeTruthy();
  expect(screen.queryByLabelText("Search")).toBeNull();
  expect(screen.queryByText("Categorize actions")).toBeNull();
});

test("shows a filtered empty state that clears the filters", async () => {
  setRows([row]);
  renderPage();
  await screen.findByText("CORNER COFFEE");
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "2027-01-01" } });
  expect(await screen.findByRole("heading", { name: "No transactions match" })).toBeTruthy();

  fireEvent.click(emptyState().getByRole("button", { name: "Clear filters" }));
  expect(await screen.findByText("CORNER COFFEE")).toBeTruthy();
  expect((screen.getByLabelText("From") as HTMLInputElement).value).toBe("");
});

test("shows a load error and retries", async () => {
  setRows([row]).failOnce("list_transactions", { kind: "Locked", message: "Zeni is locked" });
  renderPage();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't load transactions")).toBeTruthy();
  expect(within(alert).getByText("Locked")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("CORNER COFFEE")).toBeTruthy();
});

test("a nickname row is one line: bold nickname then the muted raw description, memo only in the tooltip", async () => {
  backend.set("list_transactions", {
    rows: [{ ...row, nickname: "Coffee" }, { ...row, id: 2, description: "PAYROLL", memo: null }],
    total: 2,
  });
  renderPage();
  const nickname = await screen.findByText("Coffee");
  expect(nickname.className).toContain("font-medium");
  const description = screen.getByText("CORNER COFFEE");
  expect(description.className).toContain("text-muted-foreground");
  expect(description.parentElement).toBe(nickname.parentElement);
  expect(nickname.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const memo = screen.getByText("Card purchase");
  expect(memo.className).toContain("sr-only");
  const plain = screen.getByText("PAYROLL");
  expect(plain.className).toContain("font-medium");
  expect(plain.className).not.toContain("text-muted-foreground");
  const tableRow = nickname.closest("tr")!;
  fireEvent.focus(tableRow);
  const tooltip = await screen.findByRole("tooltip");
  expect(tooltip.textContent).toContain("Memo: Card purchase");
  fireEvent.blur(tableRow);
  await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
});

test("a row without a nickname shows only the description, with its memo only in the tooltip and screen reader text", async () => {
  backend.set("list_transactions", { rows: [row], total: 1 });
  renderPage();
  const description = await screen.findByText("CORNER COFFEE");
  expect(description.className).toContain("font-medium");
  expect(description.className).not.toContain("text-muted-foreground");
  expect(description.closest("td")!.querySelector("span.text-muted-foreground")).toBeNull();
  expect(screen.getByText("Card purchase").className).toContain("sr-only");
  fireEvent.focus(description.closest("tr")!);
  expect((await screen.findByRole("tooltip")).textContent).toContain("Memo: Card purchase");
});

test("transaction rows are compact and highlight on hover and selection", async () => {
  backend.set("list_transactions", { rows: [row], total: 1 });
  renderPage();
  const tr = (await screen.findByText("CORNER COFFEE")).closest("tr")!;
  expect(tr.className).toContain("hover:bg-muted/30");
  expect(tr.querySelector("td")!.className).toContain("py-1");
});

test("a long description truncates to one line, with its full text and memo in a tooltip on focus", async () => {
  const description = "ATM WITHDRAWAL 5TH AVE AND MAIN STREET BRANCH 0042";
  backend.set("list_transactions", { rows: [{ ...row, description }], total: 1 });
  renderPage();
  const text = await screen.findByText(description);
  expect(text.className).toContain("truncate");
  const memo = screen.getByText("Card purchase");
  expect(memo.className).toContain("sr-only");
  expect(memo.className).not.toMatch(/(^|\s)hidden(\s|$)/);
  const tableRow = text.closest("tr")!;
  fireEvent.focus(tableRow);
  const tooltip = await screen.findByRole("tooltip");
  expect(tooltip.textContent).toBe(`Description: ${description}Memo: Card purchaseAccount: Checking`);
  fireEvent.blur(tableRow);
  await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
});

test("below lg the description tooltip also shows the row's category, balance and type", async () => {
  backend.set("list_transactions", {
    rows: [{ ...row, categoryId: 9, category: "Subscriptions", runningBalanceCents: 1027941, transactionType: "Debit" }],
    total: 1,
  });
  renderPage();
  fireEvent.focus((await screen.findByText("CORNER COFFEE")).closest("tr")!);
  const tooltip = await screen.findByRole("tooltip");
  expect(tooltip.textContent).toBe(
    `Description: CORNER COFFEEMemo: Card purchaseAccount: CheckingCategory: SubscriptionsBalance: ${formatCents(1027941)}Type: Debit`,
  );
});

test("below lg screen readers get the row's balance and type with its description or nickname", async () => {
  backend.set("list_transactions", {
    rows: [
      { ...row, runningBalanceCents: 1027941, transactionType: "Debit" },
      { ...row, id: 2, nickname: "Paycheck", description: "PAYROLL", memo: null, transactionType: "Credit" },
      { ...row, id: 3, description: "PLAIN" },
    ],
    total: 3,
  });
  renderPage();
  const hidden = (text: string) => screen.getByText(text, { exact: false, selector: "span.sr-only.lg\\:hidden" });
  expect((await screen.findByText("CORNER COFFEE")).closest("tr")!.textContent).toContain(
    `CORNER COFFEECard purchase, account Checking, balance ${formatCents(1027941)}, type Debit`,
  );
  expect(hidden(", type Credit").textContent).toBe(", account Checking, type Credit");
  expect(screen.getByText("PLAIN").closest("tr")!.querySelector("span.sr-only")!.textContent).toBe(", account Checking");
});

test("a row without category, balance or type leaves those lines out of the tooltip", async () => {
  backend.set("list_transactions", { rows: [row], total: 1 });
  renderPage();
  fireEvent.focus((await screen.findByText("CORNER COFFEE")).closest("tr")!);
  const tooltip = await screen.findByRole("tooltip");
  expect(tooltip.textContent).toBe("Description: CORNER COFFEEMemo: Card purchaseAccount: Checking");
});

test("the search placeholder mentions nicknames and notes", async () => {
  backend.set("list_transactions", { rows: [row], total: 1 });
  renderPage();
  expect((await screen.findByLabelText("Search")).getAttribute("placeholder")).toBe(
    "Search nickname, description, memo or note",
  );
});

test("right-clicking a row offers Rename it, which opens the rename dialog and returns focus to the row", async () => {
  backend.set("list_transactions", { rows: [row, { ...row, id: 2, description: "PAYROLL", memo: null }], total: 2 });
  backend.set("list_nicknames", []);
  renderPage();
  const tableRow = (await screen.findByText("CORNER COFFEE")).closest("tr")!;
  expect(tableRow.tabIndex).toBe(0);
  const hint = document.getElementById(tableRow.getAttribute("aria-describedby")!);
  expect(hint?.textContent).toBe("Press Shift+F10 or the menu key for actions.");
  expect(screen.getByText("PAYROLL").closest("tr")!.getAttribute("aria-describedby")).toBe(hint!.id);
  expect(screen.getAllByText("Press Shift+F10 or the menu key for actions.")).toHaveLength(1);

  fireEvent.contextMenu(tableRow);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Rename it" }));
  const dialog = await screen.findByRole("dialog", { name: "What's its nickname?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Match options" }));
  expect((within(dialog).getByLabelText("Pattern") as HTMLInputElement).value).toBe("CORNER COFFEE");

  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(tableRow));
});

test("the Category column shows the category, who set it, unreviewed model rows and the note", async () => {
  backend.set("list_transactions", {
    rows: [
      { ...row, categoryId: 5, category: "Dining out", setBy: "model", reviewed: false },
      { ...row, id: 2, description: "FRESH MART", categoryId: 4, category: "Groceries", setBy: "model", reviewed: true },
      { ...row, id: 3, description: "PAYROLL", categoryId: 4, category: "Groceries", setBy: "nickname", reviewed: true },
      { ...row, id: 4, description: "ATM", categoryId: 4, category: "Groceries", setBy: "user", reviewed: true, note: "Market cash" },
      { ...row, id: 5, description: "INTEREST" },
    ],
    total: 5,
  });
  renderPage();
  expect(await screen.findByRole("columnheader", { name: "Category" })).toBeTruthy();
  const cell = (text: string) => within(screen.getByText(text).closest("tr")!);
  expect(screen.getByText("Categorize actions")).toBeTruthy();
  const unreviewed = cell("CORNER COFFEE").getByRole("button", { name: "Dining out, set by Model, Needs review" });
  expect(unreviewed.querySelector(".rounded-full")).toBeNull();
  const pill = within(unreviewed).getByText("Dining out").closest("[data-slot='category-pill']")!;
  expect(pill.className).toContain("border-dashed");
  expect(pill.className).toContain("border-warning");
  fireEvent.pointerMove(pill);
  expect((await screen.findAllByText("Needs review")).length).toBeGreaterThan(0);
  expect(cell("FRESH MART").getByRole("button").querySelector(".rounded-full")).toBeNull();
  expect(cell("FRESH MART").getByRole("button", { name: "Groceries, set by Model" })).toBeTruthy();
  expect(cell("PAYROLL").getByRole("button", { name: "Groceries, set by Nickname" })).toBeTruthy();
  expect(cell("ATM").getByRole("button", { name: "Groceries, set by You" })).toBeTruthy();
  const uncategorized = cell("INTEREST").getByRole("button", { name: "Uncategorized" });
  expect(uncategorized.querySelector(".text-muted-foreground")?.textContent).toBe("Uncategorized");
  expect(cell("ATM").getByText("Note: Market cash")).toBeTruthy();
  expect(cell("INTEREST").queryByText(/^Note:/)).toBeNull();
});

test("the category filter picks a category, Uncategorized or all, from the first page", async () => {
  const categoryOf = (i: number) => [{ categoryId: 4, category: "Groceries" }, { categoryId: 5, category: "Dining out" }, {}][i % 3];
  setRows(rowsOf(120, categoryOf));
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  expect(await screen.findByText("Page 2 of 3")).toBeTruthy();
  const filter = screen.getByRole("combobox", { name: "Category" });
  expect(filter.textContent).toBe("All categories");

  const pick = async (name: string) => {
    fireEvent.click(screen.getByRole("combobox", { name: "Category" }));
    fireEvent.click(await screen.findByRole("option", { name }));
  };
  await pick("Uncategorized");
  expect(await screen.findByText("40 transactions")).toBeTruthy();
  expect(shown()[0]).toBe("ROW 3");
  expect(screen.getByText("Page 1 of 1")).toBeTruthy();
  await pick("Groceries");
  await waitFor(() => expect(shown()[0]).toBe("ROW 1"));
  expect(shown()[1]).toBe("ROW 4");
  await pick("All categories");
  expect(await screen.findByText("120 transactions")).toBeTruthy();
});

test("Clear filters also clears the category filter", async () => {
  setRows([{ ...row, categoryId: 4, category: "Groceries" }]);
  renderPage();
  fireEvent.click(await screen.findByRole("combobox", { name: "Category" }));
  fireEvent.click(await screen.findByRole("option", { name: "Uncategorized" }));
  await screen.findByRole("heading", { name: "No transactions match" });
  fireEvent.click(emptyState().getByRole("button", { name: "Clear filters" }));
  expect(await screen.findByText("CORNER COFFEE")).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "Category" }).textContent).toBe("All categories");
});

test("the Category cell opens the Categorize dialog; saving shows You and returns focus to the cell", async () => {
  setRows([{ ...row, categoryId: 5, category: "Dining out", setBy: "model" }]);
  renderPage();
  const button = await screen.findByRole("button", { name: /^Dining out/ });
  fireEvent.click(button);
  const dialog = await screen.findByRole("dialog", { name: "Categorize" });
  expect((await within(dialog).findByRole("combobox", { name: "Category" })).textContent).toBe("Dining out");

  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(await screen.findByRole("button", { name: "Dining out, set by You" })).toBeTruthy();
  await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Dining out, set by You"));
});

test("right-click Categorize… opens the dialog and Cancel returns focus to the row", async () => {
  backend.set("list_transactions", { rows: [row], total: 1 });
  renderPage();
  const tableRow = (await screen.findByText("CORNER COFFEE")).closest("tr")!;
  fireEvent.contextMenu(tableRow);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Categorize…" }));
  const dialog = await screen.findByRole("dialog", { name: "Categorize" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(tableRow));
  expect((backend.get("list_transactions") as TransactionPage).rows[0]).toEqual(row);
});

test("filters_button_opens_panel_in_dialog_and_hide_toggle_hides_sidebar", async () => {
  setRows(rowsOf(3));
  renderPage();
  await waitFor(() => expect(shown()).toHaveLength(3));
  fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  const dialog = within(await screen.findByRole("dialog"));
  for (const label of ["From", "To", "Search"]) expect(dialog.getByLabelText(label)).toBeTruthy();
  for (const name of ["Category", "Account name", "Account type", "Owner", "Sort by"]) {
    expect(await dialog.findByRole("combobox", { name })).toBeTruthy();
  }
  expect(dialog.getByRole("button", { name: "Clear filters" })).toBeTruthy();
  fireEvent.change(dialog.getByLabelText("From"), { target: { value: "2026-10-30" } });
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(shown()).toEqual(["ROW 1", "ROW 2"]));

  expect(screen.getByLabelText("From").closest("aside")!.className).toContain("xl:block");
  fireEvent.click(screen.getByRole("button", { name: "Hide filters" }));
  expect(screen.queryByLabelText("From")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show filters (1)" }));
  expect((screen.getByLabelText("From") as HTMLInputElement).value).toBe("2026-10-30");
});

const button = (name: string) => screen.queryByRole("button", { name });

test("with no filter set the filter buttons show no count", async () => {
  setRows(rowsOf(3));
  renderPage();
  await waitFor(() => expect(shown()).toHaveLength(3));
  fireEvent.click(screen.getByRole("button", { name: "Amount" }));
  expect(button("Filters")!.textContent).toBe("Filters");
  fireEvent.click(screen.getByRole("button", { name: "Hide filters" }));
  expect(button("Show filters")!.textContent).toBe("Show filters");
});

test("filters the page starts with are counted, except on Hide filters", async () => {
  setRows(rowsOf(3));
  renderWithClient(<TransactionsPage search={{ from: "2026-10-01", to: "2026-10-31", uncategorized: true }} />);
  await waitFor(() => expect(shown()).toHaveLength(3));
  expect(button("Filters (3)")!.textContent).toBe("Filters (3)");
  expect(button("Hide filters")!.textContent).toBe("Hide filters");
  fireEvent.click(screen.getByRole("button", { name: "Hide filters" }));
  expect(button("Show filters (3)")!.textContent).toBe("Show filters (3)");
});

test("each filter set by hand counts once, and Clear filters removes the count", async () => {
  setAccountRows();
  renderPage();
  await waitFor(() => expect(shown()).toHaveLength(3));
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-10-01" } });
  await waitFor(() => expect(button("Filters (1)")).toBeTruthy());
  fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-10-31" } });
  await waitFor(() => expect(button("Filters (2)")).toBeTruthy());
  fireEvent.change(screen.getByLabelText("Search"), { target: { value: "ROW" } });
  await waitFor(() => expect(button("Filters (3)")).toBeTruthy());
  await pick("Category", "Uncategorized");
  await waitFor(() => expect(button("Filters (4)")).toBeTruthy());
  await pick("Account name", "Bills");
  await waitFor(() => expect(button("Filters (5)")).toBeTruthy());
  await pick("Account type", /savings/i);
  await waitFor(() => expect(button("Filters (6)")).toBeTruthy());
  await pick("Owner", "Zed");
  await waitFor(() => expect(button("Filters (7)")).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  await waitFor(() => expect(button("Filters")).toBeTruthy());
});

const setDate = (label: "From" | "To", value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

test("a From date refused for being later than To is not counted", async () => {
  setRows(rowsOf(3));
  renderPage();
  await waitFor(() => expect(shown()).toHaveLength(3));
  setDate("To", "2026-10-31");
  setDate("From", "2026-11-05");
  expect(screen.getByText("To date must be on or after the From date")).toBeTruthy();
  expect(button("Filters (1)")?.textContent).toBe("Filters (1)");
  fireEvent.click(screen.getByRole("button", { name: "Hide filters" }));
  expect(button("Show filters (1)")?.textContent).toBe("Show filters (1)");
});

test("a To date refused for being earlier than From is not counted", async () => {
  setRows(rowsOf(3));
  renderPage();
  await waitFor(() => expect(shown()).toHaveLength(3));
  setDate("From", "2026-10-01");
  setDate("To", "2026-09-30");
  expect(screen.getByText("To date must be on or after the From date")).toBeTruthy();
  expect(button("Filters (1)")?.textContent).toBe("Filters (1)");
  fireEvent.click(screen.getByRole("button", { name: "Hide filters" }));
  expect(button("Show filters (1)")?.textContent).toBe("Show filters (1)");
});

test("both dates stay counted when a change to one of them is refused", async () => {
  setRows(rowsOf(3));
  renderPage();
  await waitFor(() => expect(shown()).toHaveLength(3));
  setDate("From", "2026-10-01");
  setDate("To", "2026-10-31");
  setDate("From", "2026-11-05");
  expect(screen.getByText("To date must be on or after the From date")).toBeTruthy();
  expect(button("Filters (2)")?.textContent).toBe("Filters (2)");
  fireEvent.click(screen.getByRole("button", { name: "Hide filters" }));
  expect(button("Show filters (2)")?.textContent).toBe("Show filters (2)");
});

test("no_owner_is_offered_only_while_an_account_has_no_owner", async () => {
  setAccountRows();
  backend.set("list_accounts", (backend.get("list_accounts") as Account[]).filter((account) => account.owner));
  renderPage();
  await waitFor(() => expect(shown()).toHaveLength(3));
  fireEvent.keyDown(await screen.findByRole("combobox", { name: "Owner" }), { key: "ArrowDown" });
  expect((await screen.findAllByRole("option")).map((option) => option.textContent)).toEqual(["All owners", "Amy", "Zed"]);
});

test("filtering_by_account_type_and_owner_shows_matching_rows", async () => {
  setAccountRows();
  renderPage();
  await waitFor(() => expect(shown()).toHaveLength(3));
  for (const label of ["Account name", "Account type", "Owner"]) {
    expect((await screen.findByRole("combobox", { name: label })).textContent).toMatch(/^All/);
  }

  await pick("Account name", "Spare");
  await waitFor(() => expect(shown()).toEqual(["ROW 2"]));
  await pick("Account name", /^All/);
  await waitFor(() => expect(shown()).toHaveLength(3));

  await pick("Account type", "Checking");
  await waitFor(() => expect(shown()).toEqual(["ROW 2", "ROW 3"]));
  await pick("Owner", "Amy");
  await waitFor(() => expect(shown()).toEqual(["ROW 3"]));
  await pick("Owner", "No owner");
  await waitFor(() => expect(shown()).toEqual(["ROW 2"]));
  await pick("Account type", "Savings");
  expect(await screen.findByRole("heading", { name: "No transactions match" })).toBeTruthy();
  await pick("Account type", /^All/);
  await pick("Owner", /^All/);
  await waitFor(() => expect(shown()).toHaveLength(3));
});

test("sort_by_select_orders_rows_and_header_sort_still_works", async () => {
  setAccountRows();
  renderPage();
  await waitFor(() => expect(shown()).toHaveLength(3));
  expect(combo("Sort by")).toBe("Date");

  await pick("Sort by", "Account name");
  await waitFor(() => expect(shown()).toEqual(["ROW 1", "ROW 3", "ROW 2"]));
  await pick("Sort by", "Account type");
  await waitFor(() => expect(shown()).toEqual(["ROW 2", "ROW 3", "ROW 1"]));
  await pick("Sort by", "Owner");
  await waitFor(() => expect(shown()).toEqual(["ROW 2", "ROW 3", "ROW 1"]));
  expect(screen.getByRole("columnheader", { name: /Date/ }).hasAttribute("aria-sort")).toBe(false);
  await pick("Sort by", "Amount");
  await waitFor(() => expect(shown()).toEqual(["ROW 3", "ROW 1", "ROW 2"]));

  fireEvent.click(screen.getByRole("button", { name: "Date" }));
  await waitFor(() => expect(shown()).toEqual(["ROW 1", "ROW 2", "ROW 3"]));
  expect(screen.getByRole("columnheader", { name: /Date/ }).getAttribute("aria-sort")).toBe("descending");
  expect(combo("Sort by")).toBe("Date");
});

test("clear_filters_resets_every_filter_and_the_sort", async () => {
  setAccountRows();
  renderPage();
  await waitFor(() => expect(shown()).toHaveLength(3));
  await pick("Sort by", "Account name");
  await pick("Account name", "Daily");
  await pick("Account type", "Checking");
  await pick("Owner", "Amy");
  await pick("Category", "Uncategorized");
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-10-01" } });
  fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-10-31" } });
  fireEvent.change(screen.getByLabelText("Search"), { target: { value: "row" } });
  await waitFor(() => expect(shown()).toEqual(["ROW 3"]));

  const panel = within(screen.getByLabelText("From").closest("aside")!);
  fireEvent.click(panel.getByRole("button", { name: "Clear filters" }));
  await waitFor(() => expect(shown()).toEqual(["ROW 1", "ROW 2", "ROW 3"]));
  for (const label of ["From", "To", "Search"]) expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe("");
  for (const label of ["Category", "Account name", "Account type", "Owner"]) expect(combo(label)).toMatch(/^All/);
  expect(combo("Sort by")).toBe("Date");
  expect(screen.getByRole("columnheader", { name: /Date/ }).getAttribute("aria-sort")).toBe("descending");
});

test("shows_account_column_with_one_account", async () => {
  backend.set("list_accounts", [accounts[0]]);
  setRows([{ ...row, accountName: "Bills" }]);
  renderPage();
  const tableRow = (await screen.findByText("CORNER COFFEE")).closest("tr")!;
  const headers = screen.getAllByRole("columnheader");
  const column = headers.findIndex((header) => header.textContent === "Account");
  expect(column).toBeGreaterThan(-1);
  expect(within(headers[column]).queryByRole("button")).toBeNull();
  expect(within(tableRow).getAllByRole("cell")[column].textContent).toBe("Bills");
});

test("description_account_and_category_stay_truncated_at_every_width", async () => {
  setRows([{ ...row, category: "Groceries" }]);
  renderPage();

  const description = (await screen.findByText(row.description)).closest("td")!;
  const account = screen.getByRole("cell", { name: row.accountName });
  const category = screen.getByText("Groceries", { selector: "button span" });
  expect(description.className).toMatch(/(^|\s)max-w-0(\s|$)/);
  expect(account.className).toMatch(/(^|\s)truncate(\s|$)/);
  expect(category.className).toMatch(/(^|\s)truncate(\s|$)/);
  for (const element of [description, account, category]) expect(element.className).not.toContain("max-w-none");
});

test("category_cell_shrinks_inside_the_table_at_the_narrowest_width", async () => {
  setRows([{ ...row, category: "Groceries", setBy: "model", reviewed: false }]);
  renderPage();
  const wrapper = (await screen.findByText("Groceries", { selector: "button span" })).closest("button")!.parentElement!;
  expect(wrapper.className).toMatch(/(^|\s)min-w-0(\s|$)/);
  expect(wrapper.closest("td")!.className).toMatch(/(^|\s)max-w-(0|\d+)(\s|$)/);
});

test("category_label_has_its_full_text_as_title_even_when_uncategorized", async () => {
  setRows([{ ...row, categoryId: null, category: null }]);
  renderPage();
  const label = (await screen.findByText("Uncategorized", { selector: "button span" })) as HTMLElement;
  expect(label.getAttribute("title")).toBe("Uncategorized");
});

test("row_tooltip_wraps_long_unbroken_description_and_memo", async () => {
  const description = "X".repeat(200);
  const memo = "Y".repeat(200);
  setRows([{ ...row, description, memo }]);
  renderPage();
  fireEvent.focus((await screen.findByText(description)).closest("tr")!);
  const tooltip = await screen.findByRole("tooltip");
  expect(tooltip.className).toMatch(/(^|\s)(wrap-anywhere|break-all)(\s|$)/);
  expect(tooltip.className).toMatch(/(^|\s)max-w-/);
});

test("sort_header_buttons_do_not_overhang_the_header_cell_padding", async () => {
  setRows([row]);
  renderPage();
  await screen.findByText(row.description);
  for (const name of ["Date", "Description", "Amount"]) {
    const button = screen.getByRole("button", { name });
    expect(button.className).toMatch(/(^|\s)-mx-2(\s|$)/);
    expect(button.className).not.toContain("-mx-2.5");
  }
});

test("a linked row shows a chain badge naming the other account instead of the set-by badge", async () => {
  backend.set("list_transactions", {
    rows: [{ ...row, categoryId: 9, category: "Account transfer", setBy: "transfer", reviewed: true, linkedAccount: "Savings" }],
    total: 1,
  });
  renderPage();
  const cell = within((await screen.findByText("CORNER COFFEE")).closest("tr")!);
  expect(cell.getByText("Linked to Savings")).toBeTruthy();
  expect(cell.getByRole("button", { name: /Account transfer.*Linked to Savings/ }).querySelector("svg.lucide-link")).not.toBeNull();
  expect(cell.queryByText("Transfer")).toBeNull();
  expect(cell.queryByText("You")).toBeNull();
});

test("the category filter still offers Account transfer", async () => {
  backend.set("list_categories", [...categories, { ...category(9, "Account transfer"), kind: "transfer", builtIn: true }]);
  backend.set("list_transactions", { rows: [row], total: 1 });
  renderPage();
  await screen.findByText("CORNER COFFEE");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Category" }), { key: "ArrowDown" });
  expect(within(screen.getByRole("listbox")).getByRole("option", { name: "Account transfer" })).toBeTruthy();
});

test("the description tooltip uses popover colours", async () => {
  backend.set("list_transactions", { rows: [{ ...row, nickname: "Coffee" }], total: 1 });
  renderPage();
  const tableRow = (await screen.findByText("Coffee")).closest("tr")!;
  fireEvent.focus(tableRow);
  await screen.findByRole("tooltip");
  const classes = document.querySelector('[data-slot="tooltip-content"]')!.className.split(/\s+/);
  expect(classes).toEqual(expect.arrayContaining(["bg-popover", "text-popover-foreground", "border"]));
  expect(classes).not.toContain("bg-foreground");
});

const trOf = (text: string) => screen.getByText(text).closest("tr")!;
const descriptionCell = (text: string) => within(screen.getByText(text).closest("td")!);
const expanded = (text: string) => trOf(text).getAttribute("aria-expanded");
const useLines = (stored: { name: string; amountCents: number; categoryId: number | null }[] = []) => {
  const saves: unknown[] = [];
  backend.on("list_transaction_lines", () => stored);
  backend.on("save_transaction_lines", (request: unknown) => (saves.push(request), null));
  return saves;
};
const menuFor = async (text: string) => {
  fireEvent.contextMenu(trOf(text));
  return screen.findByRole("menu");
};

test("clicking a row opens it below and clicking again closes it", async () => {
  useLines();
  setRows(rowsOf(2));
  renderPage();
  await screen.findByText("ROW 1");
  expect(expanded("ROW 1")).toBe("false");

  fireEvent.click(screen.getByText("ROW 1"));
  expect(await screen.findByText("Not split")).toBeTruthy();
  expect(expanded("ROW 1")).toBe("true");
  const detail = screen.getByText("Not split").closest("tr")!;
  expect(detail.previousElementSibling).toBe(trOf("ROW 1"));
  expect(Number(detail.querySelector("td")!.getAttribute("colspan"))).toBeGreaterThan(1);

  fireEvent.click(screen.getByText("ROW 2"));
  await waitFor(() => expect(expanded("ROW 2")).toBe("true"));
  expect(expanded("ROW 1")).toBe("false");
  expect(screen.getAllByText("Not split")).toHaveLength(1);

  fireEvent.click(screen.getByText("ROW 2"));
  await waitFor(() => expect(screen.queryByText("Not split")).toBeNull());
  expect(expanded("ROW 2")).toBe("false");
});

test("pressing Enter on a focused row toggles it, and keys inside the open row do not", async () => {
  useLines();
  setRows(rowsOf(1));
  renderPage();
  await screen.findByText("ROW 1");

  fireEvent.keyDown(screen.getByRole("button", { name: "Uncategorized" }), { key: "Enter" });
  expect(expanded("ROW 1")).toBe("false");

  fireEvent.keyDown(trOf("ROW 1"), { key: "Enter" });
  expect(await screen.findByText("Not split")).toBeTruthy();
  expect(expanded("ROW 1")).toBe("true");

  fireEvent.keyDown(screen.getByRole("button", { name: "Split into lines" }), { key: "Enter" });
  expect(expanded("ROW 1")).toBe("true");
  expect(screen.getByText("Not split")).toBeTruthy();

  fireEvent.keyDown(trOf("ROW 1"), { key: "Enter" });
  await waitFor(() => expect(screen.queryByText("Not split")).toBeNull());
  expect(expanded("ROW 1")).toBe("false");
});

test("clicking the category button still opens Categorize and does not open the row", async () => {
  useLines();
  setRows(rowsOf(1, () => ({ category: "Groceries", categoryId: 4, setBy: "user" })));
  renderPage();
  await screen.findByText("ROW 1");
  fireEvent.click(screen.getByRole("button", { name: "Groceries, set by You" }));
  expect(await screen.findByRole("dialog", { name: "Categorize" })).toBeTruthy();
  expect(expanded("ROW 1")).toBe("false");
  expect(screen.queryByText("Not split")).toBeNull();
});

test("the context menu shows Split… for an unsplit row and Show lines or Hide lines for a split one", async () => {
  useLines([{ name: "Milk", amountCents: 500, categoryId: null }]);
  setRows(rowsOf(2, (i) => ({ lineCount: i === 1 ? 1 : 0, discrepancyCents: i === 1 ? 1350 : 0 })));
  renderPage();
  await screen.findByText("ROW 1");

  let menu = within(await menuFor("ROW 1"));
  expect(menu.getByRole("menuitem", { name: "Rename it" })).toBeTruthy();
  expect(menu.getByRole("menuitem", { name: "Categorize…" })).toBeTruthy();
  expect(menu.getByRole("menuitem", { name: "Split…" })).toBeTruthy();
  expect(menu.queryByRole("menuitem", { name: /lines$/ })).toBeNull();
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

  menu = within(await menuFor("ROW 2"));
  expect(menu.queryByRole("menuitem", { name: "Split…" })).toBeNull();
  fireEvent.click(menu.getByRole("menuitem", { name: "Show lines" }));
  expect(await screen.findByLabelText("Line 1 name")).toBeTruthy();
  expect(expanded("ROW 2")).toBe("true");

  menu = within(await menuFor("ROW 2"));
  fireEvent.click(menu.getByRole("menuitem", { name: "Hide lines" }));
  await waitFor(() => expect(screen.queryByLabelText("Line 1 name")).toBeNull());
  expect(expanded("ROW 2")).toBe("false");
});

test("Split… opens the row ready to type the first line", async () => {
  useLines();
  setRows(rowsOf(1));
  renderPage();
  await screen.findByText("ROW 1");
  fireEvent.click(within(await menuFor("ROW 1")).getByRole("menuitem", { name: "Split…" }));
  expect(await screen.findByLabelText("Line 1 name")).toBeTruthy();
  expect(expanded("ROW 1")).toBe("true");
});

test("Split… on an unsplit row that is already open starts the editor", async () => {
  useLines();
  setRows(rowsOf(1));
  renderPage();
  await screen.findByText("ROW 1");
  fireEvent.click(screen.getByText("ROW 1"));
  expect(await screen.findByText("Not split")).toBeTruthy();
  fireEvent.click(within(await menuFor("ROW 1")).getByRole("menuitem", { name: "Split…" }));
  expect(await screen.findByLabelText("Line 1 name")).toBeTruthy();
});

test("a split row shows an \"n items\" chip after the description", async () => {
  useLines();
  setRows(rowsOf(3, (i) => ({ lineCount: [3, 1, 0][i] })));
  renderPage();
  await screen.findByText("ROW 1");
  expect(descriptionCell("ROW 1").getByText("3 items")).toBeTruthy();
  expect(descriptionCell("ROW 2").getByText("1 item")).toBeTruthy();
  expect(descriptionCell("ROW 3").queryByText(/\d+ items?$/)).toBeNull();
  const chip = descriptionCell("ROW 1").getByText("3 items");
  expect(chip.closest('[data-slot="badge"]')).not.toBeNull();
  expect(screen.getByText("ROW 1").compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("a row with a discrepancy shows the warning icon and signed amount, for example ⚠ $93.52 and ⚠ −$15.00", async () => {
  useLines();
  setRows(rowsOf(4, (i) => ({ lineCount: [2, 1, 2, 0][i], discrepancyCents: [9352, -1500, 0, 0][i] })));
  renderPage();
  await screen.findByText("ROW 1");
  const short = descriptionCell("ROW 1").getByText(/\$93\.52/);
  const over = descriptionCell("ROW 2").getByText(/-\$15\.00/);
  for (const element of [short, over]) expect(element.closest("[class*='text-warning']")).not.toBeNull();
  expect(short.textContent).toContain("⚠");
  expect(over.textContent).toContain("⚠");
  expect(descriptionCell("ROW 3").queryByText(/⚠|\$/)).toBeNull();
  expect(descriptionCell("ROW 4").queryByText(/⚠|\$/)).toBeNull();
});

test("Split… on a linked row shows the backend refusal", async () => {
  useLines();
  backend.on("save_transaction_lines", () => {
    throw { kind: "Validation", message: "This transaction is part of a linked transfer; unlink it first." };
  });
  setRows(rowsOf(1, () => ({ categoryId: 9, category: "Account transfer", setBy: "transfer", linkedAccount: "Savings" })));
  renderPage();
  await screen.findByText("ROW 1");
  fireEvent.click(within(await menuFor("ROW 1")).getByRole("menuitem", { name: "Split…" }));
  fireEvent.change(await screen.findByLabelText("Line 1 name"), { target: { value: "Part" } });
  fireEvent.change(screen.getByLabelText("Line 1 amount"), { target: { value: "1.00" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect((await screen.findByRole("alert")).textContent).toContain("unlink it first");
  expect(expanded("ROW 1")).toBe("true");
});

test("saving lines refreshes the row's chip and discrepancy", async () => {
  let stored: { name: string; amountCents: number; categoryId: number | null }[] = [];
  backend.on("list_transaction_lines", () => stored);
  backend.on("save_transaction_lines", (request: { transactionId: number; lines: { name: string; amount: string; categoryId: number | null }[] }) => {
    stored = request.lines.map((l) => ({ name: l.name, amountCents: Math.round(Number(l.amount) * 100), categoryId: l.categoryId }));
    const sum = stored.reduce((total, l) => total + l.amountCents, 0);
    const rows = (backend.get("list_transactions") as TransactionPage).rows.map((r) =>
      r.id === request.transactionId ? { ...r, lineCount: stored.length, discrepancyCents: stored.length ? Math.abs(r.amountCents) - sum : 0 } : r,
    );
    backend.set("list_transactions", { rows, total: rows.length });
    return null;
  });
  setRows([row]);
  renderPage();
  await screen.findByText("CORNER COFFEE");
  expect(descriptionCell("CORNER COFFEE").queryByText(/item/)).toBeNull();

  fireEvent.click(screen.getByText("CORNER COFFEE"));
  fireEvent.click(await screen.findByRole("button", { name: "Split into lines" }));
  fireEvent.change(screen.getByLabelText("Line 1 name"), { target: { value: "Milk" } });
  fireEvent.change(screen.getByLabelText("Line 1 amount"), { target: { value: "4.99" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));

  await waitFor(() => expect(descriptionCell("CORNER COFFEE").getByText("1 item")).toBeTruthy());
  expect(descriptionCell("CORNER COFFEE").getByText(/\$13\.51/)).toBeTruthy();
});

test("an open row closes when the sort or a filter changes", async () => {
  useLines();
  setRows(rowsOf(2));
  renderPage();
  await screen.findByText("ROW 1");

  fireEvent.click(screen.getByText("ROW 1"));
  await screen.findByText("Not split");
  fireEvent.click(screen.getByRole("button", { name: "Amount" }));
  await waitFor(() => expect(screen.queryByText("Not split")).toBeNull());
  expect(expanded("ROW 1")).toBe("false");

  fireEvent.click(screen.getByText("ROW 1"));
  await screen.findByText("Not split");
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-01-01" } });
  await waitFor(() => expect(screen.queryByText("Not split")).toBeNull());
});

test("a row with attachments shows a paperclip with the fixed text Has attachments and no count", async () => {
  setRows(rowsOf(3, (i) => ({ attachmentCount: [2, 1, 0][i] })));
  renderPage();
  await screen.findByText("ROW 1");
  expect(descriptionCell("ROW 1").getByText("Has attachments")).toBeTruthy();
  expect(descriptionCell("ROW 2").getByText("Has attachments")).toBeTruthy();
  expect(descriptionCell("ROW 3").queryByText(/attachment/i)).toBeNull();
});

test.each<[string, Partial<Transaction>]>([
  ["an unsplit row", {}],
  ["a linked transfer", { linkedAccount: "Savings" }],
  ["an income row", { amountCents: 245000 }],
])("opening %s shows its Attachments section", async (_name, changes) => {
  useLines();
  setRows(rowsOf(1, () => changes));
  renderPage();
  await screen.findByText("ROW 1");
  fireEvent.click(screen.getByText("ROW 1"));
  expect(await screen.findByText("No attachments")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Attach…" })).toBeTruthy();
});

test("opening a split row shows its lines and its Attachments section", async () => {
  useLines([{ name: "Milk", amountCents: 500, categoryId: null }]);
  setRows(rowsOf(1, () => ({ lineCount: 1, discrepancyCents: 1350 })));
  renderPage();
  await screen.findByText("ROW 1");
  fireEvent.click(screen.getByText("ROW 1"));
  expect(await screen.findByLabelText("Line 1 name")).toBeTruthy();
  expect(await screen.findByRole("button", { name: "Attach…" })).toBeTruthy();
});

test("attaching a file adds the paperclip to its row and removing it takes it away", async () => {
  useLines();
  backend.set("list_attachments", {});
  backend.set("attach_files", {
    attached: [{ id: 7, transactionId: 1, name: "receipt.png", kind: "image", sizeBytes: 2048 }],
    refused: [],
  });
  setRows(rowsOf(1, () => ({ id: 1 })));
  renderPage();
  await screen.findByText("ROW 1");
  fireEvent.click(screen.getByText("ROW 1"));
  fireEvent.click(await screen.findByRole("button", { name: "Attach…" }));
  await waitFor(() => expect(descriptionCell("ROW 1").getByText("Has attachments")).toBeTruthy());

  fireEvent.click(await screen.findByRole("button", { name: "Remove receipt.png" }));
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove" }));
  await waitFor(() => expect(descriptionCell("ROW 1").queryByText(/attachment/i)).toBeNull());
});
