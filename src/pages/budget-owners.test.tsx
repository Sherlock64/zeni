import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { BudgetPage } from "@/pages/budget";
import { backend, renderWithClient, settle } from "@/test-setup";
import type { Bill } from "@/types/bindings/Bill";
import type { Category } from "@/types/bindings/Category";

window.scrollTo = () => {};

const category = (id: number, name: string, kind: Category["kind"] = "spending"): Category => ({
  id,
  name,
  description: "",
  kind,
  sortOrder: id,
  rowCount: 0,
  nicknameCount: 0,
  budgetMonthCount: 0,
  builtIn: false,
  cardPayment: false,
});
const bill = (id: number, name: string, owner: string, categoryId: number, amountCents: number, billType: Bill["billType"] = "need"): Bill => ({
  id,
  name,
  billType,
  owner,
  amountCents,
  categoryId,
});
const accounts = [
  { id: 1, name: "Checking", kind: "checking", owner: "Sam", bankName: "Bank" },
  { id: 2, name: "Nest", kind: "savings", owner: "Alex", bankName: "Bank" },
];

beforeEach(() =>
  backend
    .set("list_accounts", accounts)
    .set("list_categories", [category(1, "Housing"), category(2, "Fitness"), category(4, "Groceries"), category(9, "Subscriptions"), category(14, "Travel")])
    .set("budget_today", "2026-10")
    .set("budget_bills", {
      "2026-09": [bill(10, "Old rent", "Sam", 1, 90000)],
      "2026-10": [bill(1, "Rent", "Sam", 1, 100000), bill(2, "Music", "Alex", 9, 1200), bill(3, "Gym", "Gone", 2, 3000, "want")],
    })
    .set("budget_spending", {
      "2026-09": [{ categoryId: 1, cents: 80000, owner: "Sam" }],
      "2026-10": [
        { categoryId: 1, cents: 100000, owner: "Sam" },
        { categoryId: 9, cents: 1500, owner: "Sam" },
        { categoryId: 9, cents: 500, owner: "Alex" },
        { categoryId: 4, cents: 4000, owner: "Alex" },
        { categoryId: 14, cents: 3000, owner: "Sam" },
        { categoryId: null, cents: 700, count: 1, owner: "Sam" },
        { categoryId: null, cents: 300, count: 2, owner: "Alex" },
      ],
    })
    .set("budget_plans", {
      "2026-10": [
        { owner: "Alex", kind: "savings", amountCents: 60000 },
        { owner: "Alex", kind: "income", amountCents: 100000 },
        { owner: "Sam", kind: "income", amountCents: 300000 },
      ],
    })
    .set("budget_real", {
      "2026-10": [
        { owner: "Alex", savedCents: -4000, receivedCents: 99000 },
        { owner: "Sam", savedCents: 0, receivedCents: 250000 },
      ],
    }),
);

function renderPage() {
  const root = createRootRoute();
  const budget = createRoute({ getParentRoute: () => root, path: "/budget", component: BudgetPage });
  const accountsPage = createRoute({ getParentRoute: () => root, path: "/accounts", component: () => <h1>Accounts page</h1> });
  const router = createRouter({ routeTree: root.addChildren([budget, accountsPage]), history: createMemoryHistory({ initialEntries: ["/budget"] }) });
  renderWithClient(<RouterProvider router={router as never} />);
  return router;
}

const trigger = (shown: string) => screen.findByRole("button", { name: `Owners: ${shown}` });
const openMenu = async (shown = "All owners") => {
  const button = await trigger(shown);
  button.focus();
  fireEvent.keyDown(button, { key: "Enter" });
  return within(await screen.findByRole("menu"));
};
const box = (name: string) => screen.getByRole("menuitemcheckbox", { name });
const toggle = (name: string) => fireEvent.click(box(name));
const itemNames = () => screen.getAllByRole("menuitemcheckbox").map((item) => item.textContent);
const ticked = () => screen.queryAllByRole("menuitemcheckbox", { checked: true }).map((item) => item.textContent);
const choose = async (...names: string[]) => {
  await openMenu();
  names.forEach(toggle);
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
};
const status = () => screen.getAllByRole("status")[0].textContent;
const shows = (month: string) => waitFor(() => expect(status()).toBe(`Showing ${month}.`));
const amounts = (label: string) => screen.getByRole("group", { name: label }).textContent;
const table = () => screen.getByRole("table", { name: "Spending" });
const billNames = () => within(table()).queryAllByRole("button", { name: /^Edit / }).map((button) => button.getAttribute("aria-label"));
const categoryRows = () =>
  within(table())
    .getAllByRole("rowheader")
    .map((header) => header.closest("tr")!.textContent);
const cardOwners = (name: "Savings" | "Income") =>
  within(screen.getByRole("table", { name }))
    .queryAllByRole("rowheader")
    .map((header) => header.textContent);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const dialogQueries = (element: HTMLElement) => within(element);
const needsList = async () => {
  press("Needs budget");
  return dialogQueries(await screen.findByRole("dialog", { name: "Spending with no bill" }));
};
const listed = (dialog: ReturnType<typeof dialogQueries>) => dialog.queryAllByRole("listitem").map((item) => item.textContent);

test("the Owners button starts at All owners and sits just before Needs budget", async () => {
  renderPage();
  const owners = await trigger("All owners");
  expect(owners.textContent).toBe("All owners");
  const buttons = screen.getAllByRole("button");
  expect(buttons[buttons.indexOf(owners) + 1]).toBe(screen.getByRole("button", { name: "Needs budget" }));
});

test("the menu offers All owners first and ticked, then each owner, including one with only a bill", async () => {
  renderPage();
  await openMenu();
  expect(itemNames()).toEqual(["All owners", "Alex", "Gone", "Sam"]);
  expect(ticked()).toEqual(["All owners"]);
});

test("ticking an owner unticks All owners, names them on the button and keeps the menu open", async () => {
  renderPage();
  await openMenu();
  toggle("Sam");
  await trigger("Sam");
  expect(screen.getByRole("menu")).toBeTruthy();
  expect(ticked()).toEqual(["Sam"]);
  expect((await trigger("Sam")).textContent).toBe("Sam");
});

test("two ticked owners are named in list order, on the button and in the status", async () => {
  renderPage();
  await openMenu();
  toggle("Sam");
  await waitFor(() => expect(status()).toBe("Showing October 2026 for Sam."));
  toggle("Alex");
  await trigger("Alex, Sam");
  await waitFor(() => expect(status()).toBe("Showing October 2026 for Alex, Sam."));
});

test("ticking every owner one by one keeps them as named owners", async () => {
  renderPage();
  await openMenu();
  toggle("Alex");
  toggle("Gone");
  toggle("Sam");
  await trigger("Alex, Gone, Sam");
  expect(ticked()).toEqual(["Alex", "Gone", "Sam"]);
});

test("unticking the last owner goes back to All owners", async () => {
  renderPage();
  await openMenu();
  toggle("Sam");
  await trigger("Sam");
  toggle("Sam");
  await trigger("All owners");
  expect(ticked()).toEqual(["All owners"]);
  await waitFor(() => expect(amounts("Spent")).toContain("$1,100.00"));
});

test("ticking All owners unticks everyone else", async () => {
  renderPage();
  await openMenu();
  toggle("Sam");
  toggle("Alex");
  await trigger("Alex, Sam");
  toggle("All owners");
  await trigger("All owners");
  expect(ticked()).toEqual(["All owners"]);
  await shows("October 2026");
});

test("the top bar and the split follow the ticked owner", async () => {
  renderPage();
  await choose("Sam");
  await waitFor(() => expect(amounts("Spent")).toContain("$1,052.00"));
  expect(amounts("Spent")).toContain("of $1,000.00 planned");
  expect(amounts("Saved")).toContain("$0.00of $0.00 planned");
  expect(amounts("Income")).toContain("$2,500.00of $3,000.00 planned");
  expect(amounts("Unplanned")).toContain("$2,000.00");
  expect(amounts("Planned split")).toMatch(/Needs33%.*Wants0%.*Savings0%/);
});

test("the Spending table and both cards follow the ticked owner", async () => {
  renderPage();
  await choose("Alex");
  await waitFor(() => expect(billNames()).toEqual(["Edit Music"]));
  expect(categoryRows()).toEqual(["Subscriptions$12.00$5.00"]);
  expect(cardOwners("Savings")).toEqual(["Alex"]);
  expect(cardOwners("Income")).toEqual(["Alex"]);
});

test("spending belongs to the account it left, so a bill of someone else's leaves the category needing a budget", async () => {
  renderPage();
  await choose("Sam");
  await waitFor(() => expect(amounts("Spent")).toContain("$1,052.00"));
  const dialog = await needsList();
  expect(listed(dialog)).toEqual([
    expect.stringMatching(/Travel.*\$30\.00/),
    expect.stringMatching(/Subscriptions.*\$15\.00/),
    expect.stringMatching(/Uncategorized.*1 transaction(?!s).*\$7\.00/),
  ]);
  expect(screen.getByRole("dialog").textContent).toContain("$52.00 in total");
});

test("with two owners ticked, a category either of them has a bill in needs no budget", async () => {
  renderPage();
  await choose("Sam", "Alex");
  await trigger("Alex, Sam");
  await waitFor(() => expect(billNames()).toEqual(["Edit Rent", "Edit Music"]));
  const dialog = await needsList();
  expect(listed(dialog)).toEqual([
    expect.stringMatching(/Groceries.*\$40\.00/),
    expect.stringMatching(/Travel.*\$30\.00/),
    expect.stringMatching(/Uncategorized.*3 transactions.*\$10\.00/),
  ]);
});

test("an owner with a bill but no account and no planned amount gets their bill and two empty cards", async () => {
  renderPage();
  await choose("Gone");
  await waitFor(() => expect(billNames()).toEqual(["Edit Gym"]));
  expect(screen.getByText("No account and no planned savings.")).toBeTruthy();
  expect(screen.getByText("No account and no planned income.")).toBeTruthy();
  expect(amounts("Spent")).toContain("$0.00of $30.00 planned");
  expect(screen.queryByRole("button", { name: "Needs budget" })).toBeNull();
});

test("the bill owner choices still include every account owner while one is ticked", async () => {
  renderPage();
  await choose("Sam");
  await waitFor(() => expect(billNames()).toEqual(["Edit Rent"]));
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Owner of Rent" }), { key: "ArrowDown" });
  expect((await screen.findAllByRole("option")).map((option) => option.textContent)).toEqual(["Alex", "Sam"]);
});

test("the old figures and buttons stay while a new choice of owners loads", async () => {
  renderPage();
  await shows("October 2026");
  const release = backend.hold("budget_month");
  await openMenu();
  toggle("Sam");
  await waitFor(() => expect(status()).toBe("Loading the budget…"));
  expect(amounts("Spent")).toContain("$1,100.00");
  expect(screen.getByRole("button", { name: "Add bill" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Needs budget" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Owners: Sam" })).toBeTruthy();
  release();
  await waitFor(() => expect(amounts("Spent")).toContain("$1,052.00"));
  expect(status()).toBe("Showing October 2026 for Sam.");
});

test("the choice stays while moving between months", async () => {
  renderPage();
  await choose("Sam");
  await waitFor(() => expect(amounts("Spent")).toContain("$1,052.00"));
  press("Previous month");
  await waitFor(() => expect(status()).toBe("Showing September 2026 for Sam."));
  expect(billNames()).toEqual(["Edit Old rent"]);
  await trigger("Sam");
  press("Next month");
  await waitFor(() => expect(status()).toBe("Showing October 2026 for Sam."));
  expect(billNames()).toEqual(["Edit Rent"]);
});

test("a ticked owner stays listed in a month that doesn't offer them, so they can be unticked", async () => {
  renderPage();
  await choose("Gone");
  await waitFor(() => expect(billNames()).toEqual(["Edit Gym"]));
  press("Previous month");
  await waitFor(() => expect(status()).toBe("Showing September 2026 for Gone."));
  await openMenu("Gone");
  expect(itemNames()).toContain("Gone");
  expect(ticked()).toEqual(["Gone"]);
  toggle("Gone");
  await shows("September 2026");
  await waitFor(() => expect(itemNames()).toEqual(["All owners", "Alex", "Sam"]));
});

test("a month with no bills still has the Owners dropdown", async () => {
  backend.set("budget_bills", {}).set("budget_plans", {});
  renderPage();
  await screen.findByText("No bills planned yet");
  expect(screen.queryByRole("button", { name: "Needs budget" })).toBeNull();
  await openMenu();
  expect(itemNames()).toEqual(["All owners", "Alex", "Sam"]);
});

test("a ticked owner with no bill sees the usual empty state, though others have bills", async () => {
  backend.set("budget_bills", { "2026-10": [bill(1, "Rent", "Sam", 1, 100000)] });
  renderPage();
  await choose("Alex");
  expect(await screen.findByText("No bills planned yet")).toBeTruthy();
  expect(screen.getByText("Add what you expect to pay in October 2026. The next month starts as a copy.")).toBeTruthy();
  expect(await trigger("Alex")).toBeTruthy();
});

test("leaving the page resets the choice to All owners", async () => {
  const router = renderPage();
  await choose("Sam");
  await waitFor(() => expect(amounts("Spent")).toContain("$1,052.00"));
  await act(() => router.navigate({ to: "/accounts" } as never));
  await screen.findByRole("heading", { name: "Accounts page" });
  await act(() => router.navigate({ to: "/budget" } as never));
  expect(await trigger("All owners")).toBeTruthy();
  await waitFor(() => expect(amounts("Spent")).toContain("$1,100.00"));
});

test("after a failed load a ticked owner can still be unticked", async () => {
  renderPage();
  await shows("October 2026");
  backend.failOnce("budget_month", { kind: "Database", message: "disk full" });
  await openMenu();
  toggle("Sam");
  expect(await screen.findByText("disk full")).toBeTruthy();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  await openMenu("Sam");
  expect(ticked()).toEqual(["Sam"]);
  toggle("Sam");
  await trigger("All owners");
  await waitFor(() => expect(amounts("Spent")).toContain("$1,100.00"));
});

test("after a failed load with no one ticked there is no Owners dropdown", async () => {
  backend.failOnce("budget_month", { kind: "Database", message: "disk full" });
  renderPage();
  await screen.findByText("disk full");
  expect(screen.queryByRole("button", { name: /^Owners:/ })).toBeNull();
});

test("there is no Owners dropdown while an account has no owner", async () => {
  backend.set("list_accounts", [{ ...accounts[0], owner: "" }, accounts[1]]);
  renderPage();
  await screen.findByRole("link", { name: "Go to Accounts" });
  await settle();
  expect(screen.queryByRole("button", { name: /^Owners:/ })).toBeNull();
});

test("the dropdown is worked with the keyboard, and Escape returns to its button", async () => {
  renderPage();
  await openMenu();
  await waitFor(() => expect(document.activeElement).toBe(box("All owners")));
  fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
  await waitFor(() => expect(document.activeElement).toBe(box("Alex")));
  fireEvent.keyDown(document.activeElement!, { key: " " });
  await trigger("Alex");
  expect(ticked()).toEqual(["Alex"]);
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Owners: Alex" })));
});

test("an owner spelled differently in two months is listed once, and unticking them goes back to All owners", async () => {
  backend.set("budget_bills", { "2026-09": [bill(10, "Old gym", "Gone", 2, 3000)], "2026-10": [bill(3, "Gym", "gone", 2, 3000)] });
  renderPage();
  await choose("gone");
  await waitFor(() => expect(billNames()).toEqual(["Edit Gym"]));
  press("Previous month");
  await waitFor(() => expect(billNames()).toEqual(["Edit Old gym"]));
  await openMenu("gone");
  expect(itemNames().map((name) => name!.toLowerCase())).toEqual(["all owners", "alex", "gone", "sam"]);
  expect(ticked().map((name) => name!.toLowerCase())).toEqual(["gone"]);
  toggle(ticked()[0]!);
  await trigger("All owners");
});

test("giving the shown bill to an unticked owner in its row moves focus to the month, not off the page", async () => {
  renderPage();
  await choose("Sam");
  await waitFor(() => expect(billNames()).toEqual(["Edit Rent"]));
  const box = screen.getByRole("combobox", { name: "Owner of Rent" });
  box.focus();
  fireEvent.keyDown(box, { key: "ArrowDown" });
  fireEvent.keyDown(await screen.findByRole("option", { name: "Alex" }), { key: "Enter" });
  await screen.findByText("No bills planned yet");
  await settle();
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "October 2026" }));
});
