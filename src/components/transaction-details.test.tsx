import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { TransactionDetails } from "@/components/transaction-details";
import { renderPdfPageImages } from "@/lib/pdf";
import { backend, deferred, renderWithClient, settle } from "@/test-setup";
import type { Attachment } from "@/types/bindings/Attachment";
import type { Category } from "@/types/bindings/Category";
import type { OllamaSettings } from "@/types/bindings/OllamaSettings";
import type { ReadReceiptPageRequest } from "@/types/bindings/ReadReceiptPageRequest";
import type { ReceiptPage } from "@/types/bindings/ReceiptPage";
import type { SaveTransactionLinesRequest } from "@/types/bindings/SaveTransactionLinesRequest";
import type { Transaction } from "@/types/bindings/Transaction";
import type { TransactionLine } from "@/types/bindings/TransactionLine";

vi.mock("@/components/attachment-viewer-dialog", () => ({ AttachmentViewerDialog: () => null }));
vi.mock("@/lib/receipt-image", () => ({
  prepareImage: vi.fn(async () => "img"),
  turnUpsideDown: vi.fn(async (image: string) => `${image}+180`),
}));
vi.mock("@/lib/pdf", () => ({
  renderPdf: vi.fn(async () => []),
  renderPdfPageImages: vi.fn(async function* () {
    yield "p1";
    yield "p2";
  }),
}));

const category = (id: number, name: string, builtIn = false): Category => ({
  id,
  name,
  description: "",
  kind: "spending",
  sortOrder: id,
  rowCount: 0,
  nicknameCount: 0,
  budgetMonthCount: 0,
  cardPayment: false,
  builtIn,
});
const categories = [category(4, "Groceries"), category(5, "Dining out"), category(6, "Tip", true), category(7, "Sales tax", true), category(8, "Discount", true)];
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
  attachmentCount: 2,
  discrepancyCents: 0,
};
const picture: Attachment = { id: 7, transactionId: 1, name: "receipt.png", kind: "image", sizeBytes: 2048 };
const invoice: Attachment = { id: 8, transactionId: 1, name: "invoice.pdf", kind: "pdf", sizeBytes: 150000 };
const settings: OllamaSettings = { port: 11434, baseModel: "phi4-mini", autoCategorize: true, examplesPerCategory: 5, allowOverWindow: false, receiptModel: "qwen3.5:4b" };

const full: ReceiptPage = {
  lines: [
    { name: "Milk", amountCents: 350, categoryId: null },
    { name: "Coupon", amountCents: -100, categoryId: 8 },
    { name: "Sales tax", amountCents: 25, categoryId: 7 },
    { name: "Tip", amountCents: 50, categoryId: 6 },
  ],
  addsUp: true,
};
const wrong: ReceiptPage = { lines: [{ name: "Wrong", amountCents: 999, categoryId: null }], addsUp: false };
const pageOne: ReceiptPage = { lines: [{ name: "Milk", amountCents: 350, categoryId: null }], addsUp: true };
const pageTwo: ReceiptPage = { lines: [{ name: "Eggs", amountCents: 200, categoryId: null }], addsUp: true };

let stored: TransactionLine[];
let saves: SaveTransactionLinesRequest[];
let requests: string[];
beforeEach(() => {
  stored = [];
  saves = [];
  requests = [];
  backend.set("list_categories", categories);
  backend.set("ollama_settings", settings);
  backend.set("list_attachments", { "1": [picture, invoice] });
  backend.set("read_attachment", new ArrayBuffer(8));
  backend.on("list_transaction_lines", () => stored);
  backend.on("save_transaction_lines", (request: SaveTransactionLinesRequest) => {
    saves.push(request);
    stored = request.lines.map((line) => ({ name: line.name, amountCents: Math.round(Number(line.amount) * 100), categoryId: line.categoryId }));
    return null;
  });
});

const reading = (answer: (image: string) => ReceiptPage | null | Promise<ReceiptPage | null>) =>
  backend.on("read_receipt_page", ({ image }: ReadReceiptPageRequest) => (requests.push(image), answer(image)));
const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const fill = async (name: string) => {
  fireEvent.click(await screen.findByRole("button", { name }));
};
const renderDetails = (changes: Partial<Transaction> = {}) => renderWithClient(<TransactionDetails row={{ ...row, ...changes }} />);
const line = (n: number) => [input(`Line ${n} name`).value, input(`Line ${n} amount`).value];

test("AI fill is offered on a picture and on a PDF", async () => {
  renderDetails();
  expect(await screen.findByRole("button", { name: "AI fill receipt.png" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "AI fill invoice.pdf" })).toBeTruthy();
});

test("a read fills items, tax, tip and discount, items in the row's category and the rest in theirs", async () => {
  reading(() => full);
  renderDetails();
  await fill("AI fill receipt.png");
  expect(await screen.findByLabelText("Line 1 name")).toBeTruthy();
  expect(line(1)).toEqual(["Milk", "3.50"]);
  expect(line(2)).toEqual(["Coupon", "-1.00"]);
  expect(line(3)).toEqual(["Sales tax", "0.25"]);
  expect(line(4)).toEqual(["Tip", "0.50"]);
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Line 1 category" }).textContent).toBe("Dining out"));
  expect(screen.getByRole("combobox", { name: "Line 2 category" }).textContent).toBe("Discount");
  expect(screen.getByRole("combobox", { name: "Line 3 category" }).textContent).toBe("Sales tax");
  expect(screen.getByRole("combobox", { name: "Line 4 category" }).textContent).toBe("Tip");
  expect(requests).toEqual(["img"]);
});

test("the Discrepancy warning shows the gap between the filled lines and the bank amount", async () => {
  reading(() => full);
  renderDetails({ amountCents: -400 });
  await fill("AI fill receipt.png");
  const group = await screen.findByRole("group", { name: "Discrepancy" });
  expect(group.textContent).toContain("0.75");
});

test("no Discrepancy warning shows when the filled lines match the bank amount", async () => {
  reading(() => full);
  renderDetails({ amountCents: -325 });
  await fill("AI fill receipt.png");
  await screen.findByLabelText("Line 1 name");
  expect(screen.queryByRole("group", { name: "Discrepancy" })).toBeNull();
});

test("nothing is stored until Save, and Cancel leaves nothing", async () => {
  reading(() => full);
  renderDetails();
  await fill("AI fill receipt.png");
  await screen.findByLabelText("Line 1 name");
  expect(saves).toEqual([]);
  press("Cancel");
  expect(await screen.findByText("Not split")).toBeTruthy();
  expect(saves).toEqual([]);
  expect(stored).toEqual([]);
});

test("Save stores the filled lines as they stand", async () => {
  reading(() => full);
  renderDetails();
  await fill("AI fill receipt.png");
  await screen.findByLabelText("Line 1 name");
  fireEvent.change(input("Line 1 name"), { target: { value: "Oat milk" } });
  press("Save");
  await waitFor(() => expect(saves).toHaveLength(1));
  expect(saves[0].transactionId).toBe(1);
  expect(saves[0].lines).toEqual([
    { name: "Oat milk", amount: "3.50", categoryId: 5 },
    { name: "Coupon", amount: "-1.00", categoryId: 8 },
    { name: "Sales tax", amount: "0.25", categoryId: 7 },
    { name: "Tip", amount: "0.50", categoryId: 6 },
  ]);
});

test("with lines already there, AI fill asks first and Cancel keeps them", async () => {
  stored = [{ name: "Bread", amountCents: 400, categoryId: 4 }];
  reading(() => full);
  renderDetails({ lineCount: 1 });
  await screen.findByLabelText("Line 1 name");
  await fill("AI fill receipt.png");
  const dialog = await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await settle();
  expect(requests).toEqual([]);
  expect(line(1)).toEqual(["Bread", "4.00"]);
  expect(screen.queryByLabelText("Line 2 name")).toBeNull();
});

test("with lines already there, confirming replaces them with the read and stores nothing yet", async () => {
  stored = [{ name: "Bread", amountCents: 400, categoryId: 4 }];
  reading(() => full);
  renderDetails({ lineCount: 1 });
  await screen.findByLabelText("Line 1 name");
  await fill("AI fill receipt.png");
  const dialog = await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: /^Replace/ }));
  await waitFor(() => expect(line(1)).toEqual(["Milk", "3.50"]));
  expect(line(4)).toEqual(["Tip", "0.50"]);
  expect(saves).toEqual([]);
  expect(stored).toHaveLength(1);
});

test("a read that doesn't add up is read again upside down and the better read is kept", async () => {
  reading((image) => (image === "img" ? wrong : full));
  renderDetails();
  await fill("AI fill receipt.png");
  await waitFor(() => expect(line(1)).toEqual(["Milk", "3.50"]));
  expect(requests).toEqual(["img", "img+180"]);
  expect(screen.queryByDisplayValue("Wrong")).toBeNull();
});

test("a read that adds up is not read again", async () => {
  reading(() => full);
  renderDetails();
  await fill("AI fill receipt.png");
  await screen.findByLabelText("Line 1 name");
  await settle();
  expect(requests).toEqual(["img"]);
});

test("a PDF page that doesn't add up is not turned and read again", async () => {
  reading((image) => (image === "p1" ? wrong : pageTwo));
  renderDetails();
  await fill("AI fill invoice.pdf");
  await waitFor(() => expect(requests).toEqual(["p1", "p2"]));
  await waitFor(() => expect(line(2)).toEqual(["Eggs", "2.00"]));
  expect(line(1)).toEqual(["Wrong", "9.99"]);
});

test("each PDF page adds its lines as soon as it is read, under a spinner with Stop", async () => {
  const second = deferred<ReceiptPage | null>();
  reading((image) => (image === "p1" ? pageOne : second.promise));
  renderDetails();
  await fill("AI fill invoice.pdf");
  await waitFor(() => expect(line(1)).toEqual(["Milk", "3.50"]));
  expect(screen.queryByLabelText("Line 2 name")).toBeNull();
  expect(screen.getByText(/Reading/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();

  second.resolve(pageTwo);
  await waitFor(() => expect(line(2)).toEqual(["Eggs", "2.00"]));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Stop" })).toBeNull());
  expect(screen.queryByText(/Reading/)).toBeNull();
  expect(line(1)).toEqual(["Milk", "3.50"]);
});

test("Stop cancels the read and keeps the lines from pages already read", async () => {
  const second = deferred<ReceiptPage | null>();
  const cancels: number[] = [];
  reading((image) => (image === "p1" ? pageOne : second.promise));
  backend.on("cancel_job", () => (cancels.push(1), second.resolve(null), null));
  renderDetails();
  await fill("AI fill invoice.pdf");
  await waitFor(() => expect(line(1)).toEqual(["Milk", "3.50"]));
  press("Stop");
  await waitFor(() => expect(screen.queryByRole("button", { name: "Stop" })).toBeNull());
  expect(cancels).toHaveLength(1);
  expect(screen.queryByText(/Reading/)).toBeNull();
  expect(line(1)).toEqual(["Milk", "3.50"]);
  expect(screen.queryByLabelText("Line 2 name")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(saves).toEqual([]);
});

test.each([
  ["Ollama fails", "Ollama said: model runner has unexpectedly stopped"],
  ["Ollama stops answering", "Ollama didn't answer within 2 minutes. Restart Ollama and try again."],
  ["the answer is cut off", "Ollama cut the answer off at its context limit."],
])("when %s, reading stops with that message and earlier pages stay", async (_name, message) => {
  reading((image) => (image === "p1" ? pageOne : Promise.reject({ kind: "Ollama", message })));
  renderDetails();
  await fill("AI fill invoice.pdf");
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain(message);
  expect(line(1)).toEqual(["Milk", "3.50"]);
  expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  expect(screen.queryByText(/Reading/)).toBeNull();
  expect(requests).toEqual(["p1", "p2"]);
});

test("a picture that fails to read shows the message and adds no lines", async () => {
  reading(() => Promise.reject({ kind: "Ollama", message: "Ollama isn't running on port 11434. Start it with `ollama serve`." }));
  renderDetails();
  await fill("AI fill receipt.png");
  expect((await screen.findByRole("alert")).textContent).toContain("Ollama isn't running");
  expect(screen.queryByLabelText("Line 1 name")).toBeNull();
});

test("with no receipt model, AI fill is disabled with a hint pointing to Settings → Ollama", async () => {
  backend.set("ollama_settings", { ...settings, receiptModel: null });
  reading(() => full);
  renderDetails();
  const button = await screen.findByRole("button", { name: "AI fill receipt.png" });
  await waitFor(() => expect(button.getAttribute("aria-disabled")).toBe("true"));
  expect(screen.getAllByText(/Settings → Ollama/).length).toBeGreaterThan(0);
  fireEvent.click(button);
  await settle();
  expect(requests).toEqual([]);
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.queryByLabelText("Line 1 name")).toBeNull();
});

test("Stop pressed while the attachment is still loading makes no read and ends the spinner", async () => {
  const release = backend.hold("read_attachment");
  reading(() => full);
  renderDetails();
  await fill("AI fill receipt.png");
  fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
  release();
  await waitFor(() => expect(screen.queryByRole("button", { name: "Stop" })).toBeNull());
  await settle();
  expect(requests).toEqual([]);
  expect(screen.queryByText(/Reading/)).toBeNull();
  expect(screen.queryByLabelText("Line 1 name")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("Stop pressed while a PDF page is still rendering makes no read and ends the spinner", async () => {
  const gate = deferred<void>();
  vi.mocked(renderPdfPageImages).mockImplementationOnce(async function* () {
    await gate.promise;
    yield "p1";
    yield "p2";
  });
  reading(() => pageOne);
  renderDetails();
  await fill("AI fill invoice.pdf");
  fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
  gate.resolve();
  await waitFor(() => expect(screen.queryByRole("button", { name: "Stop" })).toBeNull());
  await settle();
  expect(requests).toEqual([]);
  expect(screen.queryByText(/Reading/)).toBeNull();
  expect(screen.queryByLabelText("Line 1 name")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("after a fill and Cancel, opening Split into lines again starts from one blank line and none of the read lines", async () => {
  reading(() => full);
  const { client, rerender } = renderDetails();
  await fill("AI fill receipt.png");
  await screen.findByLabelText("Line 1 name");
  press("Cancel");
  await screen.findByText("Not split");
  rerender(
    <QueryClientProvider client={client}>
      <TransactionDetails row={row} startSplit />
    </QueryClientProvider>,
  );
  await screen.findByLabelText("Line 1 name");
  await settle();
  expect(line(1)).toEqual(["", ""]);
  expect(screen.queryByLabelText("Line 2 name")).toBeNull();
  expect(screen.queryByDisplayValue("Milk")).toBeNull();
  expect(screen.queryByDisplayValue("Coupon")).toBeNull();
});
