import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { TransactionLines } from "@/components/transaction-lines";
import { backend, renderWithClient, settle } from "@/test-setup";
import type { Category } from "@/types/bindings/Category";
import type { SaveTransactionLinesRequest } from "@/types/bindings/SaveTransactionLinesRequest";
import type { Transaction } from "@/types/bindings/Transaction";
import type { TransactionLine } from "@/types/bindings/TransactionLine";

const category = (id: number, name: string): Category => ({
  id,
  name,
  description: "",
  kind: "spending",
  sortOrder: id,
  rowCount: 0,
  nicknameCount: 0,
  budgetMonthCount: 0,
  cardPayment: false,
  builtIn: false,
});
const categories = [category(4, "Groceries"), category(5, "Dining out"), category(6, "Tip")];
const row: Transaction = {
  id: 1,
  importId: 1,
  accountId: 1,
  accountName: "Checking",
  postedDate: "2026-10-31",
  amountCents: -10000,
  description: "WALMART",
  memo: null,
  transactionType: null,
  runningBalanceCents: null,
  nickname: null,
  categoryId: 5,
  category: "Dining out",
  setBy: "user",
  reviewed: true,
  note: null,
  linkedAccount: null,
  lineCount: 0,
  attachmentCount: 0,
  discrepancyCents: 0,
};
const milk: TransactionLine = { name: "Milk", amountCents: 400, categoryId: 4 };

let stored: TransactionLine[];
let saves: SaveTransactionLinesRequest[];
beforeEach(() => {
  stored = [];
  saves = [];
  backend.set("list_categories", categories);
  backend.on("list_transaction_lines", () => stored);
  backend.on("save_transaction_lines", (request: SaveTransactionLinesRequest) => {
    saves.push(request);
    stored = request.lines.map((line) => ({ name: line.name, amountCents: Math.round(Number(line.amount.replace(/[$,]/g, "")) * 100), categoryId: line.categoryId }));
    return null;
  });
});

const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) => fireEvent.change(input(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const discrepancy = () => screen.queryByRole("group", { name: "Discrepancy" });
const renderLines = (changes: Partial<Transaction> = {}) => renderWithClient(<TransactionLines row={{ ...row, ...changes }} />);

test("an unsplit row opens to \"Not split\" with a Split into lines button", async () => {
  renderLines();
  expect(await screen.findByText("Not split")).toBeTruthy();
  expect(screen.queryByLabelText("Line 1 name")).toBeNull();
  press("Split into lines");
  expect(input("Line 1 name").value).toBe("");
  expect(input("Line 1 amount").value).toBe("");
  expect(screen.getByRole("button", { name: "Add line" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  expect(saves).toEqual([]);
});

test("a split row opens with its saved lines in order", async () => {
  stored = [milk, { name: "Coupon", amountCents: -100, categoryId: null }];
  renderLines();
  expect(await screen.findByLabelText("Line 1 name")).toBeTruthy();
  expect(screen.queryByText("Not split")).toBeNull();
  expect([input("Line 1 name").value, input("Line 1 amount").value]).toEqual(["Milk", "4.00"]);
  expect([input("Line 2 name").value, input("Line 2 amount").value]).toEqual(["Coupon", "-1.00"]);
  expect(screen.getByRole("combobox", { name: "Line 1 category" }).textContent).toBe("Groceries");
});

test("Add line adds a line that takes the transaction's category", async () => {
  stored = [milk];
  renderLines();
  await screen.findByLabelText("Line 1 name");
  press("Add line");
  expect(input("Line 2 name").value).toBe("");
  expect(input("Line 2 amount").value).toBe("");
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Line 2 category" }).textContent).toBe("Dining out"));
  expect(screen.getByRole("combobox", { name: "Line 1 category" }).textContent).toBe("Groceries");
});

test("a line can be given another category, and Account transfer is not offered", async () => {
  backend.set("list_categories", [...categories, { ...category(9, "Account transfer"), kind: "transfer", builtIn: true }]);
  stored = [milk];
  renderLines();
  await screen.findByLabelText("Line 1 name");
  fireEvent.click(await screen.findByRole("combobox", { name: "Line 1 category" }));
  expect(screen.queryByRole("option", { name: "Account transfer" })).toBeNull();
  fireEvent.click(await screen.findByRole("option", { name: "Tip" }));
  press("Save");
  await waitFor(() => expect(saves).toHaveLength(1));
  expect(saves[0].lines[0].categoryId).toBe(6);
});

test("nothing is stored until Save and Cancel drops the edits", async () => {
  stored = [milk];
  renderLines();
  await screen.findByLabelText("Line 1 name");
  type("Line 1 amount", "9.99");
  type("Line 1 name", "Oat milk");
  press("Add line");
  expect(saves).toEqual([]);

  press("Cancel");
  expect([input("Line 1 name").value, input("Line 1 amount").value]).toEqual(["Milk", "4.00"]);
  expect(screen.queryByLabelText("Line 2 name")).toBeNull();
  expect(saves).toEqual([]);

  type("Line 1 amount", "9.99");
  press("Save");
  await waitFor(() => expect(saves).toHaveLength(1));
  expect(saves[0]).toEqual({ transactionId: 1, lines: [{ name: "Milk", amount: "9.99", categoryId: 4 }] });
});

test("Cancel on an unsplit row goes back to Not split", async () => {
  renderLines();
  await screen.findByText("Not split");
  press("Split into lines");
  type("Line 1 name", "Draft");
  press("Cancel");
  expect(screen.getByText("Not split")).toBeTruthy();
  expect(screen.queryByLabelText("Line 1 name")).toBeNull();
  expect(saves).toEqual([]);
});

test("deleting every line and saving makes the row unsplit", async () => {
  stored = [milk, { name: "Bread", amountCents: 250, categoryId: null }];
  renderLines();
  await screen.findByLabelText("Line 1 name");
  press("Remove line 2");
  expect(screen.queryByLabelText("Line 2 name")).toBeNull();
  press("Remove line 1");
  expect(screen.queryByLabelText("Line 1 name")).toBeNull();
  expect(saves).toEqual([]);
  press("Save");
  await waitFor(() => expect(saves).toHaveLength(1));
  expect(saves[0]).toEqual({ transactionId: 1, lines: [] });
  expect(await screen.findByText("Not split")).toBeTruthy();
});

test("an unreadable amount blocks Save with an error on that field", async () => {
  stored = [milk];
  renderLines();
  await screen.findByLabelText("Line 1 name");
  for (const bad of ["abc", "1.005", ""]) {
    type("Line 1 amount", bad);
    press("Save");
    expect(input("Line 1 amount").getAttribute("aria-invalid"), bad).toBe("true");
    expect(document.getElementById(input("Line 1 amount").getAttribute("aria-describedby")!)?.textContent, bad).toBeTruthy();
  }
  await settle();
  expect(saves).toEqual([]);

  type("Line 1 amount", "5");
  expect(input("Line 1 amount").getAttribute("aria-invalid")).not.toBe("true");
  press("Save");
  await waitFor(() => expect(saves).toHaveLength(1));
});

test("an empty name blocks Save with an error on that field", async () => {
  stored = [milk];
  renderLines();
  await screen.findByLabelText("Line 1 name");
  type("Line 1 name", "   ");
  press("Save");
  expect(input("Line 1 name").getAttribute("aria-invalid")).toBe("true");
  type("Line 1 name", "x".repeat(101));
  press("Save");
  expect(input("Line 1 name").getAttribute("aria-invalid")).toBe("true");
  await settle();
  expect(saves).toEqual([]);
});

test("a negative amount is accepted as a discount", async () => {
  stored = [milk, { name: "Coupon", amountCents: 100, categoryId: null }];
  renderLines();
  await screen.findByLabelText("Line 2 name");
  type("Line 2 amount", "-1.00");
  expect(input("Line 2 amount").getAttribute("aria-invalid")).not.toBe("true");
  press("Save");
  await waitFor(() => expect(saves).toHaveLength(1));
  expect(saves[0].lines[1].amount).toBe("-1.00");
  type("Line 2 amount", "$-2.50");
  press("Save");
  await waitFor(() => expect(saves).toHaveLength(2));
});

test("the Discrepancy last line updates as you type, positive when short, negative when over, hidden at zero", async () => {
  stored = [milk];
  renderLines();
  await screen.findByLabelText("Line 1 name");
  expect(within(discrepancy()!).getByText("$96.00")).toBeTruthy();

  type("Line 1 amount", "100.00");
  expect(discrepancy()).toBeNull();

  type("Line 1 amount", "105.00");
  expect(within(discrepancy()!).getByText("-$5.00")).toBeTruthy();

  press("Add line");
  type("Line 2 amount", "-5.00");
  expect(discrepancy()).toBeNull();

  type("Line 1 amount", "abc");
  expect(screen.queryByText("NaN")).toBeNull();
});

test("an amount typed with surrounding spaces counts in the Discrepancy as its trimmed value", async () => {
  stored = [milk];
  renderLines();
  await screen.findByLabelText("Line 1 name");
  type("Line 1 amount", " 5.00 ");
  expect(within(discrepancy()!).getByText("$95.00")).toBeTruthy();
});

test("the line name and amount fields have visible labels tied to their inputs", async () => {
  stored = [milk];
  renderLines();
  await screen.findByLabelText("Line 1 name");
  const tied = (text: string, field: HTMLInputElement) =>
    screen.getAllByText(text).some((el) => {
      const id = el.id;
      return (el as HTMLLabelElement).control === field || (id !== "" && [field.getAttribute("aria-labelledby"), field.getAttribute("aria-describedby")].some((v) => v?.split(" ").includes(id)));
    });
  expect(tied("Name", input("Line 1 name"))).toBe(true);
  expect(tied("Amount", input("Line 1 amount"))).toBe(true);
});

test("an income row's Discrepancy uses the same rule", async () => {
  stored = [{ name: "Base", amountCents: 3000, categoryId: 4 }];
  renderLines({ amountCents: 5000 });
  await screen.findByLabelText("Line 1 name");
  expect(within(discrepancy()!).getByText("$20.00")).toBeTruthy();
});

test("the Discrepancy shows in the transaction's category and follows a category change", async () => {
  stored = [milk];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const show = (changes: Partial<Transaction>) => (
    <QueryClientProvider client={client}>
      <TransactionLines row={{ ...row, ...changes }} />
    </QueryClientProvider>
  );
  const { rerender } = render(show({}));
  await screen.findByLabelText("Line 1 name");
  expect(within(discrepancy()!).getByText("Dining out")).toBeTruthy();

  rerender(show({ categoryId: 6, category: "Tip" }));
  expect(within(discrepancy()!).getByText("Tip")).toBeTruthy();
  expect(within(discrepancy()!).queryByText("Dining out")).toBeNull();
  expect(screen.getByRole("combobox", { name: "Line 1 category" }).textContent).toBe("Groceries");
});

test("a row with a discrepancy shows the warning note and Save still goes through", async () => {
  stored = [milk];
  renderLines();
  await screen.findByLabelText("Line 1 name");
  expect(screen.getByText(/don't add up/i)).toBeTruthy();
  press("Save");
  await waitFor(() => expect(saves).toHaveLength(1));

  type("Line 1 amount", "100.00");
  expect(screen.queryByText(/don't add up/i)).toBeNull();
});

test("a save error shows in an alert and keeps the draft; a busy save ignores a second press", async () => {
  stored = [milk];
  renderLines();
  await screen.findByLabelText("Line 1 name");
  type("Line 1 amount", "7.00");
  backend.failOnce("save_transaction_lines", { kind: "Validation", message: "This transaction is part of a linked transfer; unlink it first." });
  press("Save");
  expect((await screen.findByRole("alert")).textContent).toContain("unlink it first");
  expect(input("Line 1 amount").value).toBe("7.00");
  expect(saves).toEqual([]);

  const release = backend.hold("save_transaction_lines");
  press("Save");
  await settle();
  expect(screen.getByRole("button", { name: "Save" }).getAttribute("aria-disabled")).toBe("true");
  press("Save");
  release();
  await waitFor(() => expect(saves).toHaveLength(1));
  await settle();
  expect(saves).toHaveLength(1);
  expect(screen.queryByRole("alert")).toBeNull();
});

test("saving refreshes the ledger", async () => {
  stored = [milk];
  const { client } = renderLines();
  await screen.findByLabelText("Line 1 name");
  const refetch = vi.spyOn(client, "invalidateQueries");
  press("Save");
  await waitFor(() => expect(saves).toHaveLength(1));
  await waitFor(() => expect(refetch).toHaveBeenCalledWith({ queryKey: ["ledger"] }));
});

test("loading shows a skeleton, a load error shows a retry", async () => {
  const release = backend.hold("list_transaction_lines");
  renderLines();
  await settle();
  expect(document.querySelector('[data-slot="skeleton"]')).not.toBeNull();
  expect(screen.queryByText("Not split")).toBeNull();
  release();
  expect(await screen.findByText("Not split")).toBeTruthy();
});

test("a load error offers Try again", async () => {
  backend.fail("list_transaction_lines", { kind: "Database", message: "disk on fire" });
  renderLines();
  expect((await screen.findByRole("alert")).textContent).toContain("disk on fire");
  backend.on("list_transaction_lines", () => []);
  press("Try again");
  expect(await screen.findByText("Not split")).toBeTruthy();
});

test("each line's category select has a visible Category label", async () => {
  renderLines();
  await screen.findByText("Not split");
  press("Split into lines");
  const label = screen.getByText("Category", { selector: "label" });
  expect(label.className).not.toContain("sr-only");
  expect(label.getAttribute("for")).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "Line 1 category" }).id).toBe(label.getAttribute("for"));
  expect(label.closest("div")!.className).toContain("flex-col");
});
