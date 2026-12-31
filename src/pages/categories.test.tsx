import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { CategoriesPage } from "@/pages/categories";
import { backend, deferred, never, renderWithClient, settle } from "@/test-setup";
import type { Category } from "@/types/bindings/Category";

Element.prototype.getBoundingClientRect = function () {
  const row = (this as HTMLElement).closest<HTMLElement>("[data-sort-index]");
  const top = row ? Number(row.dataset.sortIndex) * 50 : 0;
  return { x: 0, y: top, top, left: 0, width: 400, height: 40, right: 400, bottom: top + 40, toJSON() {} } as DOMRect;
};

const category = (id: number, name: string, extra: Partial<Category> = {}): Category => ({
  id,
  name,
  description: `${name} things`,
  kind: "spending",
  sortOrder: id,
  rowCount: 0,
  nicknameCount: 0,
  budgetMonthCount: 0,
  builtIn: false,
  cardPayment: false,
  ...extra,
});
const housing = category(1, "Housing", { rowCount: 3, nicknameCount: 1 });
const groceries = category(2, "Groceries");
const paycheck = category(3, "Paycheck", { kind: "income" });
const idle = { running: null, last: null };
const invokeError = { kind: "Invoke", message: "not running in Tauri" } as const;

beforeEach(() => backend.set("list_categories", [housing, groceries, paycheck]).set("job_status", idle));
const saved = () => backend.get("list_categories") as Category[];

const renderPage = () =>
  renderWithClient(
    <main>
      <CategoriesPage />
    </main>,
  );

const rows = () => within(screen.getByRole("list", { name: "Categories" })).getAllByRole("listitem");

test("lists each category with its kind and description", async () => {
  renderPage();
  await screen.findByText("Housing");
  expect(rows().map((row) => row.textContent)).toEqual([
    "HousingSpendingHousing things",
    "GroceriesSpendingGroceries things",
    "PaycheckIncomePaycheck things",
  ]);
  expect(screen.getByRole("button", { name: "Move Groceries, position 2 of 3" })).toBeTruthy();
  expect(screen.getByText("A clear description helps the model pick this category.")).toBeTruthy();
});

test("shows a skeleton while loading, then the empty state", async () => {
  const loaded = deferred<Category[]>();
  backend.on("list_categories", () => loaded.promise);
  renderPage();
  expect(screen.getByText("Loading categories…")).toBeTruthy();
  await act(async () => loaded.resolve([]));
  expect(await screen.findByText("No categories yet.")).toBeTruthy();
});

test("a load error offers a retry, which keeps the error if it fails again", async () => {
  backend.fail("list_categories", invokeError);
  renderPage();
  expect(await screen.findByText("Couldn't load categories")).toBeTruthy();
  backend.on("list_categories", never);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  const busy = await screen.findByRole("button", { name: "Trying again…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByText("Couldn't load categories")).toBeTruthy();
});

test("a retry that fails again still shows the error", async () => {
  backend.fail("list_categories", invokeError);
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await screen.findByRole("button", { name: "Trying again…" });
  await screen.findByRole("button", { name: "Try again" });
  expect(screen.getByText("Couldn't load categories")).toBeTruthy();
});

test("a retry that succeeds shows the list and focuses the heading", async () => {
  backend.failOnce("list_categories", invokeError);
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await screen.findByText("Housing");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })));
});

test("adds a category once while busy, shows Saved. and lists it", async () => {
  const release = backend.hold("add_category");
  renderPage();
  await screen.findByText("Housing");
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Pets" } });
  fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Vet and food" } });
  fireEvent.click(screen.getByRole("radio", { name: "Transfer" }));
  fireEvent.click(screen.getByRole("button", { name: "Add category" }));
  const busy = await screen.findByRole("button", { name: "Saving…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(busy);
  release();
  expect(await screen.findByText("Saved.")).toBeTruthy();
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("");
  await waitFor(() => expect(rows().map((row) => row.textContent)).toContain("PetsTransferVet and food"));
  expect(rows()).toHaveLength(4);
});

test.each([
  ["Enter a category name.", "Name"],
  ["Use at most 40 characters.", "Name"],
  ["A category named Housing already exists.", "Name"],
  ["Use at most 200 characters.", "Description"],
])("shows %s under the %s field", async (message, label) => {
  backend.fail("add_category", { kind: "Validation", message });
  renderPage();
  await screen.findByText("Housing");
  fireEvent.click(screen.getByRole("button", { name: "Add category" }));
  const input = screen.getByLabelText(label);
  await waitFor(() => expect(input.getAttribute("aria-invalid")).toBe("true"));
  expect((input.getAttribute("aria-describedby") ?? "").split(" ")).toContain(screen.getByText(message).id);
  expect(document.activeElement).toBe(input);
  expect(screen.queryByRole("alert")).toBeNull();
});

test("the Description info hint stays and describes the field while its save error shows", async () => {
  backend.fail("add_category", { kind: "Validation", message: "Use at most 200 characters." });
  renderPage();
  await screen.findByText("Housing");
  fireEvent.click(screen.getByRole("button", { name: "Add category" }));
  const input = screen.getByLabelText("Description");
  await waitFor(() => expect(input.getAttribute("aria-invalid")).toBe("true"));
  expect(screen.getByRole("button", { name: "About Description" })).toBeTruthy();
  const hint = screen.getByText("A clear description helps the model pick this category.");
  expect((input.getAttribute("aria-describedby") ?? "").split(" ")).toContain(hint.id);
});

test("other save errors show in an alert", async () => {
  backend.fail("add_category", { kind: "Busy", message: "Wait for categorizing to finish." });
  renderPage();
  await screen.findByText("Housing");
  fireEvent.click(screen.getByRole("button", { name: "Add category" }));
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't save the category")).toBeTruthy();
  expect(within(alert).getByText("Wait for categorizing to finish.")).toBeTruthy();
});

test("a Validation error about no field shows in the alert and keeps the entries", async () => {
  backend.fail("add_category", { kind: "Validation", message: "Pick a kind." });
  renderPage();
  await screen.findByText("Housing");
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Pets" } });
  fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Vet and food" } });
  fireEvent.click(screen.getByRole("radio", { name: "Income" }));
  fireEvent.click(screen.getByRole("button", { name: "Add category" }));
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't save the category")).toBeTruthy();
  expect(within(alert).getByText("Pick a kind.")).toBeTruthy();
  expect(within(alert).getByText("Nothing was saved. Check your entries, then save again.")).toBeTruthy();
  expect(screen.getByLabelText("Name").getAttribute("aria-invalid")).not.toBe("true");
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Pets");
  expect((screen.getByLabelText("Description") as HTMLInputElement).value).toBe("Vet and food");
  expect(screen.getByRole("radio", { name: "Income" }).getAttribute("aria-checked")).toBe("true");
  expect(screen.getByRole("button", { name: "Add category" })).toBeTruthy();
});

test("edits a category, then goes back to adding and focuses its Edit button", async () => {
  renderPage();
  const edit = await screen.findByRole("button", { name: "Edit Groceries" });
  fireEvent.click(edit);
  expect(screen.getByRole("heading", { name: "Edit Groceries" })).toBeTruthy();
  const name = screen.getByLabelText("Name") as HTMLInputElement;
  expect(name.value).toBe("Groceries");
  expect(document.activeElement).toBe(name);
  fireEvent.change(name, { target: { value: "Food" } });
  fireEvent.click(screen.getByRole("radio", { name: "Income" }));
  fireEvent.click(screen.getByRole("button", { name: "Save category" }));
  await screen.findByText("Saved.");
  expect(screen.getByRole("heading", { name: "Add a category" })).toBeTruthy();
  expect(name.value).toBe("");
  const food = await screen.findByRole("button", { name: "Edit Food" });
  expect(rows()[1].textContent).toBe("FoodIncomeGroceries things");
  expect(document.activeElement).toBe(food);
});

test("Cancel while editing clears the form and returns focus", async () => {
  renderPage();
  const edit = await screen.findByRole("button", { name: "Edit Housing" });
  fireEvent.click(edit);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("heading", { name: "Add a category" })).toBeTruthy();
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("");
  expect(document.activeElement).toBe(edit);
});

const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

async function moveFirstDownByKeyboard() {
  const handle = await screen.findByRole("button", { name: "Move Housing, position 1 of 3" });
  handle.focus();
  fireEvent.keyDown(handle, { code: "Space" });
  await tick();
  fireEvent.keyDown(handle, { code: "ArrowDown" });
  await tick();
  fireEvent.keyDown(handle, { code: "Space" });
  await tick();
}

test("reorders by keyboard, saves the order and announces the move", async () => {
  renderPage();
  await moveFirstDownByKeyboard();
  await waitFor(() => expect(rows()[0].textContent).toContain("Groceries"));
  expect(saved().map((c) => c.name)).toEqual(["Groceries", "Housing", "Paycheck"]);
  expect(screen.getAllByText("Moved Housing to position 2 of 3.").length).toBeGreaterThan(0);
});

test("a failed reorder puts the order back and says so", async () => {
  backend.fail("reorder_categories", invokeError);
  renderPage();
  await moveFirstDownByKeyboard();
  expect(await screen.findByText("Couldn't save the order. Try again.")).toBeTruthy();
  await waitFor(() => expect(rows()[0].textContent).toContain("Housing"));
});

test("dismissing the reorder error moves focus to the list", async () => {
  backend.fail("reorder_categories", invokeError);
  renderPage();
  await moveFirstDownByKeyboard();
  await screen.findByText("Couldn't save the order. Try again.");
  const dismiss = screen.getByRole("button", { name: "Dismiss error" });
  dismiss.focus();
  fireEvent.click(dismiss);
  await waitFor(() => expect(screen.queryByText("Couldn't save the order. Try again.")).toBeNull());
  expect(document.activeElement).toBe(screen.getByRole("list", { name: "Categories" }));
});

test("deleting an unused category asks to confirm, then deletes it", async () => {
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Delete Groceries" }));
  const dialog = await screen.findByRole("alertdialog", { name: "Delete Groceries?" });
  expect(within(dialog).queryByText("Move them to")).toBeNull();
  fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await waitFor(() => expect(screen.queryByText("Groceries")).toBeNull());
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
});

test("cancelling a delete returns focus to its button", async () => {
  renderPage();
  const remove = await screen.findByRole("button", { name: "Delete Groceries" });
  fireEvent.click(remove);
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(document.activeElement).toBe(remove);
  expect(saved()).toHaveLength(3);
});

test("during a categorize run every edit control is disabled and says why", async () => {
  backend.set("job_status", {
    running: { kind: "categorizeNow", label: "Categorize now", done: 1, total: 9 },
    last: null,
  });
  renderPage();
  const notice = await screen.findByText(/^Wait for categorizing to finish\./);
  await screen.findByText("Housing");
  const controls = [
    screen.getByRole("button", { name: "Add category" }),
    screen.getByRole("button", { name: "Edit Housing" }),
    screen.getByRole("button", { name: "Delete Housing" }),
    screen.getByRole("button", { name: "Move Housing, position 1 of 3" }),
  ];
  for (const control of controls) {
    expect(control.getAttribute("aria-disabled")).toBe("true");
    expect(control.getAttribute("aria-describedby")).toContain(notice.id);
  }
  expect((screen.getByLabelText("Name") as HTMLInputElement).readOnly).toBe(true);
  expect(screen.getByRole("radio", { name: "Income" }).hasAttribute("disabled")).toBe(true);

  for (const control of controls.slice(0, 3)) fireEvent.click(control);
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.getByRole("heading", { name: "Add a category" })).toBeTruthy();
  await moveFirstDownByKeyboard();
  await settle();
  expect(saved()).toEqual([housing, groceries, paycheck]);
  expect(rows()[0].textContent).toContain("Housing");
});

test("a download does not lock the categories", async () => {
  backend.set("job_status", {
    running: { kind: "download", label: "Download phi4-mini", done: 1, total: 9 },
    last: null,
  });
  renderPage();
  await screen.findByText("Housing");
  await settle();
  expect(screen.queryByText(/^Wait for categorizing to finish\./)).toBeNull();
  expect(screen.getByRole("button", { name: "Edit Housing" }).getAttribute("aria-disabled")).toBe("false");
});

test("a built-in row shows Built in with no Edit or Delete and a grip", async () => {
  const tip = category(10, "Tip", { builtIn: true });
  backend.set("list_categories", [groceries, category(9, "Account transfer", { kind: "transfer", builtIn: true }), tip]);
  renderPage();
  await screen.findByText("Tip");
  expect(screen.getAllByText("Built in")).toHaveLength(2);
  for (const name of ["Account transfer", "Tip"]) {
    expect(screen.queryByRole("button", { name: `Edit ${name}` })).toBeNull();
    expect(screen.queryByRole("button", { name: `Delete ${name}` })).toBeNull();
  }
  expect(screen.getByRole("button", { name: "Move Tip, position 3 of 3" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Edit Groceries" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Delete Groceries" })).toBeTruthy();
});

test("the category description keeps its help as the field's description, with an info icon", async () => {
  renderPage();
  await screen.findByText("Housing");
  const field = screen.getByRole("textbox", { name: "Description" });
  const described = field.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)!.textContent);
  expect(described).toContain("A clear description helps the model pick this category.");
  expect(screen.getByRole("button", { name: "About Description" })).toBeTruthy();
});

test("each category row shows its name as a pill", async () => {
  renderPage();
  const name = await screen.findByText("Groceries", { selector: "[data-slot='category-pill'] *, [data-slot='category-pill']" });
  expect(name.closest("li")).toBeTruthy();
});

test("a category row's pill name is readable in full through its title", async () => {
  renderPage();
  await screen.findByText("Groceries", { selector: "[data-slot='category-pill'] *, [data-slot='category-pill']" });
  const pill = document.querySelector("li [data-slot='category-pill'][title='Groceries']");
  expect(pill).toBeTruthy();
});

test("a transfer category can be marked as card payments", async () => {
  backend.set("list_categories", [groceries, category(9, "Visa", { kind: "transfer" })]);
  renderPage();
  await screen.findByText("Visa");
  expect(screen.queryByRole("checkbox", { name: "Credit card payments" })).toBeNull();
  expect(screen.queryByText("Card payments")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Edit Visa" }));
  const box = await screen.findByRole("checkbox", { name: "Credit card payments" });
  expect(box.getAttribute("aria-checked")).toBe("false");
  fireEvent.click(box);
  fireEvent.click(screen.getByRole("button", { name: "Save category" }));
  await waitFor(() => expect(saved().find((c) => c.name === "Visa")?.cardPayment).toBe(true));
  expect(await screen.findByText("Card payments")).toBeTruthy();
});

test("another kind drops the card payments mark", async () => {
  backend.set("list_categories", [category(9, "Visa", { kind: "transfer", cardPayment: true })]);
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Edit Visa" }));
  expect((await screen.findByRole("checkbox", { name: "Credit card payments" })).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(screen.getByRole("radio", { name: "Spending" }));
  expect(screen.queryByRole("checkbox", { name: "Credit card payments" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save category" }));
  await waitFor(() => expect(saved()[0]).toMatchObject({ kind: "spending", cardPayment: false }));
});
