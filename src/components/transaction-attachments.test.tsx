import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { TransactionAttachments } from "@/components/transaction-attachments";
import { formatSize } from "@/lib/backup-format";
import { backend, never, renderWithClient, settle } from "@/test-setup";
import type { AttachFilesResult } from "@/types/bindings/AttachFilesResult";
import type { Attachment } from "@/types/bindings/Attachment";
import type { Transaction } from "@/types/bindings/Transaction";

vi.mock("@/components/attachment-viewer-dialog", () => ({
  AttachmentViewerDialog: ({ attachment }: { attachment: Attachment | null }) => (attachment ? <p>Viewing {attachment.name}</p> : null),
}));

const row: Transaction = {
  id: 1,
  importId: 1,
  accountId: 1,
  accountName: "Checking",
  postedDate: "2026-10-31",
  amountCents: -1850,
  description: "CORNER COFFEE",
  memo: null,
  transactionType: null,
  runningBalanceCents: null,
  nickname: null,
  categoryId: null,
  category: null,
  setBy: null,
  reviewed: false,
  note: null,
  linkedAccount: null,
  lineCount: 0,
  attachmentCount: 0,
  discrepancyCents: 0,
};
const picture: Attachment = { id: 7, transactionId: 1, name: "receipt.png", kind: "image", sizeBytes: 2048 };
const invoice: Attachment = { id: 8, transactionId: 1, name: "invoice.pdf", kind: "pdf", sizeBytes: 150000 };

const stored = () => (backend.get("list_attachments") as Record<string, Attachment[]>)["1"] ?? [];
const picked = (result: Partial<AttachFilesResult>) => backend.set("attach_files", { attached: [], refused: [], ...result });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const renderSection = (changes: Partial<Transaction> = {}) => {
  const shown = { ...row, ...changes };
  backend.set("list_transactions", { rows: [shown], total: 1 });
  return renderWithClient(<TransactionAttachments row={shown} />);
};

beforeEach(() => {
  backend.set("list_attachments", {});
});

test.each<[string, Partial<Transaction>]>([
  ["an unsplit row", {}],
  ["a split row", { lineCount: 2, discrepancyCents: 500 }],
  ["a linked transfer", { linkedAccount: "Savings" }],
])("%s shows an empty Attachments section with an Attach… button", async (_name, changes) => {
  renderSection(changes);
  expect(await screen.findByText("No attachments")).toBeTruthy();
  expect(screen.getByText("Attachments")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Attach…" })).toBeTruthy();
});

test("stored files show as tiles with their names, each with an open and a remove button", async () => {
  backend.set("list_attachments", { "1": [picture, invoice] });
  renderSection();
  expect(await screen.findByRole("button", { name: "Open receipt.png" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Open invoice.pdf" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Remove receipt.png" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Remove invoice.pdf" })).toBeTruthy();
  expect(screen.queryByText("No attachments")).toBeNull();
});

test("a picture tile shows a thumbnail, a PDF tile a file icon, and each shows its size after the name", async () => {
  const created: Blob[] = [];
  URL.createObjectURL = vi.fn((blob: Blob) => (created.push(blob), `blob:thumb-${created.length}`));
  URL.revokeObjectURL = vi.fn();
  backend.set("list_attachments", { "1": [picture, invoice] });
  renderSection();
  const pictureTile = within(await screen.findByRole("button", { name: "Open receipt.png" }));
  const pdfTile = within(screen.getByRole("button", { name: "Open invoice.pdf" }));

  await waitFor(() => expect(pictureTile.getByRole("img", { hidden: true }).getAttribute("src")).toMatch(/^blob:thumb-/));
  expect(pdfTile.queryByRole("img", { hidden: true })).toBeNull();
  expect(screen.getByRole("button", { name: "Open invoice.pdf" }).querySelector("svg.lucide-file-text")).not.toBeNull();
  expect(screen.getByRole("button", { name: "Open receipt.png" }).querySelector("svg.lucide-image")).toBeNull();

  expect(pictureTile.getByText(formatSize(picture.sizeBytes))).toBeTruthy();
  expect(pdfTile.getByText(formatSize(invoice.sizeBytes))).toBeTruthy();
  const text = (name: string) => screen.getByRole("button", { name }).textContent!;
  expect(text("Open receipt.png").indexOf(formatSize(picture.sizeBytes))).toBeGreaterThan(text("Open receipt.png").indexOf("receipt.png"));
  expect(text("Open invoice.pdf").indexOf(formatSize(invoice.sizeBytes))).toBeGreaterThan(text("Open invoice.pdf").indexOf("invoice.pdf"));
});

test("a tile opens the viewer for its file", async () => {
  backend.set("list_attachments", { "1": [picture, invoice] });
  renderSection();
  fireEvent.click(await screen.findByRole("button", { name: "Open invoice.pdf" }));
  expect(await screen.findByText("Viewing invoice.pdf")).toBeTruthy();
});

test("Attach… adds the chosen files as tiles", async () => {
  picked({ attached: [picture] });
  renderSection();
  await screen.findByText("No attachments");
  press("Attach…");
  expect(await screen.findByRole("button", { name: "Open receipt.png" })).toBeTruthy();
  expect(screen.queryByText("No attachments")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(stored()).toEqual([picture]);
});

test("refused files are named with their reason while the rest still attach", async () => {
  picked({
    attached: [picture],
    refused: [
      { name: "notes.txt", reason: "Only pictures and PDFs can be attached." },
      { name: "huge.pdf", reason: "That file is over 20 MB." },
    ],
  });
  renderSection();
  await screen.findByText("No attachments");
  press("Attach…");
  expect(await screen.findByRole("button", { name: "Open receipt.png" })).toBeTruthy();
  const alert = within(await screen.findByRole("alert"));
  expect(alert.getByText(/notes\.txt/)).toBeTruthy();
  expect(alert.getByText(/Only pictures and PDFs can be attached\./)).toBeTruthy();
  expect(alert.getByText(/huge\.pdf/)).toBeTruthy();
  expect(alert.getByText(/That file is over 20 MB\./)).toBeTruthy();
});

test("cancelling the picker changes nothing and shows no message", async () => {
  renderSection();
  await screen.findByText("No attachments");
  press("Attach…");
  await settle();
  expect(screen.getByText("No attachments")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a failed attach shows the error", async () => {
  backend.fail("attach_files", { kind: "NotFound", message: "That transaction no longer exists." });
  renderSection();
  await screen.findByText("No attachments");
  press("Attach…");
  expect((await screen.findByRole("alert")).textContent).toContain("That transaction no longer exists.");
});

test("while the picker is open Attach… is busy and a second press does nothing", async () => {
  const requests: unknown[] = [];
  const release = backend.hold("attach_files");
  backend.on("attach_files", (request: unknown) => (requests.push(request), { attached: [picture], refused: [] }));
  renderSection();
  await screen.findByText("No attachments");
  press("Attach…");
  await waitFor(() => expect(screen.getByRole("button", { name: "Attach…" }).getAttribute("aria-disabled")).toBe("true"));
  press("Attach…");
  release();
  expect(await screen.findByRole("button", { name: "Open receipt.png" })).toBeTruthy();
  expect(requests).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Attach…" }).getAttribute("aria-disabled")).not.toBe("true");
});

test("loading shows a skeleton and no empty message", async () => {
  backend.on("list_attachments", never);
  renderSection();
  await settle();
  expect(document.querySelector('[data-slot="skeleton"]')).not.toBeNull();
  expect(screen.queryByText("No attachments")).toBeNull();
});

test("a load error shows the message and Try again loads the files", async () => {
  backend.set("list_attachments", { "1": [picture] });
  backend.failOnce("list_attachments", { kind: "Database", message: "disk on fire" });
  renderSection();
  expect((await screen.findByRole("alert")).textContent).toContain("disk on fire");
  press("Try again");
  expect(await screen.findByRole("button", { name: "Open receipt.png" })).toBeTruthy();
});

test("Remove asks first, and Cancel keeps the file", async () => {
  backend.set("list_attachments", { "1": [picture] });
  renderSection();
  fireEvent.click(await screen.findByRole("button", { name: "Remove receipt.png" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByText("Remove receipt.png?")).toBeTruthy();
  const note = dialog.textContent!;
  expect(note).toMatch(/original[^.]*(stays|untouched|unchanged|not (changed|touched|deleted))/i);
  expect(note).toMatch(/(earlier|older|existing|previous)\s+backups?[^.]*(keep|still|untouched|unchanged|not (changed|touched|deleted))/i);
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(screen.getByRole("button", { name: "Open receipt.png" })).toBeTruthy();
  expect(stored()).toEqual([picture]);
});

test("confirming Remove deletes the file and only that tile goes", async () => {
  backend.set("list_attachments", { "1": [picture, invoice] });
  renderSection();
  fireEvent.click(await screen.findByRole("button", { name: "Remove receipt.png" }));
  const dialog = await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Open receipt.png" })).toBeNull());
  expect(screen.getByRole("button", { name: "Open invoice.pdf" })).toBeTruthy();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(stored()).toEqual([invoice]);
});

test("a failed remove shows the error and keeps the tile", async () => {
  backend.set("list_attachments", { "1": [picture] });
  backend.fail("remove_attachment", { kind: "Database", message: "disk on fire" });
  renderSection();
  fireEvent.click(await screen.findByRole("button", { name: "Remove receipt.png" }));
  const dialog = await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
  expect((await screen.findAllByText(/disk on fire/)).length).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: "Open receipt.png" })).toBeTruthy();
});
