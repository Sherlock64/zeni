import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { BudgetPage } from "@/pages/budget";
import { backend, renderWithClient, settle } from "@/test-setup";
import type { Bill } from "@/types/bindings/Bill";
import type { FakePlan } from "@/types/command";

window.scrollTo = () => {};

const accounts = [
  { id: 1, name: "Checking", kind: "checking", owner: "Sam", bankName: "Bank" },
  { id: 2, name: "Nest", kind: "savings", owner: "Alex", bankName: "Bank" },
];
const bill = (id: number, billType: Bill["billType"], amountCents: number): Bill => ({
  id,
  name: `Bill ${id}`,
  billType,
  owner: "Sam",
  amountCents,
  categoryId: null,
});
const plan = (owner: string, kind: FakePlan["kind"], amountCents: number): FakePlan => ({ owner, kind, amountCents });
const planned = (savings: number, income: number) => ({
  "2026-10": [plan("Alex", "savings", savings), plan("Alex", "income", 100000), plan("Sam", "income", income - 100000)],
});

beforeEach(() =>
  backend
    .set("list_accounts", accounts)
    .set("budget_today", "2026-10")
    .set("budget_bills", { "2026-10": [bill(1, "need", 150000), bill(2, "want", 25000)] })
    .set("budget_spending", {})
    .set("budget_plans", planned(60000, 400000))
    .set("budget_real", {
      "2026-10": [
        { owner: "Alex", savedCents: -4000, receivedCents: 99000 },
        { owner: "Sam", savedCents: 10000, receivedCents: 250000 },
      ],
    }),
);

function renderPage() {
  const root = createRootRoute();
  const budget = createRoute({ getParentRoute: () => root, path: "/budget", component: BudgetPage });
  const router = createRouter({ routeTree: root.addChildren([budget]), history: createMemoryHistory({ initialEntries: ["/budget"] }) });
  return renderWithClient(<RouterProvider router={router as never} />);
}

const plans = (month = "2026-10") => (backend.get("budget_plans") as Record<string, FakePlan[]>)[month];
const amountOf = (owner: string, kind: FakePlan["kind"]) => plans().find((p) => p.owner === owner && p.kind === kind)?.amountCents;
const card = (name: "Savings" | "Income") => screen.findByRole("table", { name });
const group = (name: string) => screen.findByRole("group", { name });
const field = async (name: string) => (await screen.findByRole("textbox", { name })) as HTMLInputElement;
const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const errorOf = (control: HTMLElement) =>
  (control.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent).join(" ").trim();
const headersOf = async (name: "Savings" | "Income") => within(await card(name)).getAllByRole("columnheader").map((h) => h.textContent);
const ownersOf = async (name: "Savings" | "Income") => within(await card(name)).getAllByRole("rowheader").map((h) => h.textContent);
const rowOf = async (name: "Savings" | "Income", owner: string) => within(await card(name)).getByRole("rowheader", { name: owner }).closest("tr")!;
const shareOf = async (label: "Needs" | "Wants" | "Savings") => {
  const text = (await group("Planned split")).textContent!;
  return text.split(/(?=Needs|Wants|Savings)/).find((part) => part.startsWith(label));
};

test("each card has a row per account owner with the planned and the real amount", async () => {
  renderPage();
  expect(await headersOf("Savings")).toEqual(["Owner", "Planned", "Saved"]);
  expect(await headersOf("Income")).toEqual(["Owner", "Planned", "Received"]);
  expect(await ownersOf("Savings")).toEqual(["Alex", "Sam"]);
  expect(await ownersOf("Income")).toEqual(["Alex", "Sam"]);
  expect((await field("Planned savings for Alex")).value).toBe("600.00");
  expect((await field("Planned savings for Sam")).value).toBe("0.00");
  expect((await field("Planned income for Sam")).value).toBe("3000.00");
  expect((await rowOf("Savings", "Alex")).textContent).toContain("-$40.00");
  expect((await rowOf("Savings", "Sam")).textContent).toContain("$100.00");
  expect((await rowOf("Income", "Alex")).textContent).toContain("$990.00");
  expect((await rowOf("Income", "Sam")).textContent).toContain("$2,500.00");
});

test("the top bar shows saved and income beside their planned totals", async () => {
  renderPage();
  expect((await group("Saved")).textContent).toContain("$60.00");
  expect((await group("Saved")).textContent).toContain("of $600.00 planned");
  expect((await group("Income")).textContent).toContain("$3,490.00");
  expect((await group("Income")).textContent).toContain("of $4,000.00 planned");
});

test("the planned split shows each share beside its goal, and what is unplanned", async () => {
  renderPage();
  expect(await shareOf("Needs")).toMatch(/(?<!\d)38%/);
  expect(await shareOf("Needs")).toContain("goal 50%");
  expect(await shareOf("Wants")).toMatch(/(?<!\d)6%/);
  expect(await shareOf("Wants")).toContain("goal 30%");
  expect(await shareOf("Savings")).toMatch(/(?<!\d)15%/);
  expect(await shareOf("Savings")).toContain("goal 20%");
  expect((await group("Unplanned")).textContent).toContain("$1,650.00");
  expect((await group("Unplanned")).textContent).not.toContain("-");
});

test("a plan above income shows shares above 100% and a negative unplanned amount", async () => {
  backend.set("budget_plans", planned(60000, 100000));
  renderPage();
  expect(await shareOf("Needs")).toMatch(/(?<!\d)150%/);
  expect((await group("Unplanned")).textContent).toContain("-$1,350.00");
});

test("the cards also show in a month with no bills", async () => {
  backend.set("budget_bills", {});
  renderPage();
  expect(await screen.findByText("No bills planned yet")).toBeTruthy();
  expect(await card("Savings")).toBeTruthy();
  expect(await card("Income")).toBeTruthy();
});

test("the cards wait for the budget to load", async () => {
  const release = backend.hold("budget_month");
  renderPage();
  await screen.findByText("Loading the budget…");
  expect(screen.queryByRole("table", { name: "Savings" })).toBeNull();
  expect(screen.queryByRole("table", { name: "Income" })).toBeNull();
  release();
  expect(await card("Savings")).toBeTruthy();
});

test("the cards are left out when the budget fails to load", async () => {
  backend.failOnce("budget_month", { kind: "Database", message: "disk full" });
  renderPage();
  await screen.findByText("disk full");
  expect(screen.queryByRole("table", { name: "Savings" })).toBeNull();
  expect(screen.queryByRole("table", { name: "Income" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await card("Income")).toBeTruthy();
});

test("the cards and totals are left out while an account has no owner", async () => {
  backend.set("list_accounts", [{ ...accounts[0], owner: "" }, accounts[1]]);
  renderPage();
  await screen.findByText("Every account needs an owner");
  expect(screen.queryByRole("table", { name: "Savings" })).toBeNull();
  expect(screen.queryByRole("table", { name: "Income" })).toBeNull();
  for (const name of ["Saved", "Income", "Planned split", "Unplanned"]) expect(screen.queryByRole("group", { name })).toBeNull();
});

test("a planned amount saves on Enter and updates the totals and the split", async () => {
  renderPage();
  const input = await field("Planned savings for Sam");
  type(input, "$1,000");
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(amountOf("Sam", "savings")).toBe(100000));
  await waitFor(() => expect(input.value).toBe("1000.00"));
  await waitFor(async () => expect((await group("Saved")).textContent).toContain("of $1,600.00 planned"));
  expect(await shareOf("Savings")).toMatch(/(?<!\d)40%/);
  expect((await group("Unplanned")).textContent).toContain("$650.00");
});

test("a planned amount saves when the field is left, to that owner and card", async () => {
  renderPage();
  const input = await field("Planned income for Alex");
  type(input, "1200.5");
  fireEvent.blur(input);
  await waitFor(() => expect(amountOf("Alex", "income")).toBe(120050));
  expect(amountOf("Alex", "savings")).toBe(60000);
  expect(amountOf("Sam", "income")).toBe(300000);
});

test("Escape undoes what was typed before it is saved", async () => {
  renderPage();
  const input = await field("Planned savings for Alex");
  type(input, "900");
  fireEvent.keyDown(input, { key: "Escape" });
  expect(input.value).toBe("600.00");
  fireEvent.blur(input);
  await settle();
  expect(amountOf("Alex", "savings")).toBe(60000);
});

test("an amount that can't be read is not saved and says why", async () => {
  renderPage();
  const input = await field("Planned savings for Alex");
  type(input, "twelve");
  fireEvent.blur(input);
  await waitFor(() => expect(errorOf(input)).toBe("Enter an amount like 49.99."));
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(input.value).toBe("twelve");
  expect(amountOf("Alex", "savings")).toBe(60000);
  type(input, "-1");
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(errorOf(input)).toBe("The amount can't be below zero."));
  expect(amountOf("Alex", "savings")).toBe(60000);
});

test("a deleted owner with a planned amount keeps a row that can be changed to zero", async () => {
  backend.set("list_accounts", [accounts[0]]);
  renderPage();
  expect((await rowOf("Savings", "Alex")).textContent).toContain("$0.00");
  const input = await field("Planned savings for Alex");
  type(input, "0");
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(amountOf("Alex", "savings")).toBe(0));
});

test("an amount typed in another month is saved to the month on screen", async () => {
  renderPage();
  await card("Savings");
  fireEvent.click(screen.getByRole("button", { name: "Next month" }));
  await screen.findByRole("heading", { level: 2, name: "November 2026" });
  const input = await field("Planned savings for Alex");
  type(input, "700");
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(plans("2026-11").find((p) => p.owner === "Alex" && p.kind === "savings")?.amountCents).toBe(70000));
  expect(amountOf("Alex", "savings")).toBe(60000);
});

test("a planned amount is read-only while it saves and is sent once", async () => {
  const save = vi.fn(() => null);
  backend.on("set_planned_amount", save);
  renderPage();
  const input = await field("Planned savings for Alex");
  const release = backend.hold("set_planned_amount");
  type(input, "900");
  fireEvent.keyDown(input, { key: "Enter" });
  await settle();
  expect(input.readOnly).toBe(true);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(input.value).toBe("900");
  fireEvent.keyDown(input, { key: "Enter" });
  fireEvent.blur(input);
  await settle();
  release();
  await waitFor(() => expect(input.readOnly).toBe(false));
  await settle();
  expect(save).toHaveBeenCalledTimes(1);
});

test("a refused amount stays behind when the month changes", async () => {
  renderPage();
  await card("Savings");
  const show = async (button: "Next month" | "Previous month", heading: string) => {
    fireEvent.click(screen.getByRole("button", { name: button }));
    await screen.findByRole("heading", { level: 2, name: heading });
    await settle();
  };
  await show("Next month", "November 2026");
  await show("Previous month", "October 2026");
  const input = await field("Planned savings for Alex");
  type(input, "twelve");
  fireEvent.blur(input);
  await waitFor(() => expect(errorOf(input)).toBe("Enter an amount like 49.99."));
  await show("Next month", "November 2026");
  const november = await field("Planned savings for Alex");
  expect(november.value).toBe("600.00");
  expect(errorOf(november)).toBe("");
});
