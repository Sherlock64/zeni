import { fireEvent, screen, waitFor } from "@testing-library/react";
import { AttachmentViewerDialog } from "@/components/attachment-viewer-dialog";
import { formatSize } from "@/lib/backup-format";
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

const off = (name: string) => {
  const button = screen.getByRole("button", { name });
  return button.getAttribute("aria-disabled") === "true" || (button as HTMLButtonElement).disabled;
};
const pages = ["data:image/png;base64,AA", "data:image/png;base64,BB", "data:image/png;base64,CC"];

test("a PDF shows one page at a time and the arrows step through the pages", async () => {
  vi.mocked(renderPdf).mockResolvedValue(pages);
  renderViewer(invoice);
  expect(await screen.findByRole("dialog", { name: "invoice.pdf" })).toBeTruthy();
  expect(await screen.findByText("Page 1 of 3")).toBeTruthy();
  expect(vi.mocked(renderPdf).mock.calls[0][0]).toEqual(bytes);
  expect(screen.getAllByRole("img")).toHaveLength(1);
  expect(screen.getByRole("img").getAttribute("src")).toBe(pages[0]);
  expect(off("Previous page")).toBe(true);
  expect(off("Next page")).toBe(false);

  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(await screen.findByText("Page 2 of 3")).toBeTruthy();
  expect(screen.getByRole("img").getAttribute("src")).toBe(pages[1]);
  expect(off("Previous page")).toBe(false);
  expect(off("Next page")).toBe(false);

  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(await screen.findByText("Page 3 of 3")).toBeTruthy();
  expect(screen.getByRole("img").getAttribute("src")).toBe(pages[2]);
  expect(off("Next page")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(screen.getByText("Page 3 of 3")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
  expect(await screen.findByText("Page 2 of 3")).toBeTruthy();
  expect(screen.getByRole("img").getAttribute("src")).toBe(pages[1]);
});

test("a one-page PDF has both arrows off", async () => {
  vi.mocked(renderPdf).mockResolvedValue([pages[0]]);
  renderViewer(invoice);
  expect(await screen.findByText("Page 1 of 1")).toBeTruthy();
  expect(off("Previous page")).toBe(true);
  expect(off("Next page")).toBe(true);
});

test("the dialog shows the file's size under its name", async () => {
  renderViewer(picture);
  await screen.findByRole("img", { name: "receipt.png" });
  expect(screen.getByText(formatSize(picture.sizeBytes))).toBeTruthy();
});

test("Zoom in makes the picture bigger and Zoom out makes it smaller again", async () => {
  renderViewer(picture);
  const image = await screen.findByRole("img", { name: "receipt.png" });
  const size = () => `${image.getAttribute("style")}|${image.className}`;
  const start = size();
  fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
  const bigger = size();
  expect(bigger).not.toBe(start);
  fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
  expect(size()).not.toBe(bigger);
  fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
  fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
  expect(size()).toBe(start);
  fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
  expect(size()).not.toBe(start);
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
