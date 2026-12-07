import { focusManager } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { FAKE_MASTER_PASSWORD } from "@/lib/fake-backend";
import { invalidate } from "@/lib/query-keys";
import { routeTree } from "@/router";
import { backend, never, renderWithClient, settle } from "@/test-setup";
import type { ReleaseNotes } from "@/types/bindings/ReleaseNotes";

vi.mock("@/components/backup-card", () => ({ BackupCard: () => null }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
beforeEach(() => backend.on("app_info", never).set("list_transactions", { rows: [], total: 0 }).set("unreviewed_count", 0));

window.matchMedia = () => ({ addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
window.scrollTo = () => {};

function renderApp(history = createMemoryHistory({ initialEntries: ["/"] })) {
  const router = createRouter({ routeTree, history });
  return renderWithClient(<RouterProvider router={router} />).client;
}

const selectedTab = () => screen.getByRole("tab", { selected: true }).textContent;

test("redirects to Transactions and navigates with the sidebar", async () => {
  renderApp();
  expect(await screen.findByRole("heading", { level: 1, name: "Transactions" })).toBeTruthy();
  const nav = within(screen.getByRole("navigation", { name: "Main" }));
  expect(nav.getByRole("link", { name: "Transactions" }).getAttribute("aria-current")).toBe("page");
  expect(document.activeElement).toBe(document.body);

  fireEvent.click(nav.getByRole("link", { name: "Settings" }));
  const settingsHeading = await screen.findByRole("heading", { level: 1, name: "Settings" });
  expect(document.activeElement).toBe(settingsHeading);
  expect(await screen.findByRole("heading", { level: 2, name: "Text size" })).toBeTruthy();
  expect(nav.getByRole("link", { name: "Settings" }).getAttribute("aria-current")).toBe("page");
  expect(nav.getByRole("link", { name: "Transactions" }).getAttribute("aria-current")).toBeNull();
});

test("a link to a setting keeps focus on its heading when arriving from another page", async () => {
  const history = createMemoryHistory({ initialEntries: ["/"] });
  renderApp(history);
  await screen.findByRole("heading", { level: 1, name: "Transactions" });

  act(() => history.push("/settings?tab=ai&setting=ollama"));
  const heading = await screen.findByRole("heading", { level: 2, name: "Ollama" });
  await settle();
  expect(document.activeElement).toBe(heading);
});

test("the sidebar's Settings link opens Appearance", async () => {
  renderApp(createMemoryHistory({ initialEntries: ["/settings?tab=data"] }));
  const nav = within(await screen.findByRole("navigation", { name: "Main" }));
  await waitFor(() => expect(selectedTab()).toBe("Data"));

  fireEvent.click(nav.getByRole("link", { name: "Settings" }));
  await waitFor(() => expect(selectedTab()).toBe("Appearance"));
});

test("opens Transfers from the sidebar", async () => {
  renderApp();
  const nav = within(await screen.findByRole("navigation", { name: "Main" }));
  fireEvent.click(nav.getByRole("link", { name: "Transfers" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Transfers" })).toBeTruthy();
  expect(nav.getByRole("link", { name: "Transfers" }).getAttribute("aria-current")).toBe("page");
});

test("lists the pages in order and opens Nicknames", async () => {
  renderApp();
  await screen.findByRole("heading", { level: 1, name: "Transactions" });
  await settle();
  const nav = within(screen.getByRole("navigation", { name: "Main" }));
  expect(nav.getAllByRole("link").map((link) => link.textContent)).toEqual([
    "Transactions",
    "Review",
    "Transfers",
    "Nicknames",
    "Categories",
    "Accounts",
    "Settings",
  ]);
  expect(document.querySelector("[data-sidebar=menu-badge]")).toBeNull();

  fireEvent.click(nav.getByRole("link", { name: "Nicknames" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Nicknames" })).toBeTruthy();
  expect(nav.getByRole("link", { name: "Nicknames" }).getAttribute("aria-current")).toBe("page");
});

test("opens Review and Categories from the sidebar", async () => {
  renderApp();
  await screen.findByRole("heading", { level: 1, name: "Transactions" });
  const nav = within(screen.getByRole("navigation", { name: "Main" }));

  fireEvent.click(nav.getByRole("link", { name: "Review" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Review" })).toBeTruthy();
  expect(nav.getByRole("link", { name: "Review" }).getAttribute("aria-current")).toBe("page");

  fireEvent.click(nav.getByRole("link", { name: "Categories" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Categories" })).toBeTruthy();
  expect(nav.getByRole("link", { name: "Categories" }).getAttribute("aria-current")).toBe("page");
});

test("shows the unreviewed count as a badge on Review", async () => {
  backend.set("unreviewed_count", 3);
  renderApp();
  const nav = within(await screen.findByRole("navigation", { name: "Main" }));
  const link = await nav.findByRole("link", { name: "Review, 3 unreviewed" });
  const badge = link.closest("li")?.querySelector("[data-sidebar=menu-badge]");
  expect(badge?.textContent).toBe("3");
  expect(badge?.getAttribute("aria-hidden")).toBe("true");
});

test("shows no Review badge when the count fails", async () => {
  backend.fail("unreviewed_count", { kind: "Locked", message: "Unlock Zeni first." });
  renderApp();
  await screen.findByRole("heading", { level: 1, name: "Transactions" });
  await settle();
  const nav = within(screen.getByRole("navigation", { name: "Main" }));
  expect(nav.getByRole("link", { name: "Review" })).toBeTruthy();
  expect(document.querySelector("[data-sidebar=menu-badge]")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("lists Accounts between Nicknames and Settings and opens the page", async () => {
  renderApp();
  await screen.findByRole("heading", { level: 1, name: "Transactions" });
  const nav = within(screen.getByRole("navigation", { name: "Main" }));

  fireEvent.click(nav.getByRole("link", { name: "Accounts" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Accounts" })).toBeTruthy();
  expect(nav.getByRole("link", { name: "Accounts" }).getAttribute("aria-current")).toBe("page");
});

test("shows the app icon next to the name in the sidebar header", async () => {
  renderApp();
  await screen.findByRole("heading", { level: 1, name: "Transactions" });
  const header = document.querySelector("[data-sidebar=header]") as HTMLElement;
  expect(header).not.toBeNull();

  const icon = header.querySelector("img");
  expect(icon).not.toBeNull();
  expect(icon?.getAttribute("src")).toContain("zeni-icon.svg");
  expect(icon?.getAttribute("alt")).toBe("");
  expect(icon?.getAttribute("aria-hidden")).toBe("true");
  expect(within(header).queryByRole("img")).toBeNull();
  expect(within(header).getByText("Zeni")).toBeTruthy();
  expect(within(header).queryByText("Z")).toBeNull();
});

test("collapsing the sidebar takes its links out of the tab order", async () => {
  renderApp();
  const toggle = await screen.findByRole("button", { name: "Toggle Sidebar" });
  const link = screen.getByRole("link", { name: "Settings" });
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(link.closest("[inert]")).toBeNull();

  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(link.closest("[inert]")).not.toBeNull();
  const icon = document.querySelector("[data-sidebar=header] img");
  expect(icon).not.toBeNull();
  expect(icon?.closest("[inert]")).not.toBeNull();
});

test("blocks the app with a full-page screen when the database fails to open", async () => {
  backend.fail("app_info", { kind: "Database", message: "unable to open database file" });
  renderApp();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Zeni couldn't open its database")).toBeTruthy();
  expect(within(alert).getByText("unable to open database file")).toBeTruthy();
  expect(within(alert).getByText("Check that the folder exists and is writable, then restart Zeni.")).toBeTruthy();
  expect(screen.queryByRole("navigation")).toBeNull();
});

test("keeps the shell usable when app info fails for another reason", async () => {
  backend.fail("app_info", { kind: "Invoke", message: "not running in Tauri" });
  renderApp();
  expect(await screen.findByRole("heading", { level: 1, name: "Transactions" })).toBeTruthy();
  await settle();
  expect(screen.getByRole("navigation", { name: "Main" })).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();

  const nav = within(screen.getByRole("navigation", { name: "Main" }));
  fireEvent.click(nav.getByRole("link", { name: "Settings" }));
  const system = await screen.findByRole("tab", { name: "System" });
  fireEvent.mouseDown(system, { button: 0 });
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't load app info")).toBeTruthy();
  expect(within(alert).getByText("Invoke")).toBeTruthy();
  expect(screen.getByRole("navigation", { name: "Main" })).toBeTruthy();
  expect(screen.queryByText("Zeni couldn't open its database")).toBeNull();
});

test("on a narrow window, picking a page closes the sidebar sheet and focuses the new page", async () => {
  vi.spyOn(window, "innerWidth", "get").mockReturnValue(500);
  renderApp();
  await screen.findByRole("heading", { level: 1, name: "Transactions" });

  fireEvent.click(screen.getByRole("button", { name: "Toggle Sidebar" }));
  const sheet = await screen.findByRole("dialog");
  fireEvent.click(within(sheet).getByRole("link", { name: "Settings" }));

  const settingsHeading = await screen.findByRole("heading", { level: 1, name: "Settings" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(settingsHeading));
});

test("shows a loading screen while the security status loads", async () => {
  backend.on("security_status", never);
  renderApp();
  expect((await screen.findByRole("status")).textContent).toBe("Loading…");
  expect(screen.queryByRole("navigation")).toBeNull();
});

test("shows first-run setup without the sidebar when setup is needed", async () => {
  backend.set("security_status", { state: "needsSetup", defaultOwner: "sam" });
  renderApp();
  expect(await screen.findByRole("heading", { level: 1, name: "Set up Zeni" })).toBeTruthy();
  expect((screen.getByLabelText("Owner") as HTMLInputElement).value).toBe("sam");
  expect(screen.queryByRole("navigation")).toBeNull();
});

test("shows the unlock screen when locked, then the app with focus on its heading once unlocked", async () => {
  backend.set("security_status", { state: "locked", reason: "keyringUnavailable", canUndoRestore: false });
  renderApp();
  expect(await screen.findByRole("heading", { level: 1, name: "Unlock Zeni" })).toBeTruthy();
  expect(screen.getByText(/couldn't reach your system keyring/)).toBeTruthy();
  expect(screen.queryByRole("navigation")).toBeNull();

  fireEvent.change(screen.getByLabelText("Master password"), { target: { value: FAKE_MASTER_PASSWORD } });
  fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
  const heading = await screen.findByRole("heading", { level: 1, name: "Transactions" });
  expect(screen.getByRole("navigation", { name: "Main" })).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(heading));
});

test("shows a status error with a retry", async () => {
  backend.failOnce("security_status", { kind: "Invoke", message: "not running in Tauri" });
  renderApp();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't check Zeni's security status")).toBeTruthy();
  expect(screen.queryByRole("navigation")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Transactions" })).toBeTruthy();
});

test("keeps the recovery codes on screen when the window regains focus", async () => {
  backend.set("security_status", { state: "needsSetup", defaultOwner: "sam" });
  backend.set("complete_setup", { recoveryCodes: Array(8).fill("AAAAA-BBBBB-CCCCC-DDDDD"), keyringSaved: true });
  renderApp();
  await screen.findByRole("heading", { level: 1, name: "Set up Zeni" });
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  type("Master password", "correct horse battery");
  type("Confirm master password", "correct horse battery");
  type("Bank name", "Example Bank");
  type("Account number", "000123456789");
  type("Routing number", "011000015");
  fireEvent.click(screen.getByRole("button", { name: "Set up Zeni" }));
  await screen.findByRole("heading", { level: 1, name: "Save your recovery codes" });

  backend.set("security_status", { state: "unlocked", keyringSaved: true, recoveryCodesLeft: 8 });
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await settle();
  expect(screen.getByRole("heading", { level: 1, name: "Save your recovery codes" })).toBeTruthy();
});

test("keeps the app when a background status refetch fails", async () => {
  const client = renderApp();
  await screen.findByRole("heading", { level: 1, name: "Transactions" });
  backend.fail("security_status", { kind: "Invoke", message: "not running in Tauri" });
  await act(() => invalidate(client, "security"));
  await settle();
  expect(screen.getByRole("navigation", { name: "Main" })).toBeTruthy();
  expect(screen.queryByText("Couldn't check Zeni's security status")).toBeNull();
});

const newerStatus = {
  checksEnabled: true,
  checking: false,
  last: null,
  banner: { version: "7.1.0", url: "https://github.com/Sherlock64/zeni/releases/tag/v7.1.0" },
};

test("shows a failed pre-update backup instead of unlock, then the app once Retry succeeds", async () => {
  backend.set("startup_status", { state: "backupFailed", reason: "The backup folder doesn't exist." });
  backend.fail("app_info", { kind: "Database", message: "Startup is waiting on the pre-update backup." });
  backend.set("security_status", { state: "locked", reason: "keyringUnavailable", canUndoRestore: false });
  renderApp();
  expect(await screen.findByRole("heading", { level: 1, name: "Backup before update failed" })).toBeTruthy();
  expect(screen.getByText("The backup folder doesn't exist.")).toBeTruthy();
  expect(screen.queryByText("Zeni couldn't open its database")).toBeNull();
  expect(screen.queryByRole("heading", { name: "Unlock Zeni" })).toBeNull();

  backend.on("app_info", never);
  backend.set("security_status", { state: "unlocked", keyringSaved: true, recoveryCodesLeft: 8 });
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  const heading = await screen.findByRole("heading", { level: 1, name: "Transactions" });
  expect(screen.getByRole("navigation", { name: "Main" })).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(heading));
});

test("shows newer data instead of the database error, and nothing else", async () => {
  backend.set("startup_status", { state: "newerData", version: "7.1.0" });
  backend.fail("app_info", { kind: "Database", message: "Data from a newer Zeni." });
  renderApp();
  expect(await screen.findByRole("heading", { level: 1, name: "Data from a newer Zeni" })).toBeTruthy();
  expect(screen.queryByText("Zeni couldn't open its database")).toBeNull();
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
});

test("shows a startup status error with a retry", async () => {
  backend.failOnce("startup_status", { kind: "Invoke", message: "not running in Tauri" });
  renderApp();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't check how Zeni started")).toBeTruthy();
  expect(screen.queryByRole("navigation")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Transactions" })).toBeTruthy();
});

test("shows the update banner in the app only, never on setup or unlock", async () => {
  backend.set("update_status", newerStatus);
  backend.set("security_status", { state: "needsSetup", defaultOwner: "sam" });
  const client = renderApp();
  await screen.findByRole("heading", { level: 1, name: "Set up Zeni" });
  expect(screen.queryByText("Zeni 7.1.0 is available")).toBeNull();

  backend.set("security_status", { state: "locked", reason: "keyringUnavailable", canUndoRestore: false });
  await act(() => invalidate(client, "security"));
  await screen.findByRole("heading", { level: 1, name: "Unlock Zeni" });
  expect(screen.queryByText("Zeni 7.1.0 is available")).toBeNull();

  backend.set("security_status", { state: "unlocked", keyringSaved: true, recoveryCodesLeft: 8 });
  await act(() => invalidate(client, "security"));
  expect(await screen.findByText("Zeni 7.1.0 is available", { selector: "p:not([role])" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Download Zeni 7.1.0 (opens in your browser)" })).toBeTruthy();
});

test("opens What's new after unlock when notes are pending, and acknowledges on close", async () => {
  backend.set("release_notes", { pending: [{ version: "7.0.0", lines: ["- Update notice."] }], all: [] });
  renderApp();
  const dialog = await screen.findByRole("dialog", { name: "What's new in Zeni" });
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect((backend.get("release_notes") as ReleaseNotes).pending).toEqual([]));
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Transactions" })));
});
