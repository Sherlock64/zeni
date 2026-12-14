import { fireEvent, screen, waitFor } from "@testing-library/react";
import { AttachmentViewerDialog } from "@/components/attachment-viewer-dialog";
import { renderPdf } from "@/lib/pdf";
import { backend, never, renderWithClient, settle } from "@/test-setup";
import type { Attachment } from "@/types/bindings/Attachment";

vi.mock("@/lib/pdf", () => ({ renderPdf: vi.fn() }));

const picture: Attachment = { id: 7, transactionId: 1, name: "receipt.png", kind: "image", sizeBytes: 2048 };
const invoice: Attachment = { id: 8, transactionId: 1, name: "invoice.pdf", kind: "pdf", sizeBytes: 150000 };
const bytes = new Uint8Array([1, 2, 3]).buffer;

let created: Blob[];
let revoked: string[];
beforeEach(() => {
  created = [];
  revoked = [];
  URL.createObjectURL = vi.fn((blob: Blob) => (created.push(blob), `blob:zeni-${created.length}`));
  URL.revokeObjectURL = vi.fn((url: string) => void revoked.push(url));
  vi.mocked(renderPdf).mockReset();
  backend.set("list_attachments", { "1": [picture, invoice] });
  backend.set("read_attachment", bytes);
});

const renderViewer = (attachment: Attachment | null) => {
  const onClose = vi.fn();
  const view = renderWithClient(<AttachmentViewerDialog attachment={attachment} onClose={onClose} />);
  return { onClose, ...view };
};

test("nothing shows while no attachment is picked", async () => {
  renderViewer(null);
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a picture opens in a dialog titled with its file name", async () => {
  renderViewer(picture);
  expect(await screen.findByRole("dialog", { name: "receipt.png" })).toBeTruthy();
  const image = await screen.findByRole("img", { name: "receipt.png" });
  expect(image.getAttribute("src")).toBe("blob:zeni-1");
  expect(created).toHaveLength(1);
});

test("a picture shows a skeleton while it loads", async () => {
  const release = backend.hold("read_attachment");
  renderViewer(picture);
  await settle();
  expect(document.querySelector('[data-slot="skeleton"]')).not.toBeNull();
  expect(screen.queryByRole("img", { name: "receipt.png" })).toBeNull();
  release();
  expect(await screen.findByRole("img", { name: "receipt.png" })).toBeTruthy();
});

test("the picture's temporary address is released when the viewer closes", async () => {
  const view = renderViewer(picture);
  await screen.findByRole("img", { name: "receipt.png" });
  expect(revoked).toEqual([]);
  view.rerender(<AttachmentViewerDialog attachment={null} onClose={view.onClose} />);
  await waitFor(() => expect(revoked).toEqual(["blob:zeni-1"]));
});

test("a PDF shows one image per page from the pdf module", async () => {
  vi.mocked(renderPdf).mockResolvedValue(["data:image/png;base64,AA", "data:image/png;base64,BB"]);
  renderViewer(invoice);
  expect(await screen.findByRole("dialog", { name: "invoice.pdf" })).toBeTruthy();
  const first = await screen.findByRole("img", { name: "Page 1 of 2" });
  const second = screen.getByRole("img", { name: "Page 2 of 2" });
  expect(first.getAttribute("src")).toBe("data:image/png;base64,AA");
  expect(second.getAttribute("src")).toBe("data:image/png;base64,BB");
  expect(vi.mocked(renderPdf).mock.calls[0][0]).toEqual(bytes);
});

test("a PDF that can't be drawn shows an error and still offers the system viewer", async () => {
  vi.mocked(renderPdf).mockRejectedValue(new Error("bad pdf"));
  renderViewer(invoice);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.getByRole("button", { name: "Open in system viewer" })).toBeTruthy();
});

test("a read error shows the message and still offers the system viewer", async () => {
  backend.fail("read_attachment", { kind: "Database", message: "disk on fire" });
  renderViewer(picture);
  expect((await screen.findByRole("alert")).textContent).toContain("disk on fire");
  expect(screen.queryByRole("img", { name: "receipt.png" })).toBeNull();
  expect(screen.getByRole("button", { name: "Open in system viewer" })).toBeTruthy();
});

test("a PDF that is still loading draws nothing yet", async () => {
  backend.on("read_attachment", never);
  renderViewer(invoice);
  await settle();
  expect(renderPdf).not.toHaveBeenCalled();
  expect(screen.queryByRole("img")).toBeNull();
});

test("Open in system viewer asks the backend to open that file", async () => {
  const opened: unknown[] = [];
  backend.on("open_attachment", (request: unknown) => (opened.push(request), null));
  renderViewer(picture);
  await screen.findByRole("img", { name: "receipt.png" });
  fireEvent.click(screen.getByRole("button", { name: "Open in system viewer" }));
  await waitFor(() => expect(opened).toEqual([{ attachmentId: 7 }]));
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a failed Open in system viewer shows the error", async () => {
  backend.fail("open_attachment", { kind: "Database", message: "no viewer installed" });
  renderViewer(picture);
  await screen.findByRole("img", { name: "receipt.png" });
  fireEvent.click(screen.getByRole("button", { name: "Open in system viewer" }));
  expect((await screen.findByRole("alert")).textContent).toContain("no viewer installed");
});

test("Close and Escape both ask to close", async () => {
  const { onClose } = renderViewer(picture);
  await screen.findByRole("img", { name: "receipt.png" });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
});
