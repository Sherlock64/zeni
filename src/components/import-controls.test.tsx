import { useQuery } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { CategorizeBanner } from "@/components/categorize-banner";
import { ImportControls } from "@/components/import-controls";
import { unreviewedCount } from "@/lib/commands";
import { UNREVIEWED_COUNT_KEY } from "@/lib/query-keys";
import type { CsvLayout } from "@/types/bindings/CsvLayout";
import type { CsvMapping } from "@/types/bindings/CsvMapping";
import type { CsvPreviewRow } from "@/types/bindings/CsvPreviewRow";
import type { ImportRecord } from "@/types/bindings/ImportRecord";
import type { ImportStep } from "@/types/bindings/ImportStep";
import type { ImportSummary } from "@/types/bindings/ImportSummary";
import { backend, deferred, renderWithClient, settle } from "@/test-setup";

const summary: ImportSummary = {
  importId: 3,
  fileName: "checking-2026-10.qfx",
  format: "qfx",
  added: 12,
  duplicates: 1,
  balanceCheck: "passed",
  ledgerBalanceCents: 482317,
  expectedBalanceCents: 482317,
  notPosted: 0,
  reviewSkipped: 0,
  fileBalanceCheck: "notChecked",
  categorizeNotice: null,
};
const imported = (data: ImportSummary): ImportStep => ({ step: "imported", data });

const record = (overrides: Partial<ImportRecord>): ImportRecord => ({
  id: 3,
  fileName: "checking-2026-10.qfx",
  format: "qfx",
  importedAt: "2026-11-02 18:04:11",
  accountId: 1,
  rowCount: 12,
  ledgerBalanceCents: 482317,
  balanceAsOf: "2026-10-31",
  expectedBalanceCents: 482317,
  balanceCheck: "passed",
  fileBalanceCheck: "notChecked",
  ...overrides,
});

beforeEach(() => backend.set("list_imports", []).set("list_csv_layouts", []));
const renderControls = () => renderWithClient(<ImportControls />);
const history = () => (backend.get("list_imports") as ImportRecord[]).map((i) => i.fileName);
const layouts = () => (backend.get("list_csv_layouts") as CsvLayout[]).map(({ name, mapping }) => ({ name, mapping }));

test.each([
  ["passed", {}, "Balance check passed. The bank's balance of $4,823.17 matches your previous import."],
  [
    "mismatch",
    { expectedBalanceCents: 402150 },
    "Balance doesn't match. Your previous import says it should be $4,021.50, but the bank reports $4,823.17.",
  ],
  ["baseline", { expectedBalanceCents: null }, "First balance recorded. The bank reports $4,823.17."],
  ["notChecked", { ledgerBalanceCents: null, expectedBalanceCents: null }, "Balance not checked."],
] as const)("shows the import summary with a %s balance check", async (balanceCheck, overrides, text) => {
  backend.set("import_file", imported({ ...summary, ...overrides, balanceCheck }));
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));

  await screen.findByText("Imported checking-2026-10.qfx");
  const status = screen.getByRole("status");
  expect(within(status).getByText("12 transactions added, 1 duplicate skipped.")).toBeTruthy();
  expect(status.textContent).toContain(text);

  fireEvent.click(screen.getByRole("button", { name: "Dismiss import summary" }));
  expect(screen.queryByText("Imported checking-2026-10.qfx")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Import file" }));
});

test("does nothing when the file picker is cancelled", async () => {
  backend.set("import_file", null);
  const release = backend.hold("import_file");
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  const pending = await screen.findByRole("button", { name: "Importing…" });
  expect(pending.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(pending);
  expect(screen.getByRole("button", { name: "Importing…" })).toBe(pending);

  release();
  await screen.findByRole("button", { name: "Import file" });
  expect(screen.queryByText(/Imported/)).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(history()).toEqual([]);
});

// Stand-in for the rows on the Transactions page around the controls.
function Ledger() {
  return <output aria-label="Unreviewed">{useQuery({ queryKey: UNREVIEWED_COUNT_KEY, queryFn: unreviewedCount }).data}</output>;
}

test("an import shows up in the history and refreshes the rows around it", async () => {
  backend.set("import_file", imported(summary)).set("unreviewed_count", 0);
  renderWithClient(
    <>
      <Ledger />
      <ImportControls />
    </>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Import history" }));
  expect(await screen.findByRole("heading", { name: "No imports yet" })).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(screen.getByRole("status", { name: "Unreviewed" }).textContent).toBe("0"));

  // The import adds rows the model then answers.
  backend.set("unreviewed_count", 12);
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  await screen.findByText("Imported checking-2026-10.qfx");
  await waitFor(() => expect(screen.getByRole("status", { name: "Unreviewed" }).textContent).toBe("12"));
  fireEvent.click(screen.getByRole("button", { name: "Import history" }));
  expect(await screen.findByRole("button", { name: "Revert checking-2026-10.qfx" })).toBeTruthy();
});

test("shows an import error with a next step", async () => {
  backend.fail("import_file", { kind: "Import", message: "Zeni only imports US dollar statements; this file is in EUR." });
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));

  const alert = within(await screen.findByRole("alert"));
  expect(alert.getByText("Couldn't import the file")).toBeTruthy();
  expect(alert.getByText("Zeni only imports US dollar statements; this file is in EUR.")).toBeTruthy();
  expect(alert.getByText("Nothing was imported. Check the file, or download it from your bank again, then retry.")).toBeTruthy();
  expect(history()).toEqual([]);

  fireEvent.click(alert.getByRole("button", { name: "Dismiss error" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Import file" }));
});

test("a failed import clears the previous import's summary", async () => {
  backend.set("import_file", imported(summary));
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  await screen.findByText("Imported checking-2026-10.qfx");

  backend.fail("import_file", { kind: "Import", message: "Zeni only imports US dollar statements; this file is in EUR." });
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  const alert = within(await screen.findByRole("alert"));
  expect(screen.queryByText("Imported checking-2026-10.qfx")).toBeNull();
  fireEvent.click(alert.getByRole("button", { name: "Dismiss error" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(screen.queryByText("Imported checking-2026-10.qfx")).toBeNull();
});

test("lists the import history with balance flags", async () => {
  backend.set("list_imports", [
    record({}),
    record({ id: 2, fileName: "checking-2026-09.ofx", format: "ofx", rowCount: 1, ledgerBalanceCents: 397150, expectedBalanceCents: 402150, balanceCheck: "mismatch" }),
    record({ id: 1, fileName: "checking-2026-08.qfx", balanceCheck: "baseline" }),
    record({ id: 0, fileName: "checking-2026-07.qfx", ledgerBalanceCents: null, expectedBalanceCents: null, balanceCheck: "notChecked" }),
  ]);
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import history" }));

  const sheet = within(await screen.findByRole("dialog", { name: "Import history" }));
  const items = await sheet.findAllByRole("listitem");
  expect(items.map((item) => within(item).getByRole("button").getAttribute("aria-label"))).toEqual([
    "Revert checking-2026-10.qfx",
    "Revert checking-2026-09.ofx",
    "Revert checking-2026-08.qfx",
    "Revert checking-2026-07.qfx",
  ]);
  expect(within(items[0]).getByText("Balance check passed")).toBeTruthy();
  expect(within(items[0]).getByText(/QFX ·/).textContent).toMatch(/· 12 transactions$/);
  expect(within(items[1]).getByText(/OFX ·/).textContent).toMatch(/· 1 transaction$/);
  expect(within(items[1]).getByText("Balance doesn't match:").parentElement!.textContent).toBe(
    "Balance doesn't match: expected $4,021.50, bank reports $3,971.50",
  );
  expect(within(items[2]).getByText("First balance recorded")).toBeTruthy();
  expect(within(items[3]).getByText("Balance not checked")).toBeTruthy();
});

test("shows the import history loading state", async () => {
  const loaded = deferred<ImportRecord[]>();
  backend.on("list_imports", () => loaded.promise);
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import history" }));

  const sheet = within(await screen.findByRole("dialog", { name: "Import history" }));
  expect(sheet.getByRole("status").textContent).toBe("Loading import history…");
  expect(sheet.queryByRole("list")).toBeNull();

  loaded.resolve([record({})]);
  expect(await sheet.findAllByRole("listitem")).toHaveLength(1);
  expect(sheet.getByRole("status").textContent).toBe("");
});

test("shows an empty import history", async () => {
  backend.set("list_imports", []);
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import history" }));
  expect(await screen.findByRole("heading", { name: "No imports yet" })).toBeTruthy();
});

test("shows an error when the import history fails to load", async () => {
  backend.fail("list_imports", { kind: "Database", message: "disk I/O error" });
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import history" }));
  expect(within(await screen.findByRole("alert")).getByText("Couldn't load import history")).toBeTruthy();

  backend.set("list_imports", [record({})]);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("button", { name: "Revert checking-2026-10.qfx" })).toBeTruthy();
});

test("reverts an import after confirming and drops its summary", async () => {
  backend.set("import_file", imported(summary));
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  await screen.findByText("Imported checking-2026-10.qfx");
  fireEvent.click(screen.getByRole("button", { name: "Import history" }));
  fireEvent.click(await screen.findByRole("button", { name: "Revert checking-2026-10.qfx" }));

  const dialog = within(await screen.findByRole("alertdialog", { name: "Revert this import?" }));
  expect(dialog.getByText("Zeni permanently deletes checking-2026-10.qfx and its 12 transactions. This can't be undone.")).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Revert import" }));

  expect(await screen.findByText("Reverted checking-2026-10.qfx.")).toBeTruthy();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(await screen.findByRole("heading", { name: "No imports yet" })).toBeTruthy();
  expect(history()).toEqual([]);
  expect(screen.queryByText("Imported checking-2026-10.qfx")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Import history" }));
});

test("keeps the summary when a different import is reverted", async () => {
  backend.set("import_file", imported(summary));
  backend.set("list_imports", [record({ id: 2, fileName: "checking-2026-09.ofx" })]);
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  await screen.findByText("Imported checking-2026-10.qfx");
  fireEvent.click(screen.getByRole("button", { name: "Import history" }));
  fireEvent.click(await screen.findByRole("button", { name: "Revert checking-2026-09.ofx" }));
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Revert import" }));

  expect(await screen.findByText("Reverted checking-2026-09.ofx.")).toBeTruthy();
  expect(screen.getByText("Imported checking-2026-10.qfx")).toBeTruthy();
});

test("keeps the revert dialog open when the revert fails", async () => {
  backend.set("list_imports", [record({})]);
  backend.fail("revert_import", { kind: "NotFound", message: "import 3 not found" });
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import history" }));
  fireEvent.click(await screen.findByRole("button", { name: "Revert checking-2026-10.qfx" }));
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Revert import" }));

  const dialog = within(await screen.findByRole("alertdialog", { name: "Revert this import?" }));
  expect(within(await dialog.findByRole("alert")).getByText("Couldn't revert the import")).toBeTruthy();
  expect(history()).toEqual(["checking-2026-10.qfx"]);
});

test("cancelling the revert dialog keeps the import", async () => {
  backend.set("list_imports", [record({})]);
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import history" }));
  fireEvent.click(await screen.findByRole("button", { name: "Revert checking-2026-10.qfx" }));
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }));

  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.getByRole("button", { name: "Revert checking-2026-10.qfx" })).toBeTruthy();
  expect(history()).toEqual(["checking-2026-10.qfx"]);
});

const csvSummary: ImportSummary = {
  ...summary,
  fileName: "checking-2026-10.csv",
  format: "csv",
  added: 27,
  duplicates: 0,
  notPosted: 1,
  reviewSkipped: 2,
  fileBalanceCheck: "passed",
};

const headers = ["Transaction ID", "Posting Date", "Effective Date", "Transaction Type", "Amount", "Check Number", "Reference Number", "Description", "Transaction Category", "Type", "Balance", "Memo", "Extended Description", "Posting Status"];
const needsMapping: ImportStep = { step: "needsMapping", data: { fileName: "checking-2026-10.csv", headers, rows: [] } };

const previewRow = (overrides: Partial<CsvPreviewRow>): CsvPreviewRow => ({
  line: 2,
  postedDate: "2026-10-30",
  amountCents: 210000,
  description: "ACME CORP PAYROLL",
  transactionId: null,
  memo: null,
  transactionType: null,
  runningBalanceCents: 1029791,
  postingStatus: "Posted",
  bankCategory: null,
  error: null,
  ...overrides,
});

const review: ImportStep = {
  step: "review",
  data: {
    fileName: "checking-2026-10.csv",
    format: "csv",
    pairs: [
      {
        rowIndex: 4,
        newRow: { postedDate: "2026-10-05", amountCents: -4500, description: "CITY WATER UTILITY" },
        existing: { postedDate: "2026-10-03", amountCents: -4500, description: "CITY WATER" },
        existingFileName: "checking-2026-10.ofx",
        existingFormat: "ofx",
      },
      {
        rowIndex: 9,
        newRow: { postedDate: "2026-10-12", amountCents: -1850, description: "CORNER COFFEE" },
        existing: { postedDate: "2026-10-12", amountCents: -1850, description: "CORNER COFFEE ROASTERS" },
        existingFileName: "checking-2026-10.ofx",
        existingFormat: "ofx",
      },
      {
        rowIndex: 11,
        newRow: { postedDate: "2026-10-20", amountCents: -3275, description: "SHELL FUEL" },
        existing: { postedDate: "2026-10-21", amountCents: -3275, description: "SHELL FUEL 0193" },
        existingFileName: "checking-2026-10.ofx",
        existingFormat: "ofx",
      },
    ],
  },
};

test("shows the CSV additions in the summary", async () => {
  backend.set("import_file", imported(csvSummary));
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));

  await screen.findByText("Imported checking-2026-10.csv");
  const status = within(screen.getByRole("status"));
  expect(status.getByText("1 row not posted, skipped.")).toBeTruthy();
  expect(status.getByText("2 possible duplicates skipped in review.")).toBeTruthy();
  expect(status.getByText("Running balance check passed.").parentElement!.className).not.toContain("text-destructive");
});

test("flags a running balance mismatch and hides zero counts", async () => {
  backend.set("import_file", imported({ ...csvSummary, notPosted: 0, reviewSkipped: 0, fileBalanceCheck: "mismatch" }));
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));

  await screen.findByText("Imported checking-2026-10.csv");
  const status = within(screen.getByRole("status"));
  expect(status.getByText("Running balances don't add up.").parentElement!.className).toContain("text-destructive");
  expect(status.queryByText(/not posted/)).toBeNull();
  expect(status.queryByText(/in review/)).toBeNull();
});

test("shows the categorize notice under the summary", async () => {
  const notice = "Imported. Categorizing didn't start: Ollama isn't running.";
  backend.set("import_file", imported({ ...summary, categorizeNotice: notice }));
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));

  await screen.findByText("Imported checking-2026-10.qfx");
  expect(within(screen.getByRole("status")).getByText(notice)).toBeTruthy();
});

test("shows no categorize notice when there is none", async () => {
  backend.set("import_file", imported(summary));
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));

  await screen.findByText("Imported checking-2026-10.qfx");
  expect(screen.queryByText(/Categorizing/)).toBeNull();
});

test("hides the running balance line when it wasn't checked", async () => {
  backend.set("import_file", imported(summary));
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  await screen.findByText("Imported checking-2026-10.qfx");
  expect(screen.queryByText(/Running balance/)).toBeNull();
});

test("maps a new CSV layout with guessed columns, previews it and imports", async () => {
  backend.set("import_file", needsMapping);
  backend.set("preview_csv_mapping", [previewRow({}), previewRow({ line: 3, error: "Amount: 0.00500 isn't a whole number of cents." })]);
  backend.set("save_csv_layout", imported(csvSummary));
  const release = backend.hold("save_csv_layout");
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));

  const dialog = within(await screen.findByRole("dialog", { name: "Map the columns of checking-2026-10.csv" }));
  // The guessed columns, by header name.
  const mapping: CsvMapping = {
    dateFormat: "MM/DD/YYYY",
    postedDate: 1,
    description: 7,
    amount: { kind: "signed", column: 4 },
    transactionId: 0,
    memo: 12,
    transactionType: 3,
    runningBalance: 10,
    postingStatus: 13,
    bankCategory: 8,
  };
  expect(dialog.getByRole("combobox", { name: "Posted date" }).textContent).toBe("Posting Date");
  expect(dialog.getByRole("combobox", { name: "Memo" }).textContent).toBe("Extended Description");
  const table = within(await dialog.findByRole("table", { name: "Preview of the first rows" }));
  const rows = table.getAllByRole("row");
  expect(within(rows[1]).getByText("$2,100.00")).toBeTruthy();
  expect(within(rows[1]).getByText("$10,297.91")).toBeTruthy();
  expect(within(rows[2]).getByText("Amount: 0.00500 isn't a whole number of cents.")).toBeTruthy();

  // The name is required.
  fireEvent.click(dialog.getByRole("button", { name: "Save and import" }));
  expect(dialog.getByText("Enter a layout name.")).toBeTruthy();
  await settle();
  expect(layouts()).toEqual([]);

  fireEvent.change(dialog.getByRole("textbox", { name: "Layout name" }), { target: { value: "  Example Bank  " } });
  fireEvent.click(dialog.getByRole("button", { name: "Save and import" }));
  const saving = await dialog.findByRole("button", { name: "Saving…" });
  expect(saving.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(saving);

  release();
  await screen.findByText("Imported checking-2026-10.csv");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(layouts()).toEqual([{ name: "Example Bank", mapping }]);
  expect(history()).toEqual(["checking-2026-10.csv"]);
});

test("switching to debit and credit columns asks for them before previewing", async () => {
  backend.set("import_file", { step: "needsMapping", data: { fileName: "card.csv", headers: ["Date", "Description", "Debit", "Credit"], rows: [] } });
  backend.set("preview_csv_mapping", [previewRow({})]);
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));

  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.getByRole("radio", { name: "Debit and credit columns" }).getAttribute("aria-checked")).toBe("true");
  expect(dialog.getByRole("combobox", { name: "Debit column" }).textContent).toBe("Debit");
  expect(dialog.getByRole("combobox", { name: "Credit column" }).textContent).toBe("Credit");
  fireEvent.click(dialog.getByRole("radio", { name: "One signed column" }));
  expect(dialog.getByText("Choose the required columns to see a preview.")).toBeTruthy();
  fireEvent.change(dialog.getByRole("textbox", { name: "Layout name" }), { target: { value: "Card" } });
  fireEvent.click(dialog.getByRole("button", { name: "Save and import" }));
  expect(dialog.getByText("Choose a column.")).toBeTruthy();
  await settle();
  expect(layouts()).toEqual([]);
});

test("keeps the mapping dialog open when saving fails", async () => {
  backend.set("import_file", needsMapping);
  backend.set("preview_csv_mapping", [previewRow({})]);
  backend.fail("save_csv_layout", { kind: "Import", message: "Line 7: Amount 0.00500 isn't a whole number of cents." });
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));

  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.change(dialog.getByRole("textbox", { name: "Layout name" }), { target: { value: "Example Bank" } });
  fireEvent.click(dialog.getByRole("button", { name: "Save and import" }));
  const alert = within(await dialog.findByRole("alert"));
  expect(alert.getByText("Couldn't save the layout")).toBeTruthy();
  expect(alert.getByText("Check the chosen columns and date format, or cancel.")).toBeTruthy();
  expect(alert.getByText("Line 7: Amount 0.00500 isn't a whole number of cents.")).toBeTruthy();
  expect(screen.getByRole("dialog", { name: "Map the columns of checking-2026-10.csv" })).toBeTruthy();
  expect(history()).toEqual([]);
});

test("shows a preview error in the mapping dialog", async () => {
  backend.set("import_file", needsMapping);
  backend.fail("preview_csv_mapping", { kind: "Validation", message: "A column can hold only one field." });
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  const alert = within(await within(await screen.findByRole("dialog")).findByRole("alert"));
  expect(alert.getByText("Couldn't preview the mapping")).toBeTruthy();
});

test("cancelling the mapping dialog stores nothing", async () => {
  backend.set("import_file", needsMapping);
  backend.set("preview_csv_mapping", []);
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  const dialog = within(await screen.findByRole("dialog"));
  expect(await dialog.findByText("This file has no rows to preview.")).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));

  expect(await screen.findByText("Cancelled importing checking-2026-10.csv")).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(layouts()).toEqual([]);
  expect(history()).toEqual([]);
});

test("maps a layout, then reviews possible duplicates and imports the answers", async () => {
  backend.set("import_file", needsMapping);
  backend.set("preview_csv_mapping", [previewRow({})]);
  backend.set("save_csv_layout", review);
  const release = backend.hold("commit_import");
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  const mappingDialog = within(await screen.findByRole("dialog"));
  fireEvent.change(mappingDialog.getByRole("textbox", { name: "Layout name" }), { target: { value: "Example Bank" } });
  fireEvent.click(mappingDialog.getByRole("button", { name: "Save and import" }));

  const dialog = within(await screen.findByRole("dialog", { name: "Check possible duplicates" }));
  const pairs = dialog.getAllByRole("listitem");
  const rows = within(within(pairs[0]).getByRole("table", { name: "Possible duplicate: CITY WATER UTILITY" })).getAllByRole("row");
  expect(rows.slice(1).map((row) => row.textContent)).toEqual([
    "This fileOct 5, 2026CITY WATER UTILITY-$45.00",
    "checking-2026-10.ofx (OFX)Oct 3, 2026CITY WATER-$45.00",
  ]);
  expect(within(pairs[0]).getByRole("radiogroup", { name: "Is it the same transaction? CITY WATER UTILITY" })).toBeTruthy();

  // Every pair needs an answer.
  fireEvent.click(within(pairs[0]).getByRole("radio", { name: "Yes, duplicate (skip it)" }));
  fireEvent.click(within(pairs[1]).getByRole("radio", { name: "No (import it)" }));
  fireEvent.click(dialog.getByRole("button", { name: "Confirm and import" }));
  expect(dialog.getByRole("alert").textContent).toBe("Answer every row first. 1 row is left.");
  const unansweredGroup = within(pairs[2]).getByRole("radiogroup");
  expect(unansweredGroup.getAttribute("aria-invalid")).toBe("true");
  const message = within(pairs[2]).getByText("Choose an answer.");
  expect(unansweredGroup.getAttribute("aria-describedby")).toBe(message.id);
  for (const radio of within(pairs[2]).getAllByRole("radio")) expect(radio.getAttribute("aria-describedby")).toBe(message.id);
  expect(within(pairs[0]).queryByText("Choose an answer.")).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(within(pairs[2]).getByRole("radio", { name: "Yes, duplicate (skip it)" })));
  expect(history()).toEqual([]);

  fireEvent.click(within(pairs[2]).getByRole("radio", { name: "Yes, duplicate (skip it)" }));
  fireEvent.click(dialog.getByRole("button", { name: "Confirm and import" }));
  const importing = await dialog.findByRole("button", { name: "Importing…" });
  expect(importing.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(importing);

  release();
  await screen.findByText("Imported checking-2026-10.csv");
  expect(screen.queryByRole("dialog")).toBeNull();
  // Two of the three were answered as duplicates.
  expect(within(screen.getByRole("status")).getByText("2 possible duplicates skipped in review.")).toBeTruthy();
  expect(layouts().map((layout) => layout.name)).toEqual(["Example Bank"]);
  expect(history()).toEqual(["checking-2026-10.csv"]);
});

test("keeps the review dialog open when the commit fails", async () => {
  backend.set("import_file", { ...review, data: { ...review.data, pairs: [review.data.pairs[0]] } } as ImportStep);
  backend.fail("commit_import", { kind: "NotFound", message: "There is no import waiting. Choose the file again." });
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Check possible duplicates" }));
  fireEvent.click(dialog.getByRole("radio", { name: "No (import it)" }));
  fireEvent.click(dialog.getByRole("button", { name: "Confirm and import" }));
  expect(within(await dialog.findByRole("alert")).getByText("There is no import waiting. Choose the file again.")).toBeTruthy();
  expect(history()).toEqual([]);
});

test("cancelling the review stores nothing", async () => {
  backend.set("import_file", review);
  const release = backend.hold("cancel_import");
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Check possible duplicates" }));
  fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
  const cancelling = await dialog.findByRole("button", { name: "Cancelling…" });
  expect(cancelling.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(cancelling);
  expect(dialog.getByRole("button", { name: "Cancelling…" })).toBe(cancelling);

  release();
  expect(await screen.findByText("Cancelled importing checking-2026-10.csv")).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(history()).toEqual([]);
});

test.each([
  ["saving", needsMapping],
  ["cancelling", needsMapping],
  ["pressing Escape on", review],
] as const)("%s a dialog returns focus to the Import file button", async (action, step) => {
  backend.set("import_file", step);
  backend.set("preview_csv_mapping", [previewRow({})]);
  backend.set("save_csv_layout", imported(csvSummary));
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  const dialog = await screen.findByRole("dialog");
  if (action === "saving") {
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Layout name" }), { target: { value: "Example Bank" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save and import" }));
  } else if (action === "cancelling") fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  else fireEvent.keyDown(dialog, { key: "Escape" });

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Import file" })));
});

test("changing a column previews the new mapping", async () => {
  backend.set("import_file", needsMapping);
  // The preview shows which column the memo comes from.
  backend.on("preview_csv_mapping", (mapping: CsvMapping) => [previewRow({ memo: `From column ${mapping.memo}` })]);
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  const dialog = within(await screen.findByRole("dialog"));
  expect(await dialog.findByText("From column 12")).toBeTruthy();

  const memo = dialog.getByRole("combobox", { name: "Memo" });
  expect(memo.textContent).toBe("Extended Description");
  fireEvent.keyDown(memo, { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "Memo" }));

  expect(await dialog.findByText("From column 11")).toBeTruthy();
  expect(dialog.getByRole("combobox", { name: "Memo" }).textContent).toBe("Memo");
});

test("a failed save moves focus to the first invalid field", async () => {
  backend.set("import_file", { step: "needsMapping", data: { fileName: "card.csv", headers: ["Date", "Description", "Debit", "Credit"], rows: [] } });
  backend.set("preview_csv_mapping", [previewRow({})]);
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  const dialog = within(await screen.findByRole("dialog"));

  fireEvent.click(dialog.getByRole("button", { name: "Save and import" }));
  await waitFor(() => expect(document.activeElement).toBe(dialog.getByRole("textbox", { name: "Layout name" })));

  fireEvent.change(dialog.getByRole("textbox", { name: "Layout name" }), { target: { value: "Card" } });
  fireEvent.click(dialog.getByRole("radio", { name: "One signed column" }));
  fireEvent.click(dialog.getByRole("button", { name: "Save and import" }));
  const amount = dialog.getByRole("combobox", { name: "Amount column" });
  expect(amount.getAttribute("aria-required")).toBe("true");
  await waitFor(() => expect(document.activeElement).toBe(amount));
  expect(layouts()).toEqual([]);
});

test("shows the preview loading state until the preview arrives", async () => {
  backend.set("import_file", needsMapping);
  backend.set("preview_csv_mapping", [previewRow({})]);
  const release = backend.hold("preview_csv_mapping");
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  const dialog = within(await screen.findByRole("dialog"));
  await settle();

  const section = dialog.getByRole("region", { name: "Preview" });
  expect(section.getAttribute("aria-busy")).toBe("true");
  expect(dialog.queryByRole("table")).toBeNull();
  expect(dialog.queryByText("This file has no rows to preview.")).toBeNull();

  release();
  expect(await dialog.findByRole("table", { name: "Preview of the first rows" })).toBeTruthy();
  expect(section.getAttribute("aria-busy")).toBe("false");
});

test("a failed cancel closes the dialog and shows the error", async () => {
  backend.set("import_file", review);
  backend.fail("cancel_import", { kind: "Database", message: "disk I/O error" });
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));

  const alert = within(await screen.findByRole("alert"));
  expect(alert.getByText("Couldn't cancel the import")).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Import file" })));
  expect(history()).toEqual([]);

  fireEvent.click(alert.getByRole("button", { name: "Dismiss error" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Import file" }));
});

test("cancelling clears the previous summary and the notice can be dismissed", async () => {
  backend.set("import_file", imported(summary));
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  await screen.findByText("Imported checking-2026-10.qfx");
  backend.set("import_file", review);
  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));

  expect(await screen.findByText("Cancelled importing checking-2026-10.csv")).toBeTruthy();
  expect(screen.getByText("Nothing was stored.")).toBeTruthy();
  expect(screen.queryByText("Imported checking-2026-10.qfx")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Dismiss notice" }));
  expect(screen.queryByText("Cancelled importing checking-2026-10.csv")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Import file" }));
});

test("flags a CSV import whose running balances don't add up in the history", async () => {
  backend.set("list_imports", [
    record({ id: 5, fileName: "checking-2026-11.csv", format: "csv", fileBalanceCheck: "mismatch" }),
    record({ id: 4, fileName: "checking-2026-10.csv", format: "csv", fileBalanceCheck: "passed" }),
  ]);
  renderControls();
  fireEvent.click(screen.getByRole("button", { name: "Import history" }));

  const items = await within(await screen.findByRole("dialog", { name: "Import history" })).findAllByRole("listitem");
  expect(within(items[0]).getByText(/CSV ·/)).toBeTruthy();
  expect(within(items[0]).getByText("Running balances in this file don't add up")).toBeTruthy();
  expect(within(items[1]).getByText(/CSV ·/)).toBeTruthy();
  expect(within(items[1]).queryByText(/Running balances/)).toBeNull();
});

test("shows the after-import run in the banner once the import commits", async () => {
  backend.set("job_status", { running: null, last: null }).set("import_file", imported(summary));
  renderWithClient(
    <>
      <CategorizeBanner />
      <ImportControls />
    </>,
  );
  await settle();
  // The commit starts categorizing the new rows.
  backend.set("job_status", { running: { kind: "afterImport", label: "Categorizing new rows", done: 0, total: 12 }, last: null });

  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  expect(await screen.findByText("Categorizing 0 of 12")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
});
