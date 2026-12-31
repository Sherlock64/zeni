import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { CategoryDeleteDialog } from "@/components/category-delete-dialog";
import { backend, never, renderWithClient } from "@/test-setup";
import type { Category } from "@/types/bindings/Category";

const category = (id: number, name: string, rowCount = 0, nicknameCount = 0): Category => ({
  id,
  name,
  description: "",
  kind: "spending",
  sortOrder: id,
  rowCount,
  nicknameCount,
  budgetMonthCount: 0,
  builtIn: false,
  cardPayment: false,
});
const housing = category(1, "Housing", 3, 1);
const groceries = category(2, "Groceries", 1, 0);
const dining = category(5, "Dining out");
const saved = () => backend.get("list_categories") as Category[];

function renderDialog(target: Category) {
  backend.set("list_categories", [housing, groceries, dining]);
  const onOpenChange = vi.fn();
  renderWithClient(<CategoryDeleteDialog category={target} open onOpenChange={onOpenChange} onCloseAutoFocus={() => {}} />);
  return onOpenChange;
}

test("a used category shows its counts and moves them to the picked replacement", async () => {
  const onOpenChange = renderDialog(housing);
  const dialog = screen.getByRole("alertdialog", { name: "Delete Housing?" });
  expect(within(dialog).getByText("Housing is used by 3 transactions and 1 nickname.")).toBeTruthy();

  const select = await within(dialog).findByRole("combobox", { name: "Move them to" });
  expect(select.textContent).toBe("Leave uncategorized");
  fireEvent.keyDown(select, { key: "ArrowDown" });
  const options = within(screen.getByRole("listbox")).getAllByRole("option");
  expect(options.map((option) => option.textContent)).toEqual(["Leave uncategorized", "Groceries", "Dining out"]);
  fireEvent.click(options[2]);

  fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  expect(saved()).toEqual([groceries, { ...dining, rowCount: 3, nicknameCount: 1 }]);
});

test("Leave uncategorized deletes with no replacement, and singular counts read right", async () => {
  const onOpenChange = renderDialog(groceries);
  expect(screen.getByText("Groceries is used by 1 transaction and 0 nicknames.")).toBeTruthy();
  await screen.findByRole("combobox", { name: "Move them to" });
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  expect(saved()).toEqual([housing, dining]);
});

test("while deleting, Delete is busy and a repeat press does nothing", async () => {
  backend.on("delete_category", never);
  const onOpenChange = renderDialog(dining);
  expect(screen.queryByText("Move them to")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  const busy = await screen.findByRole("button", { name: "Deleting…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(busy);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onOpenChange).not.toHaveBeenCalled();
});

test("a failed delete shows the error in the dialog and keeps it open", async () => {
  backend.fail("delete_category", { kind: "Busy", message: "Wait for categorizing to finish." });
  const onOpenChange = renderDialog(dining);
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  const alert = await within(screen.getByRole("alertdialog")).findByRole("alert");
  expect(within(alert).getByText("Couldn't delete the category")).toBeTruthy();
  expect(within(alert).getByText("Wait for categorizing to finish.")).toBeTruthy();
  expect(onOpenChange).not.toHaveBeenCalled();
});

test("a category with only bills asks where they go too", async () => {
  const onOpenChange = renderDialog({ ...dining, budgetMonthCount: 1 });
  expect(screen.getByText("Dining out is used by 0 transactions and 0 nicknames, and has bills in 1 month of your budget.")).toBeTruthy();
  const select = await screen.findByRole("combobox", { name: "Move them to" });
  fireEvent.keyDown(select, { key: "ArrowDown" });
  fireEvent.click(screen.getByRole("option", { name: "Groceries" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
});
