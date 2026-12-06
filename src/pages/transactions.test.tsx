import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { formatCents } from "@/lib/money";
import { TransactionsPage } from "@/pages/transactions";
import type { Account } from "@/types/bindings/Account";
import type { Category } from "@/types/bindings/Category";
import type { Transaction } from "@/types/bindings/Transaction";
import { invalidate } from "@/lib/query-keys";
import { backend, renderWithClient, settle } from "@/test-setup";
import type { TransactionPage } from "@/types/bindings/TransactionPage";

// ImportControls has its own tests; keep this page test about the list.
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
};
const category = (id: number, name: string): Category => ({
  id,
  name,
  description: "",
  kind: "spending",
  sortOrder: id,
  rowCount: 0,
  nicknameCount: 0,
});
const categories = [category(4, "Groceries"), category(5, "Dining out")];
const renderPage = () => renderWithClient(<TransactionsPage />).client;
// `count` rows named ROW 1 (newest) to ROW <count>, a day apart going back from Oct 31.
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
// One account per row of ROW 1 to ROW 3 (newest first).
const accounts: Account[] = [
  { id: 1, name: "Bills", kind: "savings", owner: "Zed", bankName: "Example Bank" },
  { id: 2, name: "Spare", kind: "checking", owner: "", bankName: "Example Bank" },
  { id: 3, name: "Daily", kind: "checking", owner: "Amy", bankName: "Example Bank" },
];
const setAccountRows = () => {
  backend.set("list_accounts", accounts);
  setRows(rowsOf(3, (i) => ({ accountId: accounts[i].id, accountName: accounts[i].name, amountCents: [-500, -900, -100][i] })));
};
// The ROW descriptions on screen, top to bottom.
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
  // Newest first by date; by amount ROW 2 is the largest; by description ROW 10 sorts before ROW 2.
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
  // ROW 1 to ROW 5 are Oct 31 to Oct 27; ROW 3 and ROW 4 mention coffee in the memo.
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
    // Lets the answer render while the timers are still fake.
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
  // Wait for the page-3 fetch to settle so only the last-page rule disables Next.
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

  // As after reverting an import: page 2 no longer exists.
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
  // Nothing to categorize yet.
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

test("shows the nickname instead of the description, with the raw text in a tooltip", async () => {
  backend.set("list_transactions", {
    rows: [{ ...row, nickname: "Coffee" }, { ...row, id: 2, description: "PAYROLL", memo: null }],
    total: 2,
  });
  renderPage();
  const nickname = (await screen.findByText("Coffee")).closest("p")!;
  // Unmapped rows show the bank's text as before.
  expect(screen.getByText("PAYROLL")).toBeTruthy();
  expect(screen.queryByText("CORNER COFFEE")).toBeNull();
  expect(screen.queryByText("Card purchase")).toBeNull();
  // A decorative tag marks the nicknamed row only.
  expect(nickname.querySelector("svg.lucide-tag")?.getAttribute("aria-hidden")).toBe("true");
  expect(screen.getByText("PAYROLL").closest("tr")!.querySelector("svg.lucide-tag")).toBeNull();
  // Screen readers get the raw text without the tooltip.
  expect(nickname.textContent).toBe("Coffee, description CORNER COFFEE, memo Card purchase");

  // Focusing the row opens its tooltip, so keyboard users reach the raw text too.
  const tableRow = nickname.closest("tr")!;
  fireEvent.focus(tableRow);
  const tooltip = await screen.findByRole("tooltip");
  expect(tooltip.textContent).toContain("Description: CORNER COFFEE");
  expect(tooltip.textContent).toContain("Memo: Card purchase");
  fireEvent.blur(tableRow);
  await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
});

test("a nickname row without a memo leaves Memo out of the tooltip and screen reader text", async () => {
  backend.set("list_transactions", { rows: [{ ...row, nickname: "Coffee", memo: null }], total: 1 });
  renderPage();
  const nickname = (await screen.findByText("Coffee")).closest("p")!;
  expect(nickname.textContent).toBe("Coffee, description CORNER COFFEE");
  fireEvent.focus(nickname.closest("tr")!);
  const tooltip = await screen.findByRole("tooltip");
  expect(tooltip.textContent).toBe("Description: CORNER COFFEEAccount: Checking");
});

test("a long description truncates to one line, with its full text and memo in a tooltip on focus", async () => {
  const description = "ATM WITHDRAWAL 5TH AVE AND MAIN STREET BRANCH 0042";
  backend.set("list_transactions", { rows: [{ ...row, description }], total: 1 });
  renderPage();
  const text = await screen.findByText(description);
  expect(text.className).toContain("truncate");
  // Below lg the memo is hidden from sight only; screen readers still get it without the tooltip.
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
  // Focusable, so the keyboard's context-menu key reaches it, and described by the shared hint saying so.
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
  const unreviewed = cell("CORNER COFFEE").getByRole("button", { name: "Dining out, set by Model, Not reviewed" });
  // The label already says it, so the dot stays out of the accessible name; hovering it explains it by sight.
  const dot = unreviewed.querySelector(".rounded-full")!;
  expect(dot.getAttribute("aria-hidden")).toBe("true");
  fireEvent.pointerMove(dot);
  expect((await screen.findAllByText("Not reviewed")).length).toBeGreaterThan(0);
  expect(cell("FRESH MART").getByRole("button").querySelector(".rounded-full")).toBeNull();
  expect(cell("FRESH MART").getByRole("button", { name: "Groceries, set by Model" })).toBeTruthy();
  expect(cell("PAYROLL").getByRole("button", { name: "Groceries, set by Nickname" })).toBeTruthy();
  expect(cell("ATM").getByRole("button", { name: "Groceries, set by You" })).toBeTruthy();
  const uncategorized = cell("INTEREST").getByRole("button", { name: "Uncategorized" });
  expect(uncategorized.querySelector(".text-muted-foreground")?.textContent).toBe("Uncategorized");
  // Screen readers get the note in the cell; the tooltip repeats it for the eye.
  expect(cell("ATM").getByText("Note: Market cash")).toBeTruthy();
  expect(cell("INTEREST").queryByText(/^Note:/)).toBeNull();
});

test("the category filter picks a category, Uncategorized or all, from the first page", async () => {
  // Every third row is Groceries, the next Dining out, the next uncategorized.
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
  // The dialog's controls drive the same list.
  fireEvent.change(dialog.getByLabelText("From"), { target: { value: "2026-10-30" } });
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(shown()).toEqual(["ROW 1", "ROW 2"]));

  // The sidebar shows from xl only (CSS), and can be hidden and shown again with its values kept.
  expect(screen.getByLabelText("From").closest("aside")!.className).toContain("xl:block");
  fireEvent.click(screen.getByRole("button", { name: "Hide filters" }));
  expect(screen.queryByLabelText("From")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show filters" }));
  expect((screen.getByLabelText("From") as HTMLInputElement).value).toBe("2026-10-30");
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
  // A combination matching nothing is the filtered empty state, not "No transactions yet".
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

  // Account sorts run A to Z.
  await pick("Sort by", "Account name");
  await waitFor(() => expect(shown()).toEqual(["ROW 1", "ROW 3", "ROW 2"]));
  await pick("Sort by", "Account type");
  await waitFor(() => expect(shown()).toEqual(["ROW 2", "ROW 3", "ROW 1"]));
  await pick("Sort by", "Owner");
  await waitFor(() => expect(shown()).toEqual(["ROW 2", "ROW 3", "ROW 1"]));
  expect(screen.getByRole("columnheader", { name: /Date/ }).hasAttribute("aria-sort")).toBe(false);
  // Amount runs largest first, as its header does.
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
  // No header sort on the new column.
  expect(within(headers[column]).queryByRole("button")).toBeNull();
  expect(within(tableRow).getAllByRole("cell")[column].textContent).toBe("Bills");
});

test("description_account_and_category_stay_truncated_at_every_width", async () => {
  setRows([{ ...row, category: "Groceries" }]);
  renderPage();

  // jsdom has no layout: wide data must not scroll the table, so no breakpoint may lift a width cap.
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
  // 800x600 scrolled sideways by 2px: the category wrapper (max-w-64) never shrinks and the button's -mx-2.5 overhangs it.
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
  // th has px-2 (8px); -mx-2.5 stuck out 2px and scrolled the table sideways.
  for (const name of ["Date", "Description", "Amount"]) {
    const button = screen.getByRole("button", { name });
    expect(button.className).toMatch(/(^|\s)-mx-2(\s|$)/);
    expect(button.className).not.toContain("-mx-2.5");
  }
});
