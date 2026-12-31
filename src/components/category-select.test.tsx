import { fireEvent, screen, within } from "@testing-library/react";
import { CategorySelect } from "@/components/category-select";
import type { Category } from "@/types/bindings/Category";
import type { CategorySelectProps } from "@/types/ui";
import { backend, never, renderWithClient } from "@/test-setup";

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
const categories = [category(1, "Housing"), category(4, "Groceries"), category(5, "Dining out")];
beforeEach(() => backend.set("list_categories", categories));

function renderSelect(props: Partial<CategorySelectProps> = {}) {
  const onChange = vi.fn();
  renderWithClient(<CategorySelect value={null} onChange={onChange} aria-label="Category" {...props} />);
  return onChange;
}

function openOptions() {
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Category" }), { key: "ArrowDown" });
  return within(screen.getByRole("listbox")).getAllByRole("option");
}

test("shows the selected category and lists the others in sort order", async () => {
  const onChange = renderSelect({ value: 4 });
  expect((await screen.findByRole("combobox", { name: "Category" })).textContent).toBe("Groceries");

  const options = openOptions();
  expect(options.map((option) => option.textContent)).toEqual(["Housing", "Groceries", "Dining out"]);
  fireEvent.click(options[2]);
  expect(onChange).toHaveBeenCalledWith(5);
});

test("offers the uncategorized option as null and leaves out the excluded category", async () => {
  const onChange = renderSelect({ uncategorizedLabel: "Leave uncategorized", excludeId: 1, value: 4 });
  await screen.findByRole("combobox", { name: "Category" });

  const options = openOptions();
  expect(options.map((option) => option.textContent)).toEqual(["Leave uncategorized", "Groceries", "Dining out"]);
  fireEvent.click(options[0]);
  expect(onChange).toHaveBeenCalledWith(null);
});

test("offers all categories first as undefined", async () => {
  const onChange = renderSelect({ allLabel: "All categories", uncategorizedLabel: "Uncategorized", value: undefined });
  expect((await screen.findByRole("combobox", { name: "Category" })).textContent).toBe("All categories");

  const options = openOptions();
  expect(options.map((option) => option.textContent)).toEqual(["All categories", "Uncategorized", "Housing", "Groceries", "Dining out"]);
  fireEvent.click(options[1]);
  expect(onChange).toHaveBeenCalledWith(null);
});

test("picking all categories gives undefined", async () => {
  const onChange = renderSelect({ allLabel: "All categories", uncategorizedLabel: "Uncategorized", value: null });
  expect((await screen.findByRole("combobox", { name: "Category" })).textContent).toBe("Uncategorized");
  fireEvent.click(openOptions()[0]);
  expect(onChange).toHaveBeenCalledWith(undefined);
});

test("shows the uncategorized label for a null value", async () => {
  renderSelect({ uncategorizedLabel: "Uncategorized", id: "category" });
  const trigger = await screen.findByRole("combobox", { name: "Category" });
  expect(trigger.textContent).toBe("Uncategorized");
  expect(trigger.id).toBe("category");
});

test("passes disabled through", async () => {
  renderSelect({ disabled: true });
  expect((await screen.findByRole("combobox", { name: "Category" })).hasAttribute("disabled")).toBe(true);
});

test("is disabled with a hint when there are no categories", async () => {
  backend.set("list_categories", []);
  renderSelect();
  const trigger = await screen.findByRole("combobox", { name: "Category" });
  expect(trigger.textContent).toBe("No categories yet");
  expect(trigger.hasAttribute("disabled")).toBe(true);
});

test("shows a loading placeholder", () => {
  backend.on("list_categories", never);
  renderSelect();
  expect(document.querySelector('[data-slot="skeleton"]')).not.toBeNull();
  expect(screen.queryByRole("combobox")).toBeNull();
});

test("shows the error when categories fail to load", async () => {
  backend.fail("list_categories", { kind: "Locked", message: "Unlock Zeni first." });
  renderSelect();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't load categories")).toBeTruthy();
  expect(within(alert).getByText("Unlock Zeni first.")).toBeTruthy();
});

const builtIn: Category = { ...category(9, "Account transfer"), kind: "transfer", builtIn: true };

const tip: Category = { ...category(10, "Tip"), builtIn: true };

test("built-in spending categories stay in the picker; Account transfer does not", async () => {
  backend.set("list_categories", [...categories, builtIn, tip]);
  renderSelect({ uncategorizedLabel: "Leave uncategorized" });
  await screen.findByRole("combobox", { name: "Category" });
  expect(openOptions().map((option) => option.textContent)).toEqual(["Leave uncategorized", "Housing", "Groceries", "Dining out", "Tip"]);
});

test("leaves the transfer category out of the picker", async () => {
  backend.set("list_categories", [...categories, builtIn]);
  renderSelect({ uncategorizedLabel: "Leave uncategorized" });
  await screen.findByRole("combobox", { name: "Category" });
  expect(openOptions().map((option) => option.textContent)).toEqual(["Leave uncategorized", "Housing", "Groceries", "Dining out"]);
});

test("the filter form, with an all option, still lists built-in categories", async () => {
  backend.set("list_categories", [...categories, builtIn]);
  renderSelect({ allLabel: "All categories", value: undefined });
  await screen.findByRole("combobox", { name: "Category" });
  expect(openOptions().map((option) => option.textContent)).toEqual(["All categories", "Housing", "Groceries", "Dining out", "Account transfer"]);
});
