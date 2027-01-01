import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { routeTree } from "@/router";
import { backend, renderWithClient, settle } from "@/test-setup";
import type { Bill } from "@/types/bindings/Bill";
import type { Category } from "@/types/bindings/Category";
import type { Transaction } from "@/types/bindings/Transaction";

window.scrollTo = () => {};

const category = (id: number, name: string, extra: Partial<Category> = {}): Category => ({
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
  ...extra,
});
const bill = (id: number, name: string, categoryId: number): Bill => ({
  id,
  name,
  billType: "need",
  owner: "Sam",
  amountCents: 1200,
  categoryId,
});
const transaction = (id: number, postedDate: string, description: string, categoryId: number | null = null): Transaction => ({
  id,
  importId: 1,
  accountId: 1,
  accountName: "Checking",
  postedDate,
  amountCents: -100,
  description,
  memo: null,
  transactionType: null,
  runningBalanceCents: null,
  nickname: null,
  categoryId,
  category: categoryId === null ? null : "Housing",
  setBy: null,
  reviewed: false,
  note: null,
  linkedAccount: null,
  lineCount: 0,
  attachmentCount: 0,
  discrepancyCents: 0,
});
const rows = [
  transaction(1, "2026-08-31", "ROW AUGUST"),
  transaction(2, "2026-09-01", "ROW SEPTEMBER FIRST"),
  transaction(3, "2026-09-30", "ROW SEPTEMBER LAST"),
  transaction(4, "2026-10-01", "ROW OCTOBER FIRST"),
  transaction(5, "2026-10-15", "ROW OCTOBER SORTED", 1),
  transaction(6, "2026-10-31", "ROW OCTOBER LAST"),
  transaction(7, "2026-11-01", "ROW NOVEMBER"),
];
const october = [
  { categoryId: 1, cents: 100000 },
  { categoryId: 4, cents: 5000 },
  { categoryId: 14, cents: 3000 },
  { categoryId: null, cents: 700, count: 1 },
];

beforeEach(() =>
  backend
    .set("list_accounts", [{ id: 1, name: "Checking", kind: "checking", owner: "Sam", bankName: "Bank" }])
    .set("list_categories", [category(1, "Housing"), category(4, "Groceries"), category(14, "Travel")])
    .set("list_transactions", { rows, total: rows.length })
    .set("budget_today", "2026-10")
    .set("budget_bills", { "2026-10": [bill(1, "Rent", 1)] })
    .set("budget_spending", { "2026-09": [{ categoryId: 4, cents: 900 }, { categoryId: null, cents: 200, count: 2 }], "2026-10": october }),
);

const renderAt = (entry = "/budget") =>
  renderWithClient(<RouterProvider router={createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [entry] }) })} />);
const month = (name: string) => screen.findByRole("heading", { level: 2, name });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const focusAndClick = (element: HTMLElement) => {
  element.focus();
  fireEvent.click(element);
};
const listDialog = () => screen.findByRole("dialog", { name: "Spending with no bill" });
const openList = async (opener = "Needs budget") => {
  focusAndClick(await screen.findByRole("button", { name: opener }));
  return within(await listDialog());
};
const listed = async () => within(await listDialog()).queryAllByRole("listitem").map((item) => item.textContent);
const row = (name: string, amount: string) => expect.stringMatching(new RegExp(`${name}.*\\$${amount.replace(".", "\\.")}`));
const billForm = async () => within(await screen.findByRole("dialog", { name: "Add a bill" }));
const formClosed = () => waitFor(() => expect(screen.queryByRole("dialog", { name: "Add a bill" })).toBeNull());
const saveBill = async (name: string) => {
  const form = await billForm();
  fireEvent.change(form.getByLabelText("Bill"), { target: { value: name } });
  fireEvent.change(form.getByLabelText("Monthly amount"), { target: { value: "50" } });
  fireEvent.keyDown(form.getByRole("combobox", { name: "Owner" }), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: "Sam" }));
  fireEvent.click(form.getByRole("radio", { name: "Need" }));
  fireEvent.click(form.getByRole("button", { name: "Save bill" }));
  await formClosed();
};
const bills = (of: string) => (backend.get("budget_bills") as Record<string, Bill[]>)[of];
const shownRows = () => screen.queryAllByText(/^ROW /).map((element) => element.textContent).sort();
const dateField = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
const categoryFilter = () => screen.getByRole("combobox", { name: "Category" }).textContent;

test("Needs budget sits just before Add bill", async () => {
  renderAt();
  const needs = await screen.findByRole("button", { name: "Needs budget" });
  const buttons = screen.getAllByRole("button");
  expect(buttons[buttons.indexOf(needs) + 1]).toBe(screen.getByRole("button", { name: "Add bill" }));
});

test("there is no Needs budget button when every spending has a bill", async () => {
  backend.set("budget_spending", { "2026-10": [{ categoryId: 1, cents: 100000 }] });
  renderAt();
  await screen.findByRole("table", { name: "Spending" });
  await settle();
  expect(screen.queryByRole("button", { name: "Needs budget" })).toBeNull();
});

test("Needs budget is hidden while another month loads", async () => {
  renderAt();
  await screen.findByRole("button", { name: "Needs budget" });
  backend.hold("budget_month");
  press("Next month");
  await settle();
  expect(screen.queryByRole("button", { name: "Needs budget" })).toBeNull();
});

test("Needs budget is hidden when the budget fails to load again", async () => {
  renderAt();
  const amount = await screen.findByRole("textbox", { name: "Amount for Rent" });
  const release = backend.hold("update_bill");
  fireEvent.change(amount, { target: { value: "75" } });
  fireEvent.blur(amount);
  backend.failOnce("budget_month", { kind: "Database", message: "disk full" });
  release();
  await screen.findByText("disk full");
  expect(screen.queryByRole("button", { name: "Needs budget" })).toBeNull();
});

test("neither button shows while an account has no owner", async () => {
  backend.set("list_accounts", [{ id: 1, name: "Checking", kind: "checking", owner: "", bankName: "Bank" }]);
  renderAt();
  await screen.findByRole("link", { name: "Go to Accounts" });
  expect(screen.queryByRole("button", { name: "Needs budget" })).toBeNull();
  expect(screen.queryByRole("button", { name: "See what you spent" })).toBeNull();
});

test("the list names the month and totals its rows", async () => {
  renderAt();
  const list = await openList();
  const text = (await listDialog()).textContent;
  expect(text).toContain("October 2026");
  expect(text).toContain("$87.00");
  expect(list.getAllByRole("button", { name: "Close" })).toHaveLength(1);
});

test("each unbilled category has its amount and Add bill, with uncategorized last whatever its size", async () => {
  backend.set("budget_spending", { "2026-10": [...october.slice(0, 3), { categoryId: null, cents: 900000, count: 3 }] });
  renderAt();
  const list = await openList();
  expect(await listed()).toEqual([row("Groceries", "50.00"), row("Travel", "30.00"), row("Uncategorized", "9,000.00")]);
  expect(list.getByRole("button", { name: "Add bill for Groceries" }).textContent).toContain("Add bill");
  expect(list.getByRole("button", { name: "Add bill for Travel" })).toBeTruthy();
  expect(list.queryByRole("button", { name: "Add bill for Uncategorized" })).toBeNull();
  expect((await listed())[2]).toMatch(/3 transactions/);
});

test.each([
  [0, /\$0\.00/],
  [-500, /-\$5\.00/],
])("an uncategorized sum of %i cents is still listed with its sign", async (cents, shown) => {
  backend.set("budget_spending", { "2026-10": [{ categoryId: null, cents, count: 2 }] });
  renderAt();
  await openList();
  expect(await listed()).toEqual([expect.stringMatching(shown)]);
});

test("the open list closes when the budget fails to load again", async () => {
  renderAt();
  const list = await openList();
  focusAndClick(list.getByRole("button", { name: "Add bill for Travel" }));
  await billForm();
  backend.failOnce("budget_month", { kind: "Database", message: "disk full" });
  await saveBill("Flights");
  expect(await screen.findByText("disk full")).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "October 2026" })));
});

test("a single uncategorized transaction is counted in the singular", async () => {
  renderAt();
  const list = await openList();
  const last = list.getAllByRole("listitem")[2];
  expect(last.textContent).toMatch(/1 transaction(?!s)/);
  expect(within(last).getByRole("link", { name: "Categorize" })).toBeTruthy();
});

test("Add bill on a row opens the form with only the category filled in, and Cancel returns to the list", async () => {
  renderAt();
  const list = await openList();
  const before = await listed();
  const opener = list.getByRole("button", { name: "Add bill for Travel" });
  focusAndClick(opener);
  const form = await billForm();
  expect((await form.findByRole("combobox", { name: "Category" })).textContent).toBe("Travel");
  expect((form.getByLabelText("Bill") as HTMLInputElement).value).toBe("");
  expect((form.getByLabelText("Monthly amount") as HTMLInputElement).value).toBe("");
  expect(form.getByRole("combobox", { name: "Owner" }).textContent).toBe("Pick an owner");
  expect(form.getByRole("radio", { name: "Need" }).getAttribute("aria-checked")).toBe("false");
  expect(form.getByRole("radio", { name: "Want" }).getAttribute("aria-checked")).toBe("false");
  expect(form.getByText(/October 2026/)).toBeTruthy();
  fireEvent.click(form.getByRole("button", { name: "Cancel" }));
  await formClosed();
  expect(await listed()).toEqual(before);
  await waitFor(() => expect(document.activeElement).toBe(opener));
});

test("the next row's form starts with that row's category", async () => {
  renderAt();
  const list = await openList();
  press("Add bill for Travel");
  fireEvent.change((await billForm()).getByLabelText("Bill"), { target: { value: "Flights" } });
  fireEvent.click((await billForm()).getByRole("button", { name: "Cancel" }));
  await formClosed();
  fireEvent.click(list.getByRole("button", { name: "Add bill for Groceries" }));
  const form = await billForm();
  expect((await form.findByRole("combobox", { name: "Category" })).textContent).toBe("Groceries");
  expect((form.getByLabelText("Bill") as HTMLInputElement).value).toBe("");
});

test("saving returns to the list without that category, with focus on its title", async () => {
  renderAt();
  const list = await openList();
  focusAndClick(list.getByRole("button", { name: "Add bill for Travel" }));
  await saveBill("Flights");
  await waitFor(async () => expect(await listed()).toEqual([row("Groceries", "50.00"), row("Uncategorized", "7.00")]));
  expect((await listDialog()).textContent).toContain("$57.00");
  expect(bills("2026-10").at(-1)).toMatchObject({ name: "Flights", categoryId: 14 });
  await waitFor(() => expect(document.activeElement).toBe(list.getByRole("heading", { name: "Spending with no bill" })));
});

test("the last missing bill leaves the list saying all is planned, and closing it focuses the month", async () => {
  backend.set("budget_spending", { "2026-10": [{ categoryId: 14, cents: 3000 }] });
  renderAt();
  const list = await openList();
  focusAndClick(list.getByRole("button", { name: "Add bill for Travel" }));
  await saveBill("Flights");
  expect(await list.findByText("All spending this month has a bill.")).toBeTruthy();
  expect(list.queryAllByRole("listitem")).toHaveLength(0);
  fireEvent.click(list.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.queryByRole("button", { name: "Needs budget" })).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "October 2026" })));
});

test("closing the list returns focus to Needs budget", async () => {
  renderAt();
  const list = await openList();
  fireEvent.click(list.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Needs budget" })));
});

test("removing a category's bill brings it into the list", async () => {
  backend.set("budget_spending", { "2026-10": [{ categoryId: 1, cents: 100000 }] });
  renderAt();
  await screen.findByRole("table", { name: "Spending" });
  press("Edit Rent");
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove bill" }));
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove bill" }));
  await openList("See what you spent");
  expect(await listed()).toEqual([row("Housing", "1,000.00")]);
});

test("a month with no bills offers what was spent, and plans from it for that month", async () => {
  renderAt();
  await month("October 2026");
  press("Previous month");
  await screen.findByText("No bills planned yet");
  expect(screen.queryByRole("button", { name: "Needs budget" })).toBeNull();
  const list = await openList("See what you spent");
  expect((await listDialog()).textContent).toContain("September 2026");
  expect(await listed()).toEqual([row("Groceries", "9.00"), row("Uncategorized", "2.00")]);
  focusAndClick(list.getByRole("button", { name: "Add bill for Groceries" }));
  await saveBill("Food");
  expect(bills("2026-09")).toMatchObject([{ name: "Food", categoryId: 4 }]);
  expect(await listed()).toEqual([row("Uncategorized", "2.00")]);
  fireEvent.click(list.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "September 2026" })));
});

test("closing the list returns focus to See what you spent", async () => {
  backend.set("budget_bills", {});
  renderAt();
  const list = await openList("See what you spent");
  fireEvent.click(list.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "See what you spent" })));
});

test("a month with nothing spent offers no list", async () => {
  backend.set("budget_bills", {}).set("budget_spending", {});
  renderAt();
  await screen.findByText("No bills planned yet");
  expect(screen.queryByRole("button", { name: "See what you spent" })).toBeNull();
});

test("Categorize shows the month's uncategorized transactions, and Clear filters shows them all", async () => {
  renderAt();
  const list = await openList();
  fireEvent.click(list.getByRole("link", { name: "Categorize" }));
  await waitFor(() => expect(shownRows()).toEqual(["ROW OCTOBER FIRST", "ROW OCTOBER LAST"]));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(dateField("From")).toBe("2026-10-01");
  expect(dateField("To")).toBe("2026-10-31");
  await waitFor(() => expect(categoryFilter()).toBe("Uncategorized"));
  expect(screen.getByRole("button", { name: "Filters (3)" })).toBeTruthy();
  press("Clear filters");
  await waitFor(() => expect(shownRows()).toHaveLength(7));
  expect(dateField("From")).toBe("");
  expect(dateField("To")).toBe("");
  expect(categoryFilter()).toBe("All categories");
});

test("Categorize from an earlier month filters to that month", async () => {
  renderAt();
  await month("October 2026");
  press("Previous month");
  const list = await openList("See what you spent");
  fireEvent.click(list.getByRole("link", { name: "Categorize" }));
  await waitFor(() => expect(shownRows()).toEqual(["ROW SEPTEMBER FIRST", "ROW SEPTEMBER LAST"]));
  expect(dateField("From")).toBe("2026-09-01");
  expect(dateField("To")).toBe("2026-09-30");
});

test("a Transactions address keeps its valid filters and ignores the invalid one", async () => {
  renderAt("/transactions?from=2026-10-01&to=banana&uncategorized=true");
  await waitFor(() => expect(shownRows()).toEqual(["ROW NOVEMBER", "ROW OCTOBER FIRST", "ROW OCTOBER LAST"]));
  expect(dateField("From")).toBe("2026-10-01");
  expect(dateField("To")).toBe("");
});

test("a Transactions address with nothing valid filters nothing", async () => {
  renderAt("/transactions?from=2026-02-30&to=31%2F10%2F2026&uncategorized=yes");
  await waitFor(() => expect(shownRows()).toHaveLength(7));
  expect(dateField("From")).toBe("");
  expect(dateField("To")).toBe("");
  await waitFor(() => expect(categoryFilter()).toBe("All categories"));
});
