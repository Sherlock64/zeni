import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { PendingReleaseNotes, ReleaseNotesButton } from "@/components/release-notes-dialog";
import type { ReleaseNotes } from "@/types/bindings/ReleaseNotes";
import { backend, deferred, never, renderWithClient, settle } from "@/test-setup";

const notes: ReleaseNotes = {
  pending: [{ version: "7.1.0", lines: ["Monthly spending.", "- Totals per month.", "- Export a month.", "Thanks for testing."] }],
  all: [
    { version: "7.1.0", lines: ["- Totals per month."] },
    { version: "7.0.0", lines: ["- Update notice."] },
  ],
};
beforeEach(() => backend.set("release_notes", notes));
const pending = () => (backend.get("release_notes") as ReleaseNotes).pending;

function renderWith(element: React.ReactNode) {
  renderWithClient(
    <main>
      <h1 tabIndex={-1}>Transactions</h1>
      {element}
    </main>,
  );
}

test("shows pending sections, with list items and paragraphs", async () => {
  renderWith(<PendingReleaseNotes />);
  const dialog = await screen.findByRole("dialog", { name: "What's new in Zeni" });
  const section = within(dialog).getByRole("heading", { level: 3, name: "7.1.0" }).closest("section")!;
  expect([...section.children].map((child) => [child.tagName, child.textContent])).toEqual([
    ["H3", "7.1.0"],
    ["P", "Monthly spending."],
    ["UL", "Totals per month.Export a month."],
    ["P", "Thanks for testing."],
  ]);
  expect(within(dialog).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Totals per month.", "Export a month."]);
});

test("acknowledges on close and focuses the page heading", async () => {
  renderWith(<PendingReleaseNotes />);
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(pending()).toEqual([]));
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Transactions" }));
});

test("stays closed after a failed acknowledge", async () => {
  backend.fail("acknowledge_release_notes", { kind: "Database", message: "database is locked" });
  renderWith(<PendingReleaseNotes />);
  fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("opens nothing when no notes are pending", async () => {
  backend.set("release_notes", { ...notes, pending: [] });
  renderWith(<PendingReleaseNotes />);
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the Release notes button shows every section and never acknowledges", async () => {
  renderWith(<ReleaseNotesButton />);
  fireEvent.click(screen.getByRole("button", { name: "Release notes" }));
  const dialog = await screen.findByRole("dialog", { name: "What's new in Zeni" });
  expect((await within(dialog).findAllByRole("heading", { level: 3 })).map((h) => h.textContent)).toEqual(["7.1.0", "7.0.0"]);
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await settle();
  expect(pending()).toEqual(notes.pending);
});

test("the Release notes button shows loading, empty and error states", async () => {
  backend.on("release_notes", never);
  renderWith(<ReleaseNotesButton />);
  fireEvent.click(screen.getByRole("button", { name: "Release notes" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog.querySelector("[data-slot=skeleton]")).not.toBeNull();
  cleanup();

  backend.set("release_notes", { pending: [], all: [] });
  renderWith(<ReleaseNotesButton />);
  fireEvent.click(screen.getByRole("button", { name: "Release notes" }));
  expect(await screen.findByText("No release notes yet.")).toBeTruthy();
  cleanup();

  backend.fail("release_notes", { kind: "Invoke", message: "not running in Tauri" });
  renderWith(<ReleaseNotesButton />);
  fireEvent.click(screen.getByRole("button", { name: "Release notes" }));
  expect(within(await screen.findByRole("alert")).getByText("Couldn't load the release notes")).toBeTruthy();
});

test("the Release notes button says it is loading until the notes show", async () => {
  let resolve!: (value: ReleaseNotes) => void;
  backend.on("release_notes", () => new Promise((r) => (resolve = r)));
  renderWith(<ReleaseNotesButton />);
  fireEvent.click(screen.getByRole("button", { name: "Release notes" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByRole("status").textContent).toBe("Loading release notes…");
  resolve(notes);
  expect(await within(dialog).findAllByRole("heading", { level: 3 })).toHaveLength(2);
  expect(within(dialog).getByRole("status").textContent).toBe("");
  expect(within(dialog).queryByText("Loading release notes…")).toBeNull();
});

test("Try again after a failed load shows the notes, ignoring presses while it fetches", async () => {
  const retried = deferred<ReleaseNotes>();
  backend.on("release_notes", () => retried.promise).failOnce("release_notes", { kind: "Database", message: "database is locked" });
  renderWith(<ReleaseNotesButton />);
  fireEvent.click(screen.getByRole("button", { name: "Release notes" }));
  const dialog = await screen.findByRole("dialog");
  const retry = await within(dialog).findByRole("button", { name: "Try again" });
  retry.focus();
  fireEvent.click(retry);
  await waitFor(() => expect(retry.getAttribute("aria-disabled")).toBe("true"));
  expect(retry.textContent).toBe("Trying again…");
  fireEvent.click(retry);
  expect(retry.textContent).toBe("Trying again…");
  retried.resolve(notes);
  expect(await within(dialog).findAllByRole("heading", { level: 3 })).toHaveLength(2);
  expect(within(dialog).queryByRole("alert")).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(dialog));
});

test("a Try again that fails again shows the new error and keeps the button focused", async () => {
  backend.fail("release_notes", { kind: "Invoke", message: "not running in Tauri" }).failOnce("release_notes", { kind: "Database", message: "database is locked" });
  renderWith(<ReleaseNotesButton />);
  fireEvent.click(screen.getByRole("button", { name: "Release notes" }));
  const dialog = await screen.findByRole("dialog");
  const retry = await within(dialog).findByRole("button", { name: "Try again" });
  retry.focus();
  fireEvent.click(retry);
  expect(await within(dialog).findByText("not running in Tauri")).toBeTruthy();
  expect(within(dialog).queryByText("database is locked")).toBeNull();
  expect(within(dialog).getByText("Try again. If it keeps failing, restart Zeni.")).toBeTruthy();
  await waitFor(() => expect(retry.getAttribute("aria-disabled")).toBe("false"));
  expect(document.activeElement).toBe(retry);
});
