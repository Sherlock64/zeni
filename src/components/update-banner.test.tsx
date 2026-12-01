import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { UpdateBanner } from "@/components/update-banner";
import { backend, renderWithClient } from "@/test-setup";
import type { UpdateStatus } from "@/types/bindings/UpdateStatus";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

const url = "https://github.com/Sherlock64/zeni/releases/tag/v7.1.0";
const none: UpdateStatus = { checksEnabled: true, checking: false, last: { date: "2026-11-18", result: { state: "newer", version: "7.1.0", url } }, banner: null };
const newer: UpdateStatus = { ...none, banner: { version: "7.1.0", url } };
beforeEach(() => backend.set("update_status", newer));

function renderBanner() {
  return renderWithClient(
    <main>
      <h1 tabIndex={-1}>Transactions</h1>
      <UpdateBanner />
    </main>,
  ).client;
}

test("announces the banner in a status region mounted before the status resolves", async () => {
  let resolve!: (value: UpdateStatus) => void;
  backend.on("update_status", () => new Promise((r) => (resolve = r)));
  renderBanner();
  const region = screen.getByRole("status");
  expect(region.textContent).toBe("");
  expect(screen.queryByRole("button", { name: /^Download/ })).toBeNull();

  resolve(newer);
  await waitFor(() => expect(region.textContent).toBe("Zeni 7.1.0 is available"));
  expect(screen.getByRole("button", { name: "Download Zeni 7.1.0 (opens in your browser)" })).toBeTruthy();
});

test("shows nothing without a banner", async () => {
  backend.set("update_status", none);
  const client = renderBanner();
  await waitFor(() => expect(client.getQueryState(["update_status"])?.status).toBe("success"));
  expect(screen.queryByText(/is available/)).toBeNull();
  expect(screen.getByRole("status").textContent).toBe("");
});

test("shows nothing when the status fails", async () => {
  backend.fail("update_status", { kind: "Invoke", message: "not running in Tauri" });
  const client = renderBanner();
  await waitFor(() => expect(client.getQueryState(["update_status"])?.status).toBe("error"));
  expect(screen.queryByText(/is available/)).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("Download opens the release page", async () => {
  renderBanner();
  expect(await screen.findByText("Zeni 7.1.0 is available", { selector: "p:not([role])" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Download Zeni 7.1.0 (opens in your browser)" }));
  expect(openUrl).toHaveBeenCalledWith(url);
});

test("Dismiss hides the banner once, ignoring repeat presses, and focuses the page heading", async () => {
  let resolve!: () => void;
  backend.on("dismiss_update", async () => {
    await new Promise<void>((r) => (resolve = r));
    backend.set("update_status", none);
    return none;
  });
  renderBanner();
  const dismiss = await screen.findByRole("button", { name: "Dismiss" });
  fireEvent.click(dismiss);
  await waitFor(() => expect(dismiss.getAttribute("aria-disabled")).toBe("true"));
  fireEvent.click(dismiss);
  expect(screen.getByText("Zeni 7.1.0 is available", { selector: "p:not([role])" })).toBeTruthy();

  resolve();
  await waitFor(() => expect(screen.queryByText("Zeni 7.1.0 is available")).toBeNull());
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Transactions" }));
});

test("shows a failed dismiss and keeps the banner", async () => {
  backend.fail("dismiss_update", { kind: "Database", message: "database is locked" });
  renderBanner();
  fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't dismiss the update")).toBeTruthy();
  expect(screen.getByText("Zeni 7.1.0 is available", { selector: "p:not([role])" })).toBeTruthy();
});
