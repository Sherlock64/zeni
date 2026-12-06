import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { formatDate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { ReviewPage } from "@/pages/review";
import type { Category } from "@/types/bindings/Category";
import type { ReviewGroup } from "@/types/bindings/ReviewGroup";
import type { Transaction } from "@/types/bindings/Transaction";
import { CATEGORIES_KEY, invalidate } from "@/lib/query-keys";
import { backend, deferred, never, renderWithClient, settle } from "@/test-setup";
import type { TransactionPage } from "@/types/bindings/TransactionPage";

const category = (id: number, name: string): Category => ({
  id,
  name,
  description: "",
  kind: "spending",
  sortOrder: id,
  rowCount: 0,
  nicknameCount: 0,
});
const row = (id: number, description: string, categoryId: number, extra: Partial<Transaction> = {}): Transaction => ({
  id,
  importId: 1,
  accountId: 1,
  accountName: "Checking",
  postedDate: "2026-10-29",
  amountCents: -8642,
  description,
  memo: null,
  transactionType: null,
  runningBalanceCents: null,
  nickname: null,
  categoryId,
  category: categoryId === 4 ? "Groceries" : "Dining out",
  setBy: "model",
  reviewed: false,
  note: null,
  ...extra,
});
const greenleaf = row(99, "GREENLEAF MARKET #42", 4, { note: "Weekly shop" });
const freshMart = row(60, "FRESH MART #12", 4, { postedDate: "2026-10-12", amountCents: 1525 });
const pizzeria = row(92, "PIZZERIA NAPOLI", 5, { nickname: "Pizza night" });
const groceries: ReviewGroup = { categoryId: 4, category: "Groceries", rows: [greenleaf, freshMart] };
const dining: ReviewGroup = { categoryId: 5, category: "Dining out", rows: [pizzeria] };
const invokeError = { kind: "Invoke", message: "not running in Tauri" } as const;
const busyError = { kind: "Busy", message: "Wait for categorizing to finish." } as const;

beforeEach(() => backend.set("list_categories", [category(4, "Groceries"), category(5, "Dining out")]));

const renderPage = () =>
  renderWithClient(
    <main>
      <ReviewPage />
    </main>,
  ).client;
// The ids still waiting for review in the backend.
const unreviewed = () => (backend.get("review_groups") as ReviewGroup[]).flatMap((g) => g.rows.map((r) => r.id));
// A row's category and note as saved.
const savedRow = (id: number) => (backend.get("list_transactions") as TransactionPage).rows.find((r) => r.id === id);
const rowsSaved = (...rows: Transaction[]) => backend.set("list_transactions", { rows, total: rows.length });

const group = (name: string) => screen.getByRole("region", { name });
// ArrowDown opens both a row's stand-in control (which swaps in the real select) and a real select.
const pickIn = async (name: string, option: string) => {
  fireEvent.keyDown(await screen.findByLabelText(name), { key: "ArrowDown" });
  fireEvent.click(within(await screen.findByRole("listbox")).getByRole("option", { name: option }));
};
// A group a categorize run added since the page loaded; the page drops changed rows from what it has, so it never shows.
const lateGroup: ReviewGroup = { categoryId: 6, category: "Gas and fuel", rows: [row(93, "SHELL FUEL 0193", 6, { category: "Gas and fuel" })] };
const expectNotRefetched = () => expect(screen.queryByRole("region", { name: /^Gas and fuel/ })).toBeNull();

test("shows each group open with its rows: date, nickname or description, amount and category", async () => {
  backend.set("review_groups", [groceries, dining]);
  renderPage();
  const grocery = await screen.findByRole("region", { name: "Groceries (2)" });
  expect(within(grocery).getByRole("button", { name: "Groceries (2)" }).getAttribute("aria-expanded")).toBe("true");
  const expected = [
    [formatDate("2026-10-29"), "GREENLEAF MARKET #42", formatCents(-8642)],
    [formatDate("2026-10-12"), "FRESH MART #12", formatCents(1525)],
  ];
  const rows = within(grocery).getAllByRole("row").slice(1);
  expect(rows).toHaveLength(2);
  rows.forEach((tr, i) => {
    // The first cell is the row's checkbox; the description cell also holds Select all like this.
    const [, date, description] = within(tr).getAllByRole("cell");
    expect(date.textContent).toBe(expected[i][0]);
    expect(within(tr).getByText(expected[i][2])).toBeTruthy();
    expect(within(description).getByText(expected[i][1])).toBeTruthy();
  });
  expect(within(group("Dining out (1)")).getByText("Pizza night")).toBeTruthy();
  expect(within(group("Dining out (1)")).queryByText("PIZZERIA NAPOLI")).toBeNull();
  const control = within(grocery).getByRole("combobox", { name: "Category for GREENLEAF MARKET #42" });
  expect(control.textContent).toBe("Groceries");
  expect(control.getAttribute("aria-haspopup")).toBe("listbox");
  expect(control.getAttribute("aria-expanded")).toBe("false");
});

test("review_rows_show_their_account", async () => {
  backend.set("review_groups", [{ ...groceries, rows: [greenleaf, { ...freshMart, accountId: 2, accountName: "Joint savings" }] }]);
  renderPage();
  const region = await screen.findByRole("region", { name: "Groceries (2)" });
  const column = within(region).getAllByRole("columnheader").findIndex((header) => header.textContent === "Account");
  expect(column).toBeGreaterThan(-1);
  const names = within(region)
    .getAllByRole("row")
    .slice(1)
    .map((tr) => within(tr).getAllByRole("cell")[column].textContent);
  expect(names).toEqual(["Checking", "Joint savings"]);
});

test("a group collapses and opens again", async () => {
  backend.set("review_groups", [dining]);
  renderPage();
  const toggle = await screen.findByRole("button", { name: "Dining out (1)" });
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByText("Pizza night")).toBeNull();
  fireEvent.click(toggle);
  expect(screen.getByText("Pizza night")).toBeTruthy();
});

test("shows a skeleton while loading, then the empty state with a link to Transactions", async () => {
  const loaded = deferred<ReviewGroup[]>();
  backend.on("review_groups", () => loaded.promise);
  renderPage();
  expect(screen.getByRole("status").textContent).toBe("Loading the review…");
  loaded.resolve([]);
  expect(await screen.findByRole("heading", { name: "Nothing to review." })).toBeTruthy();
  expect(screen.getByText("The model's answers show up here after a categorize run.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Go to Transactions" }).getAttribute("href")).toBe("#/transactions");
  expect(screen.getByRole("status").textContent).toBe("");
});

test("a load error offers Try again; a repeat failure stays, a success shows the groups and focuses the heading", async () => {
  backend.fail("review_groups", invokeError);
  renderPage();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't load the review")).toBeTruthy();
  expect(within(alert).getByText("not running in Tauri")).toBeTruthy();

  const release = backend.hold("review_groups");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  const busy = await screen.findByRole("button", { name: "Trying again…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByRole("alert")).toBeTruthy();
  fireEvent.click(busy);
  release();
  expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
  expect(screen.getByRole("alert")).toBeTruthy();

  backend.set("review_groups", [dining]);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("region", { name: "Dining out (1)" })).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Review" })));
});

test("Looks good marks the group's shown rows reviewed, the group disappears and focus moves to the next group", async () => {
  backend.set("review_groups", [groceries, dining]);
  renderPage();
  const region = await screen.findByRole("region", { name: "Groceries (2)" });
  backend.set("review_groups", [groceries, dining, lateGroup]);
  fireEvent.click(within(region).getByRole("button", { name: "Looks good" }));
  await waitFor(() => expect(screen.queryByRole("region", { name: "Groceries (2)" })).toBeNull());
  expect(unreviewed()).toEqual([92, 93]);
  await settle();
  expectNotRefetched();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Dining out (1)" })));
});

test("Looks good on the last group shows the empty state and focuses the heading", async () => {
  backend.set("review_groups", [dining]);
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Looks good" }));
  expect(await screen.findByRole("heading", { name: "Nothing to review." })).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })));
});

test("while Looks good saves, every action is busy and a repeat press does nothing", async () => {
  backend.set("review_groups", [groceries, dining]);
  backend.on("mark_reviewed", never);
  renderPage();
  fireEvent.click(within(await screen.findByRole("region", { name: "Dining out (1)" })).getByRole("button", { name: "Looks good" }));
  const saving = await screen.findByRole("button", { name: "Saving…" });
  expect(saving.getAttribute("aria-disabled")).toBe("true");
  const other = within(group("Groceries (2)")).getByRole("button", { name: "Looks good" });
  expect(other.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(saving);
  fireEvent.click(other);
  await settle();
  expect(group("Groceries (2)")).toBeTruthy();
  expect(unreviewed()).toEqual([99, 60, 92]);
});

test("a failed Looks good shows the error in its group and keeps the group", async () => {
  backend.set("review_groups", [groceries, dining]);
  backend.fail("mark_reviewed", invokeError);
  renderPage();
  fireEvent.click(within(await screen.findByRole("region", { name: "Dining out (1)" })).getByRole("button", { name: "Looks good" }));
  const alert = await within(group("Dining out (1)")).findByRole("alert");
  expect(within(alert).getByText("Couldn't mark them reviewed")).toBeTruthy();
  expect(within(alert).getByText("not running in Tauri")).toBeTruthy();
  expect(within(group("Groceries (2)")).queryByRole("alert")).toBeNull();
  expect(within(group("Dining out (1)")).getByRole("button", { name: "Looks good" }).getAttribute("aria-disabled")).toBe("false");
  fireEvent.click(within(alert).getByRole("button", { name: "Dismiss error" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Dining out (1)" })));
});

test("changing a row's category keeps its note, and the row leaves the group", async () => {
  backend.set("review_groups", [groceries, dining]);
  rowsSaved(greenleaf);
  renderPage();
  await screen.findByRole("region", { name: "Groceries (2)" });
  backend.set("review_groups", [groceries, dining, lateGroup]);
  await pickIn("Category for GREENLEAF MARKET #42", "Dining out");

  expect(await screen.findByRole("region", { name: "Groceries (1)" })).toBeTruthy();
  expect(screen.queryByText("GREENLEAF MARKET #42")).toBeNull();
  expect(savedRow(99)).toMatchObject({ categoryId: 5, setBy: "user", note: "Weekly shop" });
  expectNotRefetched();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Groceries (1)" })));
});

test("while a category change saves, another change and Looks good do nothing", async () => {
  backend.set("review_groups", [groceries, dining]);
  backend.on("set_transaction_category", never);
  renderPage();
  await pickIn("Category for GREENLEAF MARKET #42", "Dining out");
  await waitFor(() =>
    expect(within(group("Groceries (2)")).getByRole("button", { name: "Looks good" }).getAttribute("aria-disabled")).toBe("true"),
  );
  await pickIn("Category for Pizza night", "Groceries");
  fireEvent.click(within(group("Groceries (2)")).getByRole("button", { name: "Looks good" }));
  await settle();
  expect(unreviewed()).toEqual([99, 60, 92]);
  expect(screen.getByRole("combobox", { name: "Category for Pizza night" }).textContent).toBe("Dining out");
});

test("a failed category change shows the error in its group and keeps the row", async () => {
  backend.set("review_groups", [groceries, dining]);
  backend.fail("set_transaction_category", busyError);
  renderPage();
  await pickIn("Category for Pizza night", "Groceries");
  const alert = await within(group("Dining out (1)")).findByRole("alert");
  expect(within(alert).getByText("Couldn't change the category")).toBeTruthy();
  expect(within(alert).getByText("Wait for categorizing to finish.")).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "Category for Pizza night" }).textContent).toBe("Dining out");
});

const many = (count: number, start: number, categoryId: number, description = "CORNER STORE") =>
  Array.from({ length: count }, (_, i) => row(start + i, `${description} ${i + 1}`, categoryId));
const BAR_SELECT = "Change selected to…";

test("a group shows 25 rows; Show 25 more keeps focus on the button while rows are left, then focuses the first new row", async () => {
  backend.set("review_groups", [{ categoryId: 4, category: "Groceries", rows: many(60, 1000, 4) }]);
  renderPage();
  const region = await screen.findByRole("region", { name: "Groceries (60)" });
  expect(within(region).getAllByRole("row")).toHaveLength(26);
  expect(within(region).getAllByRole("combobox", { name: /^Category for / })).toHaveLength(25);

  const more = within(region).getByRole("button", { name: "Show 25 more" });
  more.focus();
  expect(within(region).getByRole("button", { name: "Looks good (all 60)" })).toBeTruthy();
  fireEvent.click(more);
  expect(within(region).getAllByRole("row")).toHaveLength(51);
  expect(document.activeElement).toBe(more);
  expect(more.textContent).toBe("Show 10 more");

  fireEvent.click(more);
  expect(within(region).getAllByRole("row")).toHaveLength(61);
  expect(within(region).queryByRole("button", { name: /^Show/ })).toBeNull();
  expect(within(region).getByRole("button", { name: "Looks good" })).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(within(region).getByRole("checkbox", { name: "Select CORNER STORE 51" })));
});

const twenty = (rows = 60) =>
  Array.from({ length: 20 }, (_, i) => ({ categoryId: 100 + i, category: `Category ${100 + i}`, rows: many(rows, 10000 + i * rows, 100 + i, `SHOP ${i}`) }));

// Queues animation frames so a test runs them one at a time.
function stubFrames() {
  const frames = new Map<number, FrameRequestCallback>();
  let next = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++next, callback);
    return next;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  return {
    pending: () => frames.size,
    flush: () =>
      act(() => {
        const queued = [...frames.values()];
        frames.clear();
        for (const callback of queued) callback(0);
      }),
  };
}
afterEach(() => vi.unstubAllGlobals());

const groupRegions = () => screen.queryAllByRole("region", { name: /^Category 1/ });
const groupSkeletons = () => document.querySelectorAll('[aria-hidden="true"][data-slot="skeleton"]');

test("stays fast with 1,200 rows in 20 groups: no selects mount until a row's control is used, which opens and focuses it", async () => {
  stubFrames();
  backend.set("review_groups", twenty());
  renderPage();
  // Frames are held, so only the first batch draws: 75 rows out of 1,200, none with a Radix Select yet.
  await screen.findByRole("region", { name: "Category 100 (60)" });
  expect(groupRegions()).toHaveLength(3);
  expect(screen.getAllByRole("combobox")).toHaveLength(3 * 25);
  for (const control of screen.getAllByRole("combobox")) expect(control.tagName).toBe("BUTTON");
  expect(screen.getAllByRole("row")).toHaveLength(3 * 26);

  const control = screen.getByRole("combobox", { name: "Category for SHOP 0 1" });
  control.focus();
  fireEvent.keyDown(control, { key: "ArrowDown" });
  const listbox = await screen.findByRole("listbox");
  // An open Radix Select hides the rest of the page from the accessibility tree.
  const opened = screen.getByRole("combobox", { hidden: true, name: "Category for SHOP 0 1" });
  expect(opened.tagName).toBe("BUTTON");
  expect(opened.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getAllByRole("combobox", { hidden: true, expanded: true })).toHaveLength(1);
  await waitFor(() => expect(listbox.contains(document.activeElement)).toBe(true));

  // Escape closes the list and returns focus to the row's select.
  fireEvent.keyDown(listbox, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Category for SHOP 0 1" })));
});

test("the first groups paint at once and the rest arrive in later frames, with skeletons and a loading status until then", async () => {
  const frames = stubFrames();
  // Two rows a group keep the draw cheap; the batching doesn't depend on row count.
  backend.set("review_groups", twenty(2));
  renderPage();
  await screen.findByRole("region", { name: "Category 100 (2)" });
  expect(groupRegions()).toHaveLength(3);
  expect(groupSkeletons()).toHaveLength(17);
  expect(screen.getByRole("status").textContent).toBe("Loading the review…");
  expect(groupRegions()[0].parentElement?.getAttribute("aria-busy")).toBe("true");

  frames.flush();
  expect(groupRegions()).toHaveLength(6);
  expect(groupSkeletons()).toHaveLength(14);

  // Selection works from the data, so rows in groups not drawn yet count; its message takes precedence.
  fireEvent.click(screen.getByRole("button", { name: "Select all like this (SHOP 0 1)" }));
  expect(screen.getByText("1 selected")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("1 selected.");
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all in Category 103" }));
  expect(screen.getByText("3 selected")).toBeTruthy();

  while (frames.pending() > 0) frames.flush();
  expect(groupRegions()).toHaveLength(20);
  expect(groupSkeletons()).toHaveLength(0);
  expect(groupRegions()[0].parentElement?.getAttribute("aria-busy")).toBe("false");
});

test("a row's control waits for the categories before opening, keeping focus", async () => {
  backend.set("review_groups", [dining]);
  const release = backend.hold("list_categories");
  renderPage();
  const control = await screen.findByRole("combobox", { name: "Category for Pizza night" });
  control.focus();
  fireEvent.click(control);
  expect(document.activeElement).toBe(control);
  expect(screen.queryByRole("listbox")).toBeNull();
  release();
  const listbox = await screen.findByRole("listbox");
  await waitFor(() => expect(listbox.contains(document.activeElement)).toBe(true));
});

test("when the categories fail to load, a row's control stays put and focused, and Try again recovers", async () => {
  backend.set("review_groups", [dining]);
  backend.fail("list_categories", invokeError);
  renderPage();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't load categories")).toBeTruthy();
  const control = screen.getByRole("combobox", { name: "Category for Pizza night" });
  control.focus();
  fireEvent.click(control);
  // Let the second load fail and its error show before checking that no list opened.
  await settle();
  expect(within(await screen.findByRole("alert")).getByText("Couldn't load categories")).toBeTruthy();
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(control.isConnected).toBe(true);
  expect(document.activeElement).toBe(control);

  backend.set("list_categories", [category(4, "Groceries"), category(5, "Dining out")]);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Review" })));
  rowsSaved(pizzeria);
  await pickIn("Category for Pizza night", "Groceries");
  await waitFor(() => expect(savedRow(92)).toMatchObject({ categoryId: 4, category: "Groceries", note: null }));
});

test("Select all selects the whole group, including rows not shown yet, and the bulk change moves them all", async () => {
  const rows = many(30, 1000, 4);
  backend.set("review_groups", [{ categoryId: 4, category: "Groceries", rows }, dining]);
  rowsSaved(...rows);
  renderPage();
  const region = await screen.findByRole("region", { name: "Groceries (30)" });
  // One row went elsewhere since the page loaded: the backend's count, not the selection size, goes in the status.
  backend.set("review_groups", [{ categoryId: 4, category: "Groceries", rows: rows.slice(1) }, dining, lateGroup]);
  rowsSaved(...rows.slice(1));
  expect(screen.queryByText(/selected$/)).toBeNull();
  fireEvent.click(within(region).getByRole("checkbox", { name: "Select all in Groceries" }));
  expect(screen.getByText("30 selected")).toBeTruthy();
  expect(within(region).getByRole("checkbox", { name: "Select CORNER STORE 1" }).getAttribute("aria-checked")).toBe("true");

  await pickIn(BAR_SELECT, "Dining out");
  await waitFor(() => expect(screen.queryByRole("region", { name: "Groceries (30)" })).toBeNull());
  expect(screen.getByRole("status").textContent).toBe("Changed 29 rows to Dining out.");
  expect(screen.queryByText("30 selected")).toBeNull();
  expect(savedRow(1029)).toMatchObject({ categoryId: 5, setBy: "user" });
  expectNotRefetched();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Dining out (1)" })));
});

test("Select all is mixed after picking one row, and unselects the group when everything is selected", async () => {
  backend.set("review_groups", [groceries]);
  renderPage();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Select GREENLEAF MARKET #42" }));
  const all = screen.getByRole("checkbox", { name: "Select all (1 of 2 selected) in Groceries" });
  expect(all.getAttribute("aria-checked")).toBe("mixed");
  expect(screen.getByText("Select all (1 of 2 selected)")).toBeTruthy();
  expect(screen.getByText("1 selected")).toBeTruthy();
  fireEvent.click(all);
  expect(screen.getByText("2 selected")).toBeTruthy();
  fireEvent.click(all);
  expect(screen.queryByText(/selected$/)).toBeNull();
  expect(all.getAttribute("aria-checked")).toBe("false");
  expect(screen.getByRole("status").textContent).toBe("Selection cleared.");
});

test("Select all like this selects rows with the same nickname or description in every group", async () => {
  const otherFreshMart = row(61, "FRESH MART #12", 5);
  backend.set("review_groups", [groceries, { ...dining, rows: [pizzeria, otherFreshMart] }]);
  renderPage();
  fireEvent.click(within(await screen.findByRole("region", { name: "Groceries (2)" })).getByRole("button", { name: "Select all like this (FRESH MART #12)" }));
  expect(screen.getByText("2 selected")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("2 selected.");
  for (const region of [group("Groceries (2)"), group("Dining out (2)")])
    expect(within(region).getByRole("checkbox", { name: "Select FRESH MART #12" }).getAttribute("aria-checked")).toBe("true");
  expect(screen.getByRole("checkbox", { name: "Select GREENLEAF MARKET #42" }).getAttribute("aria-checked")).toBe("false");
});

test("Select all like this is hidden at rest, reachable by keyboard and shown when focused", async () => {
  backend.set("review_groups", [groceries, dining]);
  renderPage();
  const button = await screen.findByRole("button", { name: "Select all like this (Pizza night)" });
  // Visibility comes from CSS that jsdom doesn't apply, so check the reveal classes.
  expect(button.className.split(" ")).toEqual(
    expect.arrayContaining(["opacity-0", "group-hover/row:opacity-100", "group-focus-within/row:opacity-100", "focus-visible:opacity-100"]),
  );
  expect(button.closest("tr")?.classList.contains("group/row")).toBe(true);
  expect(button.tabIndex).toBe(0);
  expect(button.getAttribute("aria-hidden")).toBeNull();
  button.focus();
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
  expect(screen.getByText("1 selected")).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: "Select Pizza night" }).getAttribute("aria-checked")).toBe("true");
});

test("Clear unselects everything and moves focus to the first group", async () => {
  backend.set("review_groups", [groceries, dining]);
  renderPage();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Select Pizza night" }));
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  expect(screen.queryByText("1 selected")).toBeNull();
  expect(screen.getByRole("checkbox", { name: "Select Pizza night" }).getAttribute("aria-checked")).toBe("false");
  expect(screen.getByRole("status").textContent).toBe("Selection cleared.");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Groceries (2)" })));
});

test("while a bulk change saves, a repeat pick, a row change and Looks good do nothing", async () => {
  backend.set("review_groups", [groceries, dining]);
  backend.on("set_transactions_category", never);
  renderPage();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Select Pizza night" }));
  await pickIn(BAR_SELECT, "Groceries");
  await pickIn("Changing…", "Dining out");
  await pickIn("Category for GREENLEAF MARKET #42", "Dining out");
  const looksGood = within(group("Groceries (2)")).getByRole("button", { name: "Looks good" });
  expect(looksGood.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(looksGood);
  await settle();
  expect(unreviewed()).toEqual([99, 60, 92]);
  expect(screen.getByRole("combobox", { name: "Category for GREENLEAF MARKET #42" }).textContent).toBe("Groceries");
});

test("a failed bulk change shows the error in the bar, keeps the selection and rows, and dismiss focuses the picker", async () => {
  backend.set("review_groups", [groceries, dining]);
  backend.fail("set_transactions_category", busyError);
  renderPage();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Select Pizza night" }));
  await pickIn(BAR_SELECT, "Groceries");
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't change the selected rows")).toBeTruthy();
  expect(within(alert).getByText("Wait for categorizing to finish.")).toBeTruthy();
  expect(within(alert).getByText("Wait for it to finish, or cancel it from the banner.")).toBeTruthy();
  expect(screen.getByText("1 selected")).toBeTruthy();
  expect(group("Dining out (1)")).toBeTruthy();
  fireEvent.click(within(alert).getByRole("button", { name: "Dismiss error" }));
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("combobox", { name: BAR_SELECT })));
});

test("a changed row leaves the selection and the page links nicknames for default categories", async () => {
  backend.set("review_groups", [groceries, dining]);
  renderPage();
  expect(screen.getByRole("link", { name: "give its nickname a default category" }).getAttribute("href")).toBe("#/nicknames");
  fireEvent.click(await screen.findByRole("checkbox", { name: "Select Pizza night" }));
  await pickIn("Category for Pizza night", "Groceries");
  await waitFor(() => expect(screen.queryByText("1 selected")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Groceries (2)" })));
});

test("a bulk change after Select all like this moves only the matching rows out of every group", async () => {
  const otherFreshMart = row(61, "FRESH MART #12", 5);
  backend.set("review_groups", [groceries, { ...dining, rows: [pizzeria, otherFreshMart] }]);
  renderPage();
  fireEvent.click(within(await screen.findByRole("region", { name: "Groceries (2)" })).getByRole("button", { name: "Select all like this (FRESH MART #12)" }));
  await pickIn(BAR_SELECT, "Groceries");
  expect(await screen.findByRole("region", { name: "Groceries (1)" })).toBeTruthy();
  expect(unreviewed()).toEqual([99, 92]);
  expect(within(group("Groceries (1)")).getByText("GREENLEAF MARKET #42")).toBeTruthy();
  expect(within(group("Dining out (1)")).getByText("Pizza night")).toBeTruthy();
  expect(screen.queryByText("FRESH MART #12")).toBeNull();
  expect(screen.getByRole("status").textContent).toBe("Changed 2 rows to Groceries.");
});

test("a bulk change that empties every group shows the empty state, says 1 row, and focuses the heading", async () => {
  backend.set("review_groups", [dining]);
  renderPage();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Select Pizza night" }));
  await pickIn(BAR_SELECT, "Groceries");
  expect(await screen.findByRole("heading", { name: "Nothing to review." })).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("Changed 1 row to Groceries.");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Review" })));
});

test("a later action clears the bulk change's status", async () => {
  backend.set("review_groups", [groceries, dining]);
  renderPage();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Select Pizza night" }));
  await pickIn(BAR_SELECT, "Groceries");
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Changed 1 row to Groceries."));
  fireEvent.click(screen.getByRole("button", { name: "Looks good" }));
  expect(screen.getByRole("status").textContent).toBe("");
  await waitFor(() => expect(unreviewed()).toEqual([]));
});

test("the status falls back to \"the new category\" when the categories aren't cached", async () => {
  backend.set("review_groups", [dining]);
  const release = backend.hold("set_transactions_category");
  const client = renderPage();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Select Pizza night" }));
  await pickIn(BAR_SELECT, "Groceries");
  client.removeQueries({ queryKey: CATEGORIES_KEY });
  release();
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Changed 1 row to the new category."));
});

test("a selected row that a refetch drops is no longer counted or sent", async () => {
  backend.set("review_groups", [groceries, dining]);
  rowsSaved(freshMart, pizzeria);
  const client = renderPage();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Select Pizza night" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Select FRESH MART #12" }));
  expect(screen.getByText("2 selected")).toBeTruthy();
  // Pizza night was reviewed elsewhere, as after a categorize run.
  backend.set("review_groups", [groceries]);
  await act(() => invalidate(client, "category"));
  expect(await screen.findByText("1 selected")).toBeTruthy();
  await pickIn(BAR_SELECT, "Dining out");
  await waitFor(() => expect(savedRow(60)).toMatchObject({ categoryId: 5 }));
  expect(savedRow(92)).toMatchObject({ categoryId: 5, setBy: "model" });
});

test("the loading status clears once the last group draws, and a refetch that adds groups leaves it clear", async () => {
  const frames = stubFrames();
  const more = Array.from({ length: 4 }, (_, i) => ({ categoryId: 200 + i, category: `Category ${200 + i}`, rows: many(2, 20000 + i * 2, 200 + i) }));
  backend.set("review_groups", twenty(2));
  const client = renderPage();
  await screen.findByRole("region", { name: "Category 100 (2)" });
  expect(screen.getByRole("status").textContent).toBe("Loading the review…");
  while (frames.pending() > 0) frames.flush();
  expect(groupRegions()).toHaveLength(20);
  expect(screen.getByRole("status").textContent).toBe("");

  backend.set("review_groups", [...twenty(2), ...more]);
  await act(() => invalidate(client, "category"));
  // The new groups still draw in a later frame, but the status stays clear.
  await waitFor(() => expect(groupSkeletons().length).toBeGreaterThan(0));
  expect(screen.getByRole("status").textContent).toBe("");
  while (frames.pending() > 0) frames.flush();
  expect(screen.getByRole("region", { name: "Category 203 (2)" })).toBeTruthy();
  expect(groupSkeletons()).toHaveLength(0);
  expect(screen.getByRole("status").textContent).toBe("");
});

test("the categories Try again: a repeat failure shows the error again, and while retrying it is busy and a second press fetches once", async () => {
  backend.set("review_groups", [dining]);
  backend.fail("list_categories", invokeError);
  renderPage();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't load categories")).toBeTruthy();

  const release = backend.hold("list_categories");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  const busy = await screen.findByRole("button", { name: "Trying again…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByRole("alert")).toBeTruthy();
  fireEvent.click(busy);
  release();
  const again = await screen.findByRole("button", { name: "Try again" });
  expect(again.getAttribute("aria-disabled")).toBe("false");
  expect(within(screen.getByRole("alert")).getByText("Couldn't load categories")).toBeTruthy();
});

test("Looks good (all N) before Show more marks every row in the group reviewed, hidden rows included", async () => {
  const rows = many(60, 1000, 4);
  backend.set("review_groups", [{ categoryId: 4, category: "Groceries", rows }]);
  renderPage();
  const region = await screen.findByRole("region", { name: "Groceries (60)" });
  expect(within(region).getAllByRole("row")).toHaveLength(26);
  fireEvent.click(within(region).getByRole("button", { name: "Looks good (all 60)" }));
  expect(await screen.findByRole("heading", { name: "Nothing to review." })).toBeTruthy();
  expect(unreviewed()).toEqual([]);
});
