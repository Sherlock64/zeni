import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { AccountsPage } from "@/pages/accounts";
import { backend, deferred, never, renderWithClient, settle } from "@/test-setup";
import type { Account } from "@/types/bindings/Account";

const account: Account = { id: 7, name: "Checking", kind: "checking", owner: "Sam Rivera", bankName: "Example Bank" };
const numbers = { accountNumber: "000123456789", routingNumber: "011000015" };

beforeEach(() => backend.set("list_accounts", [account]).set("reveal_account_numbers", numbers));
const renderPage = () => renderWithClient(<AccountsPage />);

const cardOf = (name: string) =>
  within(screen.getByRole("heading", { name }).closest("[data-slot=card]") as HTMLElement);
const groupOf = (name: string) => within(screen.getByRole("region", { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const errorOf = (label: string) => {
  const ids = screen.getByLabelText(label).getAttribute("aria-describedby")?.split(" ") ?? [];
  return ids.map((id) => document.getElementById(id)?.textContent).join(" ");
};

const valueOf = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling?.textContent;

test("shows a loading status, then each account with its numbers hidden", async () => {
  backend.set("list_accounts", [account, { ...account, id: 8, name: "Savings" }]);
  renderPage();
  expect(screen.getByRole("status").textContent).toBe("Loading accounts…");

  expect(await screen.findByRole("heading", { name: "Checking" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Savings" })).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("");
  const card = within(screen.getByRole("heading", { name: "Checking" }).closest("[data-slot=card]") as HTMLElement);
  expect(card.getByText("Sam Rivera")).toBeTruthy();
  expect(card.getByText("Example Bank")).toBeTruthy();
  expect(card.getAllByText("Hidden")).toHaveLength(2);
});

test("shows the numbers on request, hides them again, and keeps them out of the query cache", async () => {
  const { client } = renderPage();

  fireEvent.click(await screen.findByRole("button", { name: "Show numbers" }));
  const hide = await screen.findByRole("button", { name: "Hide numbers" });
  expect(valueOf("Account number")).toBe("000123456789");
  expect(valueOf("Routing number")).toBe("011000015");
  expect(JSON.stringify(client.getQueryCache().getAll().map((query) => query.state.data))).not.toContain("000123456789");

  hide.focus();
  fireEvent.click(hide);
  await waitFor(() => expect(valueOf("Account number")).toBe("••••••••Hidden"));
  expect(screen.queryByText("000123456789")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Show numbers" }));
});

test("drops the numbers when the page unmounts", async () => {
  const { client, unmount } = renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Show numbers" }));
  await screen.findByText("000123456789");

  unmount();
  await waitFor(() => expect(client.getMutationCache().getAll()).toHaveLength(0));
});

test("marks Show numbers busy and ignores repeat presses", async () => {
  backend.on("reveal_account_numbers", never);
  renderPage();
  const button = await screen.findByRole("button", { name: "Show numbers" });
  fireEvent.click(button);
  await waitFor(() => expect(button.getAttribute("aria-disabled")).toBe("true"));
  expect(button.hasAttribute("disabled")).toBe(false);
  fireEvent.click(button);
  expect(button.getAttribute("aria-disabled")).toBe("true");
});

test.each(["Locked", "NotFound", "Crypto"] as const)("shows a %s error from revealing the numbers", async (kind) => {
  backend.fail("reveal_account_numbers", { kind, message: `${kind} message` });
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Show numbers" }));
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't show the numbers")).toBeTruthy();
  expect(within(alert).getByText(kind)).toBeTruthy();
  expect(screen.getAllByText("Hidden")).toHaveLength(2);
});

test("shows an empty state when there are no accounts", async () => {
  backend.set("list_accounts", []);
  renderPage();
  expect(await screen.findByRole("heading", { name: "No accounts yet" })).toBeTruthy();
});

test("shows a load error, retries, then focuses the loaded list", async () => {
  const retried = deferred<Account[]>();
  backend.on("list_accounts", () => retried.promise).failOnce("list_accounts", { kind: "Invoke", message: "not running in Tauri" });
  renderPage();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't load accounts")).toBeTruthy();

  const retry = screen.getByRole("button", { name: "Try again" });
  fireEvent.click(retry);
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Retrying…"));
  expect(retry.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(retry);
  expect(screen.getByRole("status").textContent).toBe("Retrying…");

  retried.resolve([account]);
  expect(await screen.findByRole("heading", { name: "Checking" })).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Your accounts" }));
});

test("adds an account, which shows under its type's group", async () => {
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Add account" }));
  const dialog = within(await screen.findByRole("dialog"));
  type("Account name", "Rainy day");
  fireEvent.click(dialog.getByRole("radio", { name: "Savings" }));
  type("Owner", "Alex");
  type("Bank name", "Second Bank");
  type("Account number", "9876 5432");
  type("Routing number", "021000021");
  fireEvent.click(dialog.getByRole("button", { name: "Save account" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(groupOf("Savings accounts").getByRole("heading", { name: "Rainy day" })).toBeTruthy();
  expect(groupOf("Checking accounts").queryByRole("heading", { name: "Rainy day" })).toBeNull();
  expect(cardOf("Rainy day").getByText("Alex")).toBeTruthy();
  const [, added] = backend.get("list_accounts") as Account[];
  expect(added).toMatchObject({ name: "Rainy day", kind: "savings", owner: "Alex", bankName: "Second Bank" });
});

test("edits name, type, owner and bank; the numbers aren't editable", async () => {
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Edit Checking" }));
  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.queryByLabelText("Account number")).toBeNull();
  expect(dialog.queryByLabelText("Routing number")).toBeNull();
  expect((dialog.getByLabelText("Account name") as HTMLInputElement).value).toBe("Checking");
  expect(dialog.getByRole("radio", { name: "Checking" }).getAttribute("aria-checked")).toBe("true");

  type("Account name", "Rainy day");
  fireEvent.click(dialog.getByRole("radio", { name: "Savings" }));
  type("Owner", "Jo");
  type("Bank name", "Third Bank");
  fireEvent.click(dialog.getByRole("button", { name: "Save account" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(groupOf("Savings accounts").getByRole("heading", { name: "Rainy day" })).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Checking accounts" })).toBeNull();
  expect(cardOf("Rainy day").getByText("Jo")).toBeTruthy();
  expect(cardOf("Rainy day").getByText("Third Bank")).toBeTruthy();
  expect(backend.get("list_accounts")).toEqual([
    { id: 7, name: "Rainy day", kind: "savings", owner: "Jo", bankName: "Third Bank" },
  ]);
});

async function openEdit(name: string) {
  fireEvent.click(await screen.findByRole("button", { name: `Edit ${name}` }));
  return within(await screen.findByRole("dialog"));
}
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save account" }));
const savedAccounts = () => backend.get("list_accounts") as Account[];
const alex: Account = { ...account, id: 8, name: "Rainy day", owner: "Alex" };
const TAKEN = "You already have an account with this name. Choose another.";

test("an account with no owner needs one at its next edit", async () => {
  backend.set("list_accounts", [{ ...account, owner: "" }]);
  renderPage();
  const dialog = await openEdit("Checking");
  expect(dialog.queryByText(/optional/i)).toBeNull();
  save();
  expect(errorOf("Owner")).toBe("Enter the account owner.");
  expect(document.activeElement).toBe(screen.getByLabelText("Owner"));
  expect(savedAccounts()[0].owner).toBe("");

  type("Owner", "Jo");
  save();
  await waitFor(() => expect(savedAccounts()[0].owner).toBe("Jo"));
});

test("a name another account has is refused on the field, ignoring case and spaces", async () => {
  backend.set("list_accounts", [account, alex]);
  renderPage();
  await openEdit("Rainy day");
  type("Account name", " CHECKING ");
  save();
  expect(errorOf("Account name")).toBe(TAKEN);
  expect(document.activeElement).toBe(screen.getByLabelText("Account name"));
  expect(savedAccounts()).toEqual([account, alex]);

  type("Account name", "RAINY DAY");
  save();
  await waitFor(() => expect(savedAccounts()[1].name).toBe("RAINY DAY"));
});

test("a taken name found only by the backend shows on the field, not as an alert", async () => {
  backend.fail("update_account", { kind: "Validation", message: TAKEN });
  renderPage();
  await openEdit("Checking");
  save();
  await waitFor(() => expect(errorOf("Account name")).toBe(TAKEN));
  expect(document.activeElement).toBe(screen.getByLabelText("Account name"));
  expect(screen.queryByRole("alert")).toBeNull();
});

test("Owner suggests existing owners while typing, by keyboard or mouse", async () => {
  backend.set("list_accounts", [account, alex, { ...alex, id: 9, name: "Spare" }, { ...alex, id: 10, name: "Old", owner: "" }]);
  renderPage();
  await openEdit("Old");
  const owner = screen.getByLabelText("Owner") as HTMLInputElement;
  expect(screen.queryByRole("listbox")).toBeNull();
  type("Owner", "a");
  expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Alex", "Sam Rivera"]);

  fireEvent.keyDown(owner, { key: "Escape" });
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(screen.getByRole("dialog")).toBeTruthy();

  fireEvent.keyDown(owner, { key: "ArrowDown" });
  fireEvent.keyDown(owner, { key: "ArrowDown" });
  expect(screen.getByRole("option", { selected: true }).textContent).toBe("Sam Rivera");
  fireEvent.keyDown(owner, { key: "Enter" });
  expect(owner.value).toBe("Sam Rivera");
  expect(screen.queryByRole("listbox")).toBeNull();

  type("Owner", "al");
  fireEvent.click(screen.getByRole("option", { name: "Alex" }));
  expect(owner.value).toBe("Alex");
  type("Owner", "zoe");
  expect(screen.queryByRole("listbox")).toBeNull();
});

async function openOwnerList() {
  backend.set("list_accounts", [account, alex, { ...alex, id: 9, name: "Old", owner: "" }]);
  renderPage();
  await openEdit("Old");
  type("Owner", "a");
  return screen.getByLabelText("Owner");
}
const highlighted = () => screen.queryByRole("option", { selected: true })?.textContent;
function movePointer(target: Element, movementX: number) {
  const event = new MouseEvent("pointermove", { bubbles: true });
  Object.defineProperties(event, { movementX: { value: movementX }, movementY: { value: 0 } });
  fireEvent(target, event);
}

test("a list scrolling under a resting pointer keeps the owner the arrow keys chose", async () => {
  const owner = await openOwnerList();
  fireEvent.keyDown(owner, { key: "ArrowDown" });
  expect(highlighted()).toBe("Alex");
  const sam = screen.getByRole("option", { name: "Sam Rivera" });
  movePointer(sam, 0);
  expect(highlighted()).toBe("Alex");
  movePointer(sam, 3);
  expect(highlighted()).toBe("Sam Rivera");
});

test("pressing the mouse anywhere on the owner list keeps focus in the field", async () => {
  await openOwnerList();
  expect(fireEvent.mouseDown(screen.getByRole("listbox"))).toBe(false);
  expect(fireEvent.mouseDown(screen.getByRole("option", { name: "Alex" }))).toBe(false);
});

test("the owner field names its highlighted option, and leaving the field closes the list", async () => {
  const owner = await openOwnerList();
  expect(owner.getAttribute("aria-activedescendant")).toBeNull();
  fireEvent.keyDown(owner, { key: "ArrowDown" });
  expect(owner.getAttribute("aria-activedescendant")).toBe(screen.getByRole("option", { name: "Alex" }).id);
  fireEvent.blur(owner);
  expect(screen.queryByRole("listbox")).toBeNull();
});

test("a blank owner is never suggested", async () => {
  const owner = await openOwnerList();
  type("Owner", "");
  expect(screen.queryByRole("listbox")).toBeNull();
  type("Owner", " ");
  fireEvent.keyDown(owner, { key: "ArrowDown" });
  expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Alex", "Sam Rivera"]);
});

test("an owner typed in another case saves the existing spelling, and one owner can have many accounts", async () => {
  backend.set("list_accounts", [account, alex]);
  renderPage();
  await openEdit("Rainy day");
  type("Owner", "sam rivera");
  save();
  await waitFor(() => expect(savedAccounts().map((a) => a.owner)).toEqual(["Sam Rivera", "Sam Rivera"]));
});

test("a blank owner shows no owner label", async () => {
  backend.set("list_accounts", [{ ...account, owner: "" }]);
  renderPage();
  await screen.findByRole("heading", { name: "Checking" });
  expect(screen.queryByText("Owner", { selector: "dt" })).toBeNull();
});

test("each invalid field shows its own error", async () => {
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Add account" }));
  const dialog = within(await screen.findByRole("dialog"));
  type("Account name", " ");
  type("Account number", "123");
  type("Routing number", "011000016");
  fireEvent.click(dialog.getByRole("button", { name: "Save account" }));

  expect(errorOf("Account name")).toBe("Enter an account name.");
  expect(errorOf("Bank name")).toBe("Enter the bank name.");
  expect(errorOf("Account number")).toBe("Use 4 to 17 digits.");
  expect(errorOf("Routing number")).toBe("Enter a valid 9-digit routing number.");
  expect(errorOf("Owner")).toBe("Enter the account owner.");
  expect(document.activeElement).toBe(screen.getByLabelText("Account name"));
  expect(screen.getByRole("dialog").textContent).not.toContain("011000016");
  expect(backend.get("list_accounts")).toHaveLength(1);
});

test("shows a save error in the dialog and keeps it open", async () => {
  backend.fail("add_account", { kind: "Locked", message: "Zeni is locked." });
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Add account" }));
  type("Account name", "Rainy day");
  type("Owner", "Alex");
  type("Bank name", "Second Bank");
  type("Account number", "98765432");
  type("Routing number", "021000021");
  fireEvent.click(screen.getByRole("button", { name: "Save account" }));
  const alert = await within(screen.getByRole("dialog")).findByRole("alert");
  expect(within(alert).getByText("Couldn't save the account")).toBeTruthy();
});

const savings: Account = { ...account, id: 8, name: "Savings", kind: "savings" };

async function openDelete(name: string) {
  fireEvent.click(await screen.findByRole("button", { name: `Delete ${name}` }));
  return screen.findByRole("alertdialog");
}
const confirmIn = (dialog: HTMLElement) => within(dialog).getByRole("button", { name: /^Delet/ });

test("Delete asks first, naming the account, its import and transaction counts and the only way back", async () => {
  backend.set("list_accounts", [account, savings]);
  renderPage();
  const dialog = await openDelete("Savings");
  await waitFor(() => expect(dialog.textContent).toContain("41 transactions"));
  expect(dialog.textContent).toContain("2 imports");
  expect(dialog.textContent).toContain("Savings");
  expect(dialog.textContent).toMatch(/only (by )?restoring a backup/i);
  expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeTruthy();
});

test("confirming deletes the account once and removes its card", async () => {
  backend.set("list_accounts", [account, savings]);
  const release = backend.hold("delete_account");
  renderPage();
  const dialog = await openDelete("Savings");
  await waitFor(() => expect(dialog.textContent).toContain("41 transactions"));
  const confirm = confirmIn(dialog);
  fireEvent.click(confirm);
  await waitFor(() => expect(confirm.getAttribute("aria-disabled")).toBe("true"));
  fireEvent.click(confirm);
  release();

  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Savings" })).toBeNull());
  expect(screen.getByRole("heading", { name: "Checking" })).toBeTruthy();
  expect(backend.get("list_accounts")).toEqual([account]);
});

test("a failed delete keeps the dialog open with the error, and the account stays", async () => {
  const message = "Couldn't back up before deleting the account, so nothing was deleted: the folder isn't writable.";
  backend.set("list_accounts", [account, savings]).fail("delete_account", { kind: "Backup", message });
  renderPage();
  const dialog = await openDelete("Savings");
  await waitFor(() => expect(dialog.textContent).toContain("41 transactions"));
  fireEvent.click(confirmIn(dialog));

  const alert = await within(dialog).findByRole("alert");
  expect(within(alert).getByText(message)).toBeTruthy();
  expect(screen.getByRole("alertdialog")).toBe(dialog);
  expect(backend.get("list_accounts")).toEqual([account, savings]);
});

test("cancelling the delete keeps the account", async () => {
  backend.set("list_accounts", [account, savings]);
  renderPage();
  const dialog = await openDelete("Savings");
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await settle();
  expect(screen.getByRole("heading", { name: "Savings" })).toBeTruthy();
  expect(backend.get("list_accounts")).toEqual([account, savings]);
});

test("the only account's Delete is disabled and says why", async () => {
  renderPage();
  const button = await screen.findByRole("button", { name: "Delete Checking" });
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(cardOf("Checking").getByText("You can't delete your only account.")).toBeTruthy();
  fireEvent.click(button);
  await settle();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});
