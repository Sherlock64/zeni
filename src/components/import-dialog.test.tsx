import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ImportControls } from "@/components/import-controls";
import { csvSummary } from "@/lib/snapshot-fixtures";
import type { Account } from "@/types/bindings/Account";
import type { ImportRecord } from "@/types/bindings/ImportRecord";
import type { ImportStep } from "@/types/bindings/ImportStep";
import type { ImportSummary } from "@/types/bindings/ImportSummary";
import { backend, renderWithClient, settle } from "@/test-setup";

const csv = csvSummary as ImportSummary;
const qfx: ImportSummary = { ...csv, fileName: "savings.qfx", format: "qfx" };
const needsAccount = (fileName: string, accountNumber: string | null, defaultAccountId: number | null = null): ImportStep => ({
  step: "needsAccount",
  data: { fileName, accountNumber, defaultAccountId },
});
const accounts = () => backend.get("list_accounts") as Account[];
const imports = () => (backend.get("list_imports") as ImportRecord[]).map(({ fileName, accountId }) => ({ fileName, accountId }));
const onlyChecking = () => backend.set("list_accounts", [accounts()[0]]);

beforeEach(() => backend.set("list_imports", []));

async function openImport() {
  renderWithClient(<ImportControls />);
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  return within(await screen.findByRole("dialog", { name: "Import a file" }));
}
const chooseFile = (dialog: ReturnType<typeof within>) => fireEvent.click(dialog.getByRole("button", { name: "Choose file" }));

async function pick(combobox: HTMLElement, name: RegExp) {
  fireEvent.keyDown(combobox, { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name }));
}

function saveAccount(form: HTMLElement, numbers: { accountNumber?: string; routingNumber: string }) {
  const type = (label: string, value: string) => fireEvent.change(within(form).getByRole("textbox", { name: label }), { target: { value } });
  type("Account name", "Rainy day");
  fireEvent.change(within(form).getByRole("combobox", { name: "Owner" }), { target: { value: "Alex" } });
  type("Bank name", "Second Bank");
  if (numbers.accountNumber) type("Account number", numbers.accountNumber);
  type("Routing number", numbers.routingNumber);
  fireEvent.click(within(form).getByRole("button", { name: "Save account" }));
}

test("pre_selects_the_only_account", async () => {
  onlyChecking();
  backend.set("import_file", { step: "imported", data: { ...csv, accountId: 99 } });
  const dialog = await openImport();
  await waitFor(() => expect(dialog.getByRole("combobox", { name: "Account" }).textContent).toContain("Checking"));

  chooseFile(dialog);
  await screen.findByText(`Imported ${csv.fileName}`);
  expect(imports()).toEqual([{ fileName: csv.fileName, accountId: 1 }]);
});

test("says_the_file_chose_another_account", async () => {
  backend.set("import_file", { step: "imported", data: { ...qfx, accountId: 2 } });
  const dialog = await openImport();
  await pick(await dialog.findByRole("combobox", { name: "Account" }), /Checking/);
  chooseFile(dialog);

  expect(await screen.findByText(/file belongs to Joint savings/i)).toBeTruthy();
  expect(imports()).toEqual([{ fileName: "savings.qfx", accountId: 2 }]);
});

test("unmatched_ofx_opens_the_account_form_prefilled_and_imports", async () => {
  backend.set("import_file", needsAccount("savings.qfx", "5550001111")).set("choose_import_account", { step: "imported", data: qfx });
  const dialog = await openImport();
  await pick(await dialog.findByRole("combobox", { name: "Account" }), /Checking/);
  chooseFile(dialog);

  const form = await screen.findByRole("dialog", { name: "Add an account" });
  expect((within(form).getByRole("textbox", { name: "Account number" }) as HTMLInputElement).value).toBe("5550001111");
  saveAccount(form, { routingNumber: "021000021" });

  await screen.findByText("Imported savings.qfx");
  expect(accounts().map((a) => a.name)).toEqual(["Checking", "Joint savings", "Rainy day"]);
  expect(imports()).toEqual([{ fileName: "savings.qfx", accountId: accounts()[2].id }]);
});

test("asks_for_an_account_for_a_csv", async () => {
  backend.set("import_file", needsAccount(csv.fileName, null));
  chooseFile(await openImport());

  expect(await screen.findByText(`Pick an account to import ${csv.fileName} into.`)).toBeTruthy();
  await settle();
  expect(imports()).toEqual([]);

  const dialog = within(screen.getByRole("dialog"));
  await pick(dialog.getByRole("combobox", { name: "Account" }), /Joint savings/);
  fireEvent.click(dialog.getByRole("button", { name: "Continue" }));

  await screen.findByText(`Imported ${csv.fileName}`);
  expect(imports()).toEqual([{ fileName: csv.fileName, accountId: 2 }]);
});

test("offers_to_create_an_account_when_there_are_none", async () => {
  backend.set("list_accounts", []).set("import_file", { step: "imported", data: { ...csv, accountId: 99 } });
  const dialog = await openImport();
  expect(await dialog.findByText("No account found, create a new account?")).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Create account" }));
  saveAccount(await screen.findByRole("dialog", { name: "Add an account" }), { accountNumber: "5550001111", routingNumber: "021000021" });

  const back = within(await screen.findByRole("dialog", { name: "Import a file" }));
  await waitFor(() => expect(back.getByRole("combobox", { name: "Account" }).textContent).toContain("Rainy day"));
  chooseFile(back);
  await screen.findByText(`Imported ${csv.fileName}`);
  expect(imports()).toEqual([{ fileName: csv.fileName, accountId: accounts()[0].id }]);
});

test("saving_existing_numbers_selects_that_account", async () => {
  onlyChecking();
  backend.set("import_file", needsAccount("savings.qfx", "000123456789")).set("choose_import_account", { step: "imported", data: qfx });
  chooseFile(await openImport());
  saveAccount(await screen.findByRole("dialog", { name: "Add an account" }), { routingNumber: "011000015" });

  await screen.findByText("Imported savings.qfx");
  expect(accounts().map((a) => a.name)).toEqual(["Checking"]);
  expect(imports()).toEqual([{ fileName: "savings.qfx", accountId: 1 }]);
});

test("cancelling_the_picker_leaves_no_stale_moved_note", async () => {
  backend.set("import_file", { step: "imported", data: { ...qfx, accountId: 1 } });
  const dialog = await openImport();
  await pick(await dialog.findByRole("combobox", { name: "Account" }), /Checking/);
  chooseFile(dialog);
  await screen.findByText("Imported savings.qfx");

  backend.set("import_file", null);
  const release = backend.hold("import_file");
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  const again = within(await screen.findByRole("dialog", { name: "Import a file" }));
  await pick(await again.findByRole("combobox", { name: "Account" }), /Joint savings/);
  chooseFile(again);
  release();
  await settle();

  expect(screen.queryByText(/file belongs to/i)).toBeNull();
});

test("duplicate_review_says_which_account_the_file_went_to", async () => {
  backend.set("import_file", {
    step: "review",
    data: {
      fileName: "savings.qfx",
      accountId: 2,
      format: "qfx",
      pairs: [
        {
          rowIndex: 4,
          newRow: { postedDate: "2026-10-05", amountCents: -4500, description: "CITY WATER UTILITY" },
          existing: { postedDate: "2026-10-03", amountCents: -4500, description: "CITY WATER" },
          existingFileName: "savings.csv",
          existingFormat: "csv",
        },
      ],
    },
  });
  const dialog = await openImport();
  await pick(await dialog.findByRole("combobox", { name: "Account" }), /Checking/);
  chooseFile(dialog);

  const review = await screen.findByRole("dialog", { name: "Check possible duplicates" });
  expect(review.textContent).toContain("Joint savings");
});

test("import_mutations_drop_their_data_on_unmount", async () => {
  backend.set("import_file", needsAccount("savings.qfx", "5550001111"));
  const { client, unmount } = renderWithClient(<ImportControls />);
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  chooseFile(within(await screen.findByRole("dialog", { name: "Import a file" })));
  await screen.findByRole("dialog", { name: "Add an account" });
  expect(client.getMutationCache().getAll().length).toBeGreaterThan(0);
  unmount();
  await waitFor(() => expect(client.getMutationCache().getAll()).toHaveLength(0));
});

test("preselects_the_layouts_default_account_for_a_csv", async () => {
  backend.set("import_file", needsAccount(csv.fileName, null, 2));
  chooseFile(await openImport());
  await screen.findByText(`Pick an account to import ${csv.fileName} into.`);

  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByRole("combobox", { name: "Account" }).textContent).toContain("Joint savings");
  fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
  await screen.findByText(`Imported ${csv.fileName}`);
  expect(imports()).toEqual([{ fileName: csv.fileName, accountId: 2 }]);
});

test("preselects_nothing_without_a_default_account", async () => {
  backend.set("import_file", needsAccount(csv.fileName, null, null));
  chooseFile(await openImport());
  await screen.findByText(`Pick an account to import ${csv.fileName} into.`);

  const text = within(screen.getByRole("dialog")).getByRole("combobox", { name: "Account" }).textContent;
  expect(text).not.toContain("Checking");
  expect(text).not.toContain("Joint savings");
});

test("a_hand_picked_account_beats_the_default", async () => {
  backend.set("import_file", needsAccount(csv.fileName, null, 2));
  const dialog = await openImport();
  await pick(await dialog.findByRole("combobox", { name: "Account" }), /Checking/);
  chooseFile(dialog);
  await screen.findByText(`Pick an account to import ${csv.fileName} into.`);

  const asking = within(screen.getByRole("dialog"));
  expect(asking.getByRole("combobox", { name: "Account" }).textContent).toContain("Checking");
  fireEvent.click(asking.getByRole("button", { name: "Continue" }));
  await screen.findByText(`Imported ${csv.fileName}`);
  expect(imports()).toEqual([{ fileName: csv.fileName, accountId: 1 }]);
});

test("offers_create_account_before_a_file_when_accounts_exist", async () => {
  backend.set("import_file", { step: "imported", data: { ...csv, accountId: 99 } });
  const dialog = await openImport();
  await dialog.findByRole("combobox", { name: "Account" });
  fireEvent.click(dialog.getByRole("button", { name: "Create account" }));
  saveAccount(await screen.findByRole("dialog", { name: "Add an account" }), { accountNumber: "5550001111", routingNumber: "021000021" });

  const back = within(await screen.findByRole("dialog", { name: "Import a file" }));
  await waitFor(() => expect(back.getByRole("combobox", { name: "Account" }).textContent).toContain("Rainy day"));
  chooseFile(back);
  await screen.findByText(`Imported ${csv.fileName}`);
  expect(imports()).toEqual([{ fileName: csv.fileName, accountId: accounts()[2].id }]);
});

test("offers_create_account_after_a_file_when_accounts_exist", async () => {
  backend.set("import_file", needsAccount(csv.fileName, null));
  chooseFile(await openImport());
  await screen.findByText(`Pick an account to import ${csv.fileName} into.`);

  const asking = within(screen.getByRole("dialog"));
  fireEvent.click(asking.getByRole("button", { name: "Create account" }));
  saveAccount(await screen.findByRole("dialog", { name: "Add an account" }), { accountNumber: "5550001111", routingNumber: "021000021" });

  const back = within(await screen.findByRole("dialog", { name: /Import a file|Account/ }));
  await waitFor(() => expect(back.getByRole("combobox", { name: "Account" }).textContent).toContain("Rainy day"));
  fireEvent.click(back.getByRole("button", { name: "Continue" }));
  await screen.findByText(`Imported ${csv.fileName}`);
  expect(imports()).toEqual([{ fileName: csv.fileName, accountId: accounts()[2].id }]);
});
