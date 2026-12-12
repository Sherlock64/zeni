import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { CsvLayoutsCard } from "@/components/csv-layouts-card";
import type { CsvLayout } from "@/types/bindings/CsvLayout";
import { backend, deferred, renderWithClient, settle } from "@/test-setup";

function choose(dialog: HTMLElement, field: string, option: string) {
  fireEvent.keyDown(within(dialog).getByRole("combobox", { name: field }), { key: "Enter" });
  fireEvent.keyDown(screen.getByRole("option", { name: option }), { key: "Enter" });
}

const bank: CsvLayout = {
  id: 1,
  name: "Example Bank",
  headers: ["posting date", "amount", "description", "balance", "extended description"],
  mapping: {
    dateFormat: "MM/DD/YYYY",
    postedDate: 0,
    description: 2,
    amount: { kind: "signed", column: 1 },
    transactionId: null,
    memo: null,
    transactionType: null,
    runningBalance: 3,
    postingStatus: null,
    bankCategory: null,
  },
  accountId: 1,
  severalAccounts: false,
};
const card: CsvLayout = {
  ...bank,
  id: 2,
  name: "Sample card",
  headers: ["date", "description", "debit", "credit"],
  mapping: { ...bank.mapping, dateFormat: "YYYY-MM-DD", description: 1, amount: { kind: "split", debit: 2, credit: 3 }, runningBalance: null },
  accountId: null,
  severalAccounts: true,
};

beforeEach(() => backend.set("list_csv_layouts", [bank, card]));
const renderCard = () => renderWithClient(<CsvLayoutsCard />);

async function openEdit() {
  renderCard();
  fireEvent.click(await screen.findByRole("button", { name: "Edit Example Bank" }));
  return screen.getByRole("dialog", { name: "Edit Example Bank" });
}

test("lists each layout with a mapping summary", async () => {
  renderCard();
  expect(screen.getByRole("status").textContent).toBe("Loading saved layouts…");
  expect(await screen.findByText("Example Bank")).toBeTruthy();
  screen.getByText("Date in posting date (MM/DD/YYYY), amount in amount, description in description");
  screen.getByText("Date in date (YYYY-MM-DD), debit in debit, credit in credit, description in description");
  expect(screen.getByRole("status").textContent).toBe("");
});

test("shows the account each layout is used for", async () => {
  const unused: CsvLayout = { ...bank, id: 3, name: "Unused bank", accountId: null, severalAccounts: false };
  backend.set("list_csv_layouts", [bank, card, unused]);
  renderCard();
  const row = async (name: string) => (await screen.findByText(name)).closest("li")!;
  expect(within(await row("Example Bank")).getByText("Checking")).toBeTruthy();
  expect(within(await row("Sample card")).getByText("Several accounts")).toBeTruthy();
  expect(within(await row("Unused bank")).getByText("No account yet")).toBeTruthy();
});

test("shows the empty state", async () => {
  backend.set("list_csv_layouts", []);
  renderCard();
  expect(await screen.findByText("No saved layouts yet")).toBeTruthy();
  screen.getByText("Importing a CSV file saves its layout.");
});

test("shows a load error and retries", async () => {
  const retried = deferred<CsvLayout[]>();
  backend.on("list_csv_layouts", () => retried.promise).failOnce("list_csv_layouts", { kind: "Database", message: "disk gone" });
  renderCard();
  expect(await screen.findByText("Couldn't load saved layouts")).toBeTruthy();
  const retry = screen.getByRole("button", { name: "Try again" });
  fireEvent.click(retry);
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Retrying…"));
  expect(retry.getAttribute("aria-disabled")).toBe("true");
  expect(retry.isConnected).toBe(true);
  fireEvent.click(retry);
  expect(retry.getAttribute("aria-disabled")).toBe("true");
  retried.resolve([bank]);
  expect(await screen.findByText("Example Bank")).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "CSV layouts" })));
});

test("edit saves the trimmed name, once while busy, then closes and lists it", async () => {
  const release = backend.hold("update_csv_layout");
  const dialog = await openEdit();
  const name = within(dialog).getByRole("textbox", { name: "Layout name" }) as HTMLInputElement;
  expect(name.value).toBe("Example Bank");
  expect(name.getAttribute("aria-required")).toBe("true");
  fireEvent.change(name, { target: { value: "  My bank  " } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save layout" }));
  const busy = await within(dialog).findByRole("button", { name: "Saving…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(busy);
  expect(within(dialog).getByRole("button", { name: "Saving…" })).toBe(busy);
  release();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("status").textContent).toBe("Saved layout My bank.");
  expect(await screen.findByRole("button", { name: "Edit My bank" })).toBeTruthy();
  expect(screen.getByText("Date in posting date (MM/DD/YYYY), amount in amount, description in description")).toBeTruthy();
});

test("edit saves changed columns, a cleared optional column and a new date format", async () => {
  const dialog = await openEdit();
  choose(dialog, "Description", "extended description");
  choose(dialog, "Running balance", "Not mapped");
  choose(dialog, "Date format", "YYYY-MM-DD");
  fireEvent.click(within(dialog).getByRole("button", { name: "Save layout" }));
  expect(await screen.findByText("Date in posting date (YYYY-MM-DD), amount in amount, description in extended description")).toBeTruthy();
  expect((backend.get("list_csv_layouts") as CsvLayout[])[0].mapping).toEqual({
    ...bank.mapping,
    dateFormat: "YYYY-MM-DD",
    description: 4,
    runningBalance: null,
  });
});

test("a failed submit focuses the first invalid field in form order", async () => {
  const dialog = await openEdit();
  fireEvent.click(within(dialog).getByRole("radio", { name: "Debit and credit columns" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Save layout" }));
  await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole("combobox", { name: "Debit column" })));

  fireEvent.change(within(dialog).getByRole("textbox", { name: "Layout name" }), { target: { value: "" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save layout" }));
  await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole("textbox", { name: "Layout name" })));
  expect(backend.get("list_csv_layouts")).toEqual([bank, card]);
});

test("edit with an empty name shows a field error and saves nothing", async () => {
  const dialog = await openEdit();
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Layout name" }), { target: { value: " " } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save layout" }));
  expect(await within(dialog).findByText("Enter a layout name.")).toBeTruthy();
  expect(backend.get("list_csv_layouts")).toEqual([bank, card]);
});

test("an update error stays in the edit dialog", async () => {
  backend.fail("update_csv_layout", { kind: "Validation", message: "Choose a different column for each role." });
  const dialog = await openEdit();
  fireEvent.click(within(dialog).getByRole("button", { name: "Save layout" }));
  expect(await within(dialog).findByText("Couldn't save the layout")).toBeTruthy();
  within(dialog).getByText("Nothing was saved. Check the name and the chosen columns, then try again.");
  expect(screen.getByRole("dialog")).toBe(dialog);

  fireEvent.change(within(dialog).getByRole("textbox", { name: "Layout name" }), { target: { value: "Renamed" } });
  expect(within(dialog).queryByText("Couldn't save the layout")).toBeNull();
});

test("cancelling edit saves nothing and returns focus to its Edit button", async () => {
  const dialog = await openEdit();
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Layout name" }), { target: { value: "Changed" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await settle();
  screen.getByText("Example Bank");
  expect(screen.queryByText("Changed")).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit Example Bank" })));
});

test("delete confirms that imported transactions stay, deletes once while busy, then drops the row", async () => {
  const release = backend.hold("delete_csv_layout");
  renderCard();
  fireEvent.click(await screen.findByRole("button", { name: "Delete Sample card" }));
  const dialog = screen.getByRole("alertdialog", { name: "Delete this layout?" });
  within(dialog).getByText(/Transactions you imported with it stay as they are/);
  fireEvent.click(within(dialog).getByRole("button", { name: "Delete layout" }));
  const busy = await within(dialog).findByRole("button", { name: "Deleting…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(busy);
  expect(within(dialog).getByRole("button", { name: "Deleting…" })).toBe(busy);
  release();
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await waitFor(() => expect(screen.queryByText("Sample card")).toBeNull());
  expect(screen.getByText("Example Bank")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("Deleted layout Sample card.");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "CSV layouts" })));
});

test("a failed delete keeps the dialog open with the error and changes nothing", async () => {
  backend.fail("delete_csv_layout", { kind: "NotFound", message: "No layout with that id." });
  renderCard();
  fireEvent.click(await screen.findByRole("button", { name: "Delete Example Bank" }));
  const dialog = screen.getByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Delete layout" }));
  expect(await within(dialog).findByText("Couldn't delete the layout")).toBeTruthy();
  expect(screen.getByRole("alertdialog")).toBe(dialog);
  expect(screen.getByText("Example Bank", { ignore: "[role=alertdialog] *" })).toBeTruthy();
  expect(screen.queryByText(/Deleted layout/)).toBeNull();
});

test("cancelling delete keeps the layout", async () => {
  renderCard();
  fireEvent.click(await screen.findByRole("button", { name: "Delete Example Bank" }));
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(backend.get("list_csv_layouts")).toEqual([bank, card]);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Delete Example Bank" })));
});

test("the title has an info icon and keeps its heading name", async () => {
  renderCard();
  expect(await screen.findByRole("button", { name: "About CSV layouts" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "CSV layouts", level: 2 })).toBeTruthy();
});
