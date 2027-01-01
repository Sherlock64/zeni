import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { BudgetPage } from "@/pages/budget";
import { backend, never, renderWithClient, settle } from "@/test-setup";
import type { Bill } from "@/types/bindings/Bill";
import type { Category } from "@/types/bindings/Category";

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
const bill = (id: number, name: string, extra: Partial<Bill> = {}): Bill => ({
  id,
  name,
  billType: "need",
  owner: "Sam",
  amountCents: 1200,
  categoryId: 9,
  ...extra,
});
const accounts = [
  { id: 1, name: "Checking", kind: "checking", owner: "Sam", bankName: "Bank" },
  { id: 2, name: "Joint", kind: "savings", owner: "Alex", bankName: "Bank" },
];

beforeEach(() =>
  backend
    .set("list_accounts", accounts)
    .set("list_categories", [
      category(1, "Housing"),
      category(9, "Subscriptions"),
      category(19, "Paycheck", { kind: "income" }),
      category(21, "Savings transfer", { kind: "transfer" }),
      category(22, "Visa", { kind: "transfer", cardPayment: true }),
    ])
    .set("budget_today", "2026-10")
    .set("budget_bills", { "2026-10": [bill(1, "Rent", { categoryId: 1, amountCents: 100000 }), bill(2, "Music"), bill(3, "Video", { billType: "want" })] })
    .set("budget_spending", { "2026-10": [{ categoryId: 1, cents: 100000 }, { categoryId: 9, cents: 2500 }, { categoryId: null, cents: 700 }] }),
);

function renderPage() {
  const root = createRootRoute();
  const budget = createRoute({ getParentRoute: () => root, path: "/budget", component: BudgetPage });
  const accountsPage = createRoute({ getParentRoute: () => root, path: "/accounts", component: () => <h1>Accounts page</h1> });
  const router = createRouter({ routeTree: root.addChildren([budget, accountsPage]), history: createMemoryHistory({ initialEntries: ["/budget"] }) });
  return renderWithClient(<RouterProvider router={router as never} />);
}

const bills = (month = "2026-10") => (backend.get("budget_bills") as Record<string, Bill[]>)[month];
const saved = (id: number) => Object.values(backend.get("budget_bills") as Record<string, Bill[]>).flat().find((b) => b.id === id);
const month = (name: string) => screen.findByRole("heading", { level: 2, name });
const table = () => screen.findByRole("table", { name: "Spending" });
const rowTexts = async () => within(await table()).getAllByRole("row").slice(1).map((row) => row.textContent);
const choose = async (box: HTMLElement, option: string) => {
  fireEvent.keyDown(box, { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const optionsOf = async (box: HTMLElement) => {
  fireEvent.keyDown(box, { key: "ArrowDown" });
  return (await screen.findAllByRole("option")).map((option) => option.textContent);
};
const amountOf = async (name: string) => (await screen.findByRole("textbox", { name: `Amount for ${name}` })) as HTMLInputElement;
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const errorOf = (control: HTMLElement) =>
  (control.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent).join(" ").trim();

test("opens the current month with spent beside the planned total", async () => {
  renderPage();
  expect(await month("October 2026")).toBeTruthy();
  const summary = await screen.findByRole("group", { name: "Spent" });
  expect(summary.textContent).toContain("$1,032.00");
  expect(summary.textContent).toContain("$1,024.00 planned");
});

test("lists every bill by category with the category's planned and real totals", async () => {
  renderPage();
  const headers = within(await table()).getAllByRole("columnheader").map((header) => header.textContent);
  expect(headers).toEqual(["Bill", "Type", "Owner", "Amount", "Total planned", "Real", "Edit"]);
  const texts = await rowTexts();
  expect(texts[0]).toBe("Housing$1,000.00$1,000.00");
  expect(texts[1]).toContain("Rent");
  expect(texts[2]).toBe("Subscriptions$24.00$25.00Over");
  expect(texts[3]).toContain("Music");
  expect(texts[4]).toContain("Video");
  expect((await amountOf("Rent")).value).toBe("1000.00");
  expect(screen.getByRole("combobox", { name: "Type of Video" }).textContent).toBe("Want");
  expect(screen.getByRole("combobox", { name: "Owner of Video" }).textContent).toBe("Sam");
});

test("only a category above its plan says Over", async () => {
  renderPage();
  await table();
  expect(screen.getAllByText("Over")).toHaveLength(1);
  expect(screen.getByText("Over").closest("td")!.className).toContain("text-destructive");
});

test("shows a status while loading", async () => {
  backend.on("budget_month", never);
  renderPage();
  expect(await screen.findByText("Loading the budget…")).toBeTruthy();
});

test("a failed load can be tried again", async () => {
  backend.failOnce("budget_month", { kind: "Database", message: "disk full" });
  renderPage();
  await screen.findByText("disk full");
  press("Try again");
  expect(await month("October 2026")).toBeTruthy();
});

test("the arrows move between months, up to one ahead", async () => {
  renderPage();
  await month("October 2026");
  press("Next month");
  expect(await month("November 2026")).toBeTruthy();
  expect(await amountOf("Rent")).toBeTruthy();
  const next = screen.getByRole("button", { name: "Next month" });
  expect(next.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(next);
  await settle();
  expect(screen.getByRole("heading", { level: 2, name: "November 2026" })).toBeTruthy();
  press("Previous month");
  await month("October 2026");
  press("Previous month");
  await month("September 2026");
});

test("a month from before the first budget offers a first bill", async () => {
  renderPage();
  await month("October 2026");
  press("Previous month");
  expect(await screen.findByText("No bills planned yet")).toBeTruthy();
  expect(screen.queryByRole("table", { name: "Spending" })).toBeNull();
  expect(screen.getAllByRole("button", { name: "Add bill" })).toHaveLength(1);
});

test("accounts with no owner are listed instead of the budget", async () => {
  backend.set("list_accounts", [{ ...accounts[0], owner: "" }, accounts[1]]);
  renderPage();
  expect(await screen.findByText("Checking")).toBeTruthy();
  expect(screen.queryByText("Joint")).toBeNull();
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.queryByRole("group", { name: "Spent" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Add bill" })).toBeNull();
  fireEvent.click(screen.getByRole("link", { name: "Go to Accounts" }));
  expect(await screen.findByRole("heading", { name: "Accounts page" })).toBeTruthy();
});

test("type and owner change in the row", async () => {
  renderPage();
  await choose(await screen.findByRole("combobox", { name: "Type of Music" }), "Want");
  await waitFor(() => expect(saved(2)?.billType).toBe("want"));
  await choose(screen.getByRole("combobox", { name: "Owner of Music" }), "Alex");
  await waitFor(() => expect(saved(2)?.owner).toBe("Alex"));
  expect(saved(2)?.billType).toBe("want");
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Owner of Music" }).textContent).toBe("Alex"));
});

test("the owner choices are the account owners, plus the bill's own", async () => {
  backend.set("budget_bills", { "2026-10": [bill(2, "Music", { owner: "Gone" })] });
  renderPage();
  expect(await optionsOf(await screen.findByRole("combobox", { name: "Owner of Music" }))).toEqual(["Alex", "Sam", "Gone"]);
});

test("an amount saves on Enter or when the field is left, and updates the totals", async () => {
  renderPage();
  const amount = await amountOf("Music");
  fireEvent.change(amount, { target: { value: "$1,300" } });
  fireEvent.keyDown(amount, { key: "Enter" });
  await waitFor(() => expect(saved(2)?.amountCents).toBe(130000));
  await waitFor(() => expect(amount.value).toBe("1300.00"));
  expect((await rowTexts())[2]).toBe("Subscriptions$1,312.00$25.00");
  fireEvent.change(amount, { target: { value: "13" } });
  fireEvent.blur(amount);
  await waitFor(() => expect(saved(2)?.amountCents).toBe(1300));
});

test("an amount that can't be read is not saved and says why", async () => {
  renderPage();
  const amount = await amountOf("Music");
  fireEvent.change(amount, { target: { value: "twelve" } });
  fireEvent.blur(amount);
  await waitFor(() => expect(errorOf(amount)).toBe("Enter an amount like 49.99."));
  expect(amount.value).toBe("twelve");
  expect(amount.getAttribute("aria-invalid")).toBe("true");
  expect(saved(2)?.amountCents).toBe(1200);
  fireEvent.keyDown(amount, { key: "Escape" });
  expect(amount.value).toBe("12.00");
  expect(errorOf(amount)).toBe("");
});

test("leaving an amount untouched saves nothing", async () => {
  const update = vi.fn();
  backend.on("update_bill", update);
  renderPage();
  const amount = await amountOf("Music");
  fireEvent.focus(amount);
  fireEvent.blur(amount);
  await settle();
  expect(update).not.toHaveBeenCalled();
});

test("a change in the row that fails says so and shows the saved value", async () => {
  backend.failOnce("update_bill", { kind: "NotFound", message: "That bill no longer exists." });
  renderPage();
  await choose(await screen.findByRole("combobox", { name: "Type of Music" }), "Want");
  expect(await screen.findByText("That bill no longer exists.")).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "Type of Music" }).textContent).toBe("Need");
});

test("Add bill opens an empty form that shows every missing field on save", async () => {
  renderPage();
  await table();
  press("Add bill");
  const dialog = within(await screen.findByRole("dialog", { name: "Add a bill" }));
  expect((dialog.getByLabelText("Bill") as HTMLInputElement).value).toBe("");
  expect(dialog.queryByRole("button", { name: "Remove bill" })).toBeNull();
  fireEvent.click(dialog.getByRole("button", { name: "Save bill" }));
  for (const text of ["Enter a bill name.", "Enter an amount like 49.99.", "Pick a category.", "Pick an owner.", "Choose need or want."])
    expect(dialog.getByText(text)).toBeTruthy();
  expect(document.activeElement).toBe(dialog.getByLabelText("Bill"));
  expect(bills()).toHaveLength(3);
});

test("a filled form adds the bill to the month on screen", async () => {
  renderPage();
  await month("October 2026");
  press("Next month");
  await month("November 2026");
  await table();
  const opener = screen.getByRole("button", { name: "Add bill" });
  opener.focus();
  fireEvent.click(opener);
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("Bill"), { target: { value: " Card " } });
  fireEvent.change(dialog.getByLabelText("Monthly amount"), { target: { value: "250.5" } });
  const picker = await dialog.findByRole("combobox", { name: "Category" });
  expect(await optionsOf(picker)).toEqual(["Housing", "Subscriptions", "Visa"]);
  fireEvent.click(screen.getByRole("option", { name: "Visa" }));
  await choose(dialog.getByRole("combobox", { name: "Owner" }), "Alex");
  fireEvent.click(dialog.getByRole("radio", { name: "Want" }));
  fireEvent.click(dialog.getByRole("button", { name: "Save bill" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(bills("2026-11").at(-1)).toMatchObject({ name: "Card", amountCents: 25050, categoryId: 22, owner: "Alex", billType: "want" });
  expect(bills()).toHaveLength(3);
  expect(await amountOf("Card")).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(opener));
});

test("adding a bill in one month leaves the next month alone", async () => {
  backend.set("budget_bills", { "2026-10": [bill(2, "Music")], "2026-11": [bill(5, "Music")] });
  renderPage();
  await table();
  press("Add bill");
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("Bill"), { target: { value: "Rent" } });
  fireEvent.change(dialog.getByLabelText("Monthly amount"), { target: { value: "900" } });
  await choose(await dialog.findByRole("combobox", { name: "Category" }), "Housing");
  await choose(dialog.getByRole("combobox", { name: "Owner" }), "Sam");
  fireEvent.click(dialog.getByRole("radio", { name: "Need" }));
  fireEvent.click(dialog.getByRole("button", { name: "Save bill" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(bills().map((saved) => saved.name)).toEqual(["Music", "Rent"]);
  expect(bills("2026-11").map((saved) => saved.name)).toEqual(["Music"]);
});

test("the pencil waits for a change still saving in the row, so the form shows it", async () => {
  renderPage();
  const amount = await amountOf("Music");
  const release = backend.hold("update_bill");
  fireEvent.change(amount, { target: { value: "75" } });
  fireEvent.blur(amount);
  press("Edit Music");
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
  release();
  const dialog = within(await screen.findByRole("dialog", { name: "Edit Music" }));
  expect((dialog.getByLabelText("Monthly amount") as HTMLInputElement).value).toBe("75.00");
  fireEvent.change(dialog.getByLabelText("Bill"), { target: { value: "Radio" } });
  fireEvent.click(dialog.getByRole("button", { name: "Save bill" }));
  await waitFor(() => expect(saved(2)).toMatchObject({ name: "Radio", amountCents: 7500 }));
});

test("Escape and leaving the field do nothing while an amount is saving", async () => {
  const update = vi.fn(() => bill(2, "Music", { amountCents: 7500 }));
  backend.on("update_bill", update);
  renderPage();
  const amount = await amountOf("Music");
  const release = backend.hold("update_bill");
  fireEvent.change(amount, { target: { value: "75" } });
  fireEvent.keyDown(amount, { key: "Enter" });
  await settle();
  fireEvent.keyDown(amount, { key: "Escape" });
  expect(amount.value).toBe("75");
  expect(amount.readOnly).toBe(true);
  fireEvent.blur(amount);
  await settle();
  release();
  await waitFor(() => expect(amount.readOnly).toBe(false));
  await settle();
  expect(update).toHaveBeenCalledTimes(1);
});

test("leaving a refused amount again does not send it again", async () => {
  const update = vi.fn(() => {
    throw { kind: "Validation", message: "Enter an amount like 49.99." };
  });
  backend.on("update_bill", update);
  renderPage();
  const amount = await amountOf("Music");
  fireEvent.change(amount, { target: { value: "twelve" } });
  fireEvent.blur(amount);
  await waitFor(() => expect(errorOf(amount)).toBe("Enter an amount like 49.99."));
  fireEvent.blur(amount);
  await settle();
  expect(update).toHaveBeenCalledTimes(1);
});

test("a waiting pencil opens nothing when the budget can't be loaded again", async () => {
  renderPage();
  const amount = await amountOf("Music");
  const release = backend.hold("update_bill");
  fireEvent.change(amount, { target: { value: "75" } });
  fireEvent.blur(amount);
  press("Edit Music");
  await settle();
  backend.failOnce("budget_month", { kind: "Database", message: "disk full" });
  release();
  expect(await screen.findByText("disk full")).toBeTruthy();
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("Add bill takes the place of a waiting pencil", async () => {
  renderPage();
  const amount = await amountOf("Music");
  const release = backend.hold("update_bill");
  fireEvent.change(amount, { target: { value: "75" } });
  fireEvent.blur(amount);
  press("Edit Music");
  press("Add bill");
  await screen.findByRole("dialog", { name: "Add a bill" });
  release();
  await waitFor(() => expect(saved(2)?.amountCents).toBe(7500));
  await settle();
  expect(screen.getByRole("dialog", { name: "Add a bill" })).toBeTruthy();
});

test("the pencil opens the filled form, and only what changed is saved", async () => {
  backend.set("budget_bills", { "2026-10": [bill(2, "Music", { categoryId: null, owner: "Gone" })] });
  renderPage();
  await table();
  press("Edit Music");
  const dialog = within(await screen.findByRole("dialog", { name: "Edit Music" }));
  const name = dialog.getByLabelText("Bill") as HTMLInputElement;
  expect(name.value).toBe("Music");
  expect((dialog.getByLabelText("Monthly amount") as HTMLInputElement).value).toBe("12.00");
  expect(dialog.getByRole("combobox", { name: "Owner" }).textContent).toBe("Gone");
  expect((dialog.getByRole("radio", { name: "Need" })).getAttribute("aria-checked")).toBe("true");
  fireEvent.change(name, { target: { value: "Radio" } });
  await choose(await dialog.findByRole("combobox", { name: "Category" }), "Subscriptions");
  fireEvent.click(dialog.getByRole("button", { name: "Save bill" }));
  await waitFor(() => expect(saved(2)).toMatchObject({ name: "Radio", categoryId: 9, owner: "Gone", amountCents: 1200 }));
});

test("a refused save keeps the form and what was typed", async () => {
  backend.failOnce("update_bill", { kind: "Database", message: "disk full" });
  renderPage();
  await table();
  press("Edit Music");
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("Bill"), { target: { value: "Radio" } });
  fireEvent.click(dialog.getByRole("button", { name: "Save bill" }));
  expect(await dialog.findByText("disk full")).toBeTruthy();
  expect((dialog.getByLabelText("Bill") as HTMLInputElement).value).toBe("Radio");
});

test("removing a bill asks first", async () => {
  renderPage();
  await table();
  press("Edit Music");
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove bill" }));
  const confirm = within(await screen.findByRole("alertdialog", { name: "Remove Music?" }));
  expect(saved(2)).toBeTruthy();
  fireEvent.click(confirm.getByRole("button", { name: "Remove bill" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(bills().map((b) => b.name)).toEqual(["Rent", "Video"]);
  await waitFor(() => expect(screen.queryByRole("textbox", { name: "Amount for Music" })).toBeNull());
});

test("bills with no category sit last under Uncategorized with a dash for real", async () => {
  backend.set("budget_bills", { "2026-10": [bill(4, "Old gym", { categoryId: null }), bill(2, "Music")] });
  renderPage();
  const texts = await rowTexts();
  expect(texts[2]).toBe("Uncategorized$12.00—No real amount");
  expect(texts[3]).toContain("Old gym");
});
