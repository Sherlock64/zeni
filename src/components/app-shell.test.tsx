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
beforeEach(() => {
  localStorage.clear();
  backend.on("app_info", never).set("list_transactions", { rows: [], total: 0 }).set("unreviewed_count", 0);
});

window.matchMedia = () => ({ addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
window.scrollTo = () => {};

function renderApp(history = createMemoryHistory({ initialEntries: ["/"] })) {
  const router = createRouter({ routeTree, history });
  return renderWithClient(<RouterProvider router={router} />).client;
}

const selectedTab = () => screen.getByRole("tab", { selected: true }).textContent;

const PAGES = ["Transactions", "Budget", "Review", "Transfers", "Nicknames", "Categories", "Accounts", "Settings"];

function rail() {
  const element = document.querySelector<HTMLElement>('[data-slot="nav-rail"]');
  expect(element).not.toBeNull();
  return element!;
}
const railNav = () => within(within(rail()).getByRole("navigation", { name: "Main" }));
const insetPage = () => document.querySelector('[data-inset]:not([data-inset="false"]) main');
const expandButton = () => screen.getByRole("button", { name: "Expand navigation" });
const paneGone = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const insetSwitch = () => screen.findByRole("switch", { name: "Inset page" });
const positionChoice = async (name: "Left" | "Right" | "Top" | "Bottom") =>
  within(await screen.findByRole("radiogroup", { name: "Position" })).getByRole("radio", { name });
const railFollowsPage = () => Boolean(document.querySelector("main")!.compareDocumentPosition(rail()) & Node.DOCUMENT_POSITION_FOLLOWING);

async function renderHome() {
  renderApp();
  await screen.findByRole("heading", { level: 1, name: "Transactions" });
  await settle();
}

async function openPane() {
  fireEvent.click(expandButton());
  return screen.findByRole("dialog");
}

test("redirects to Transactions and navigates with the rail", async () => {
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

test("the rail's Settings link opens Appearance", async () => {
  renderApp(createMemoryHistory({ initialEntries: ["/settings?tab=data"] }));
  const nav = within(await screen.findByRole("navigation", { name: "Main" }));
  await waitFor(() => expect(selectedTab()).toBe("Data"));

  fireEvent.click(nav.getByRole("link", { name: "Settings" }));
  await waitFor(() => expect(selectedTab()).toBe("Appearance"));
});

test("opens Transfers from the rail", async () => {
  renderApp();
  const nav = within(await screen.findByRole("navigation", { name: "Main" }));
  fireEvent.click(nav.getByRole("link", { name: "Transfers" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Transfers" })).toBeTruthy();
  expect(nav.getByRole("link", { name: "Transfers" }).getAttribute("aria-current")).toBe("page");
});

test("lists every page on the rail, in order, named and reachable by keyboard", async () => {
  await renderHome();
  const links = railNav().getAllByRole("link");
  expect(links.map((link) => link.getAttribute("aria-label"))).toEqual(PAGES);
  for (const link of links) {
    expect(link.getAttribute("tabindex")).not.toBe("-1");
    expect(link.closest("[inert]")).toBeNull();
  }

  fireEvent.click(railNav().getByRole("link", { name: "Nicknames" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Nicknames" })).toBeTruthy();
  expect(railNav().getByRole("link", { name: "Nicknames" }).getAttribute("aria-current")).toBe("page");
});

test("opens Review and Categories from the rail", async () => {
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

test("shows the unreviewed count on the Review rail icon", async () => {
  backend.set("unreviewed_count", 3);
  await renderHome();
  expect(railNav().getByRole("link", { name: "Review, 3 unreviewed" })).toBeTruthy();
  expect(within(rail()).getByText("3").closest('[aria-hidden="true"]')).not.toBeNull();
});

test.each([
  ["there is nothing to review", () => backend.set("unreviewed_count", 0)],
  ["the count fails", () => backend.fail("unreviewed_count", { kind: "Locked", message: "Unlock Zeni first." })],
])("shows no number on the Review rail icon when %s", async (_, arrange) => {
  arrange();
  await renderHome();
  expect(railNav().getByRole("link", { name: "Review" })).toBeTruthy();
  expect(rail().textContent).not.toMatch(/\d/);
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

test("starts with the rail and the inset page, whatever the old sidebar cookie says", async () => {
  document.cookie = "sidebar_state=false; path=/";
  onTestFinished(() => void (document.cookie = "sidebar_state=; path=/; max-age=0"));
  await renderHome();
  expect(rail().closest("[inert]")).toBeNull();
  expect(document.querySelector('[data-slot="nav-rail"] ~ main')).not.toBeNull();
  expect(insetPage()).not.toBeNull();
});

test("focusing a rail icon shows its page name in a tooltip", async () => {
  await renderHome();
  for (const name of PAGES) {
    const link = railNav().getByRole("link", { name });
    act(() => link.focus());
    expect((await screen.findByRole("tooltip")).textContent).toBe(name);
    act(() => link.blur());
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
  }
});

test("the Zeni logo is drawn in the primary colour and opens Transactions", async () => {
  renderApp(createMemoryHistory({ initialEntries: ["/settings"] }));
  await screen.findByRole("heading", { level: 1, name: "Settings" });
  const logo = within(rail()).getByRole("link", { name: "Zeni, go to Transactions" });
  const icon = logo.querySelector("svg");
  expect(icon?.querySelector("path.stroke-primary.fill-background")).toBeTruthy();
  expect(icon?.querySelector("path.fill-primary")).toBeTruthy();
  expect(icon?.getAttribute("aria-hidden")).toBe("true");

  fireEvent.click(logo);
  expect(await screen.findByRole("heading", { level: 1, name: "Transactions" })).toBeTruthy();
});

test("the logo opens the page chosen in System", async () => {
  renderApp(createMemoryHistory({ initialEntries: ["/settings?tab=system"] }));
  fireEvent.keyDown(await screen.findByRole("combobox", { name: "Logo opens" }), { key: "ArrowDown" });
  fireEvent.keyDown(await screen.findByRole("option", { name: "Review" }), { key: "Enter" });

  fireEvent.click(await within(rail()).findByRole("link", { name: "Zeni, go to Review" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Review" })).toBeTruthy();
});

test.each(PAGES.flatMap((page) => ["left", "right"].map((side) => [page, side])))(
  "the logo opens %s after a restart, with the sidebar on the %s",
  async (page, side) => {
    localStorage.setItem("zeni.logoTarget", `/${page.toLowerCase()}`);
    localStorage.setItem("zeni.sidebarPosition", side);
    renderApp(createMemoryHistory({ initialEntries: [page === "Accounts" ? "/review" : "/accounts"] }));
    fireEvent.click(await screen.findByRole("link", { name: `Zeni, go to ${page}` }));
    expect(await screen.findByRole("heading", { level: 1, name: page })).toBeTruthy();
  },
);

test("the logo in the navigation pane opens the chosen page and closes the pane", async () => {
  localStorage.setItem("zeni.logoTarget", "/accounts");
  await renderHome();
  const pane = within(await openPane());
  await waitFor(() => expect(document.activeElement).toBe(pane.getByRole("button", { name: "Collapse navigation" })));

  fireEvent.click(pane.getByRole("link", { name: "Zeni, go to Accounts" }));
  const heading = await screen.findByRole("heading", { level: 1, name: "Accounts" });
  await paneGone();
  await waitFor(() => expect(document.activeElement).toBe(heading));
});

test("the logo opens Transactions when the saved page is unknown", async () => {
  localStorage.setItem("zeni.logoTarget", "/gone");
  await renderHome();
  expect(within(rail()).getByRole("link", { name: "Zeni, go to Transactions" })).toBeTruthy();
});

test("the expand button opens the named pane, and picking a page closes it and focuses the heading", async () => {
  await renderHome();
  expect(screen.queryByRole("dialog")).toBeNull();
  const pane = within(await openPane());
  for (const name of PAGES) {
    const link = pane.getByRole("link", { name });
    expect(link.textContent).toBe(name);
    expect(link.querySelector("svg")).not.toBeNull();
  }

  fireEvent.click(pane.getByRole("link", { name: "Settings" }));
  const heading = await screen.findByRole("heading", { level: 1, name: "Settings" });
  await paneGone();
  await waitFor(() => expect(document.activeElement).toBe(heading));
});

test.each([
  ["the collapse button", (pane: HTMLElement) => fireEvent.click(within(pane).getByRole("button", { name: "Collapse navigation" }))],
  ["Escape", (pane: HTMLElement) => fireEvent.keyDown(pane, { key: "Escape" })],
])("%s closes the pane and returns focus to the expand button", async (_, close) => {
  await renderHome();
  close(await openPane());
  await paneGone();
  await waitFor(() => expect(document.activeElement).toBe(expandButton()));
});

test("picking the current page closes the pane and keeps focus on the expand button", async () => {
  await renderHome();
  const pane = within(await openPane());
  fireEvent.click(pane.getByRole("link", { name: "Transactions" }));
  await paneGone();
  await settle();
  expect(document.activeElement).toBe(expandButton());
});

test.each([
  ["Ctrl+B", { ctrlKey: true }],
  ["Meta+B", { metaKey: true }],
])("%s opens and closes the pane", async (_, modifier) => {
  await renderHome();
  const press = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "b", ...modifier });
  press();
  expect(await screen.findByRole("dialog")).toBeTruthy();
  press();
  await paneGone();
});

test("the Inset page switch is on by default, and turning it off removes the inset", async () => {
  renderApp(createMemoryHistory({ initialEntries: ["/settings"] }));
  const control = await insetSwitch();
  expect(control.getAttribute("aria-checked")).toBe("true");
  expect(insetPage()).not.toBeNull();

  fireEvent.click(control);
  expect(control.getAttribute("aria-checked")).toBe("false");
  expect(insetPage()).toBeNull();
  expect(localStorage.getItem("zeni.insetPage")).toBe("false");

  fireEvent.click(control);
  expect(control.getAttribute("aria-checked")).toBe("true");
  expect(insetPage()).not.toBeNull();
});

test("keeps the inset page off after a restart", async () => {
  localStorage.setItem("zeni.insetPage", "false");
  renderApp(createMemoryHistory({ initialEntries: ["/settings"] }));
  expect((await insetSwitch()).getAttribute("aria-checked")).toBe("false");
  expect(rail()).toBeTruthy();
  expect(insetPage()).toBeNull();
});

test("saves the sidebar position and restores it on restart", async () => {
  const settings = () => createMemoryHistory({ initialEntries: ["/settings"] });
  const first = renderWithClient(<RouterProvider router={createRouter({ routeTree, history: settings() })} />);
  expect((await positionChoice("Left")).getAttribute("aria-checked")).toBe("true");
  expect(railFollowsPage()).toBe(false);

  fireEvent.click(await positionChoice("Right"));
  expect((await positionChoice("Right")).getAttribute("aria-checked")).toBe("true");
  expect(railFollowsPage()).toBe(true);
  expect(localStorage.getItem("zeni.sidebarPosition")).toBe("right");

  first.unmount();
  renderApp(settings());
  expect((await positionChoice("Right")).getAttribute("aria-checked")).toBe("true");
  expect(railFollowsPage()).toBe(true);
});

test("puts the sidebar after the page when the position is right", async () => {
  localStorage.setItem("zeni.sidebarPosition", "right");
  await renderHome();
  expect(railFollowsPage()).toBe(true);
  expect(within(rail()).getByRole("button", { name: "Expand navigation" })).toBeTruthy();

  act(() => railNav().getByRole("link", { name: "Review" }).focus());
  await screen.findByRole("tooltip");
  expect(document.querySelector('[data-slot="tooltip-content"]')?.getAttribute("data-side")).toBe("left");

  expect((await openPane()).getAttribute("data-side")).toBe("right");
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

test("shows a loading screen while the security status loads", async () => {
  backend.on("security_status", never);
  renderApp();
  expect((await screen.findByRole("status")).textContent).toBe("Loading…");
  expect(screen.queryByRole("navigation")).toBeNull();
});

test("shows first-run setup without the rail when setup is needed", async () => {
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

const hoverSwitch = () => screen.findByRole("switch", { name: "Expand on hover" });
const pane = () => screen.queryByRole("dialog");
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const hoverRail = () => fireEvent.pointerEnter(rail());

async function renderSettings() {
  const view = renderWithClient(
    <RouterProvider router={createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/settings"] }) })} />,
  );
  await hoverSwitch();
  await settle();
  return view;
}

async function renderWithHoverOn() {
  await renderSettings();
  fireEvent.click(await hoverSwitch());
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
}

test("hover expand is off by default and its choice is saved", async () => {
  const first = await renderSettings();
  expect((await hoverSwitch()).getAttribute("aria-checked")).toBe("false");

  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  hoverRail();
  wait(1000);
  expect(pane()).toBeNull();
  vi.useRealTimers();

  fireEvent.click(await hoverSwitch());
  expect((await hoverSwitch()).getAttribute("aria-checked")).toBe("true");

  first.unmount();
  await renderSettings();
  expect((await hoverSwitch()).getAttribute("aria-checked")).toBe("true");
});

test("opens the rail after a short hover and closes when the pointer leaves", async () => {
  await renderWithHoverOn();
  hoverRail();
  wait(100);
  expect(pane()).toBeNull();
  wait(200);
  expect(pane()).not.toBeNull();

  fireEvent.pointerLeave(pane()!);
  wait(1000);
  expect(pane()).toBeNull();
});

test("does not open when the pointer leaves before the delay", async () => {
  await renderWithHoverOn();
  hoverRail();
  wait(100);
  fireEvent.pointerLeave(rail());
  wait(1000);
  expect(pane()).toBeNull();

  hoverRail();
  wait(300);
  expect(pane()).not.toBeNull();
});

test("a pane opened by hovering closes after a page is picked", async () => {
  await renderWithHoverOn();
  hoverRail();
  wait(300);
  const open = screen.getByRole("dialog");
  vi.useRealTimers();

  fireEvent.click(within(open).getByRole("link", { name: "Review" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Review" })).toBeTruthy();
  await paneGone();
});

test("the expand button and Ctrl+B still work with hover expand on", async () => {
  await renderSettings();
  fireEvent.click(await hoverSwitch());

  const opened = await openPane();
  fireEvent.click(within(opened).getByRole("button", { name: "Collapse navigation" }));
  await paneGone();
  await waitFor(() => expect(document.activeElement).toBe(expandButton()));

  const press = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "b", ctrlKey: true });
  press();
  expect(await screen.findByRole("dialog")).toBeTruthy();
  press();
  await paneGone();
});

test("a pane opened by hovering leaves focus in the page field being typed in", async () => {
  localStorage.setItem("zeni.hoverExpand", "true");
  renderApp(createMemoryHistory({ initialEntries: ["/settings?tab=data"] }));
  const field = await screen.findByLabelText("Flag nicknames as stale after (days)");
  await settle();
  act(() => field.focus());
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());

  hoverRail();
  wait(300);
  expect(pane()).not.toBeNull();
  wait(100);
  expect(document.activeElement).toBe(field);

  fireEvent.pointerLeave(pane()!);
  wait(1000);
  vi.useRealTimers();
  await paneGone();
  await settle();
  expect(document.activeElement).toBe(field);
});

const onRail = { clientX: 20, clientY: 300 };
const offRail = { clientX: 200, clientY: 300 };

function placeRail() {
  rail().getBoundingClientRect = () => new DOMRect(0, 0, 57, 800);
}

function hoverOpen() {
  placeRail();
  fireEvent.pointerEnter(rail(), onRail);
  fireEvent.pointerMove(rail(), onRail);
  wait(300);
  const open = screen.getByRole("dialog");
  fireEvent.pointerLeave(rail(), onRail);
  fireEvent.pointerEnter(open, onRail);
  fireEvent.pointerMove(open, onRail);
  return open;
}

const keyboardClose = [
  ["Escape", () => fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })],
  ["Ctrl+B", () => fireEvent.keyDown(screen.getByRole("dialog"), { key: "b", ctrlKey: true })],
] as const;

test("after a page is picked with the pointer resting over the rail, the pane stays closed", async () => {
  await renderWithHoverOn();
  const open = hoverOpen();
  vi.useRealTimers();
  fireEvent.click(within(open).getByRole("link", { name: "Review" }), { ...onRail, detail: 1 });
  expect(await screen.findByRole("heading", { level: 1, name: "Review" })).toBeTruthy();
  await paneGone();

  vi.useFakeTimers();
  fireEvent.pointerEnter(rail(), onRail);
  wait(300);
  expect(pane()).toBeNull();
});

test.each(keyboardClose)("%s with the pointer resting over the rail keeps the pane closed until the pointer comes back", async (_, close) => {
  await renderWithHoverOn();
  hoverOpen();
  close();
  wait(230);
  expect(pane()).toBeNull();
  fireEvent.pointerEnter(rail(), onRail);
  wait(300);
  expect(pane()).toBeNull();

  fireEvent.pointerLeave(rail(), offRail);
  fireEvent.pointerMove(document.body, offRail);
  fireEvent.pointerEnter(rail(), onRail);
  wait(300);
  expect(pane()).not.toBeNull();
});

test.each(keyboardClose)("%s with the pointer away from the rail leaves the next hover working", async (_, close) => {
  await renderWithHoverOn();
  const open = hoverOpen();
  fireEvent.pointerMove(open, offRail);
  close();
  wait(230);
  expect(pane()).toBeNull();

  fireEvent.pointerEnter(rail(), onRail);
  wait(300);
  expect(pane()).not.toBeNull();
});

test("closing a pane opened by hovering with nothing focused keeps focus off the expand button", async () => {
  await renderWithHoverOn();
  act(() => (document.activeElement as HTMLElement).blur());
  expect(document.activeElement).toBe(document.body);

  hoverRail();
  wait(300);
  fireEvent.pointerLeave(screen.getByRole("dialog"));
  wait(1000);
  vi.useRealTimers();
  await paneGone();
  await settle();
  expect(document.activeElement).toBe(document.body);
});

async function focusStaleDaysField() {
  localStorage.setItem("zeni.hoverExpand", "true");
  renderApp(createMemoryHistory({ initialEntries: ["/settings?tab=data"] }));
  const field = await screen.findByLabelText("Flag nicknames as stale after (days)");
  await settle();
  act(() => field.focus());
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  return field;
}

test.each(["1", "Tab"])("pressing %s in a page field closes a pane opened by hovering and keeps focus in the field", async (key) => {
  const field = await focusStaleDaysField();
  hoverRail();
  wait(300);
  expect(pane()).not.toBeNull();

  expect(fireEvent.keyDown(field, { key })).toBe(true);
  wait(1000);
  vi.useRealTimers();
  await paneGone();
  await settle();
  expect(document.activeElement).toBe(field);
});

test("key presses leave a pane opened by the expand button open with hover expand on", async () => {
  const field = await focusStaleDaysField();
  vi.useRealTimers();
  const open = await openPane();

  fireEvent.keyDown(within(open).getByRole("button", { name: "Collapse navigation" }), { key: "Tab" });
  fireEvent.keyDown(field, { key: "1" });
  await settle();
  expect(pane()).not.toBeNull();
});

test("bare modifier keys leave a pane opened by hovering open, and Ctrl+B pressed in a page field closes it", async () => {
  const field = await focusStaleDaysField();
  hoverRail();
  wait(300);

  for (const key of ["Shift", "Alt", "Meta", "Control"]) {
    fireEvent.keyDown(field, { key, [`${key === "Control" ? "ctrl" : key.toLowerCase()}Key`]: true });
    expect(pane()).not.toBeNull();
  }
  fireEvent.keyDown(field, { key: "b", ctrlKey: true });
  wait(1000);
  vi.useRealTimers();
  await paneGone();
});

const NARROWEST_REM = 12;
const grip = () => screen.getByRole("separator", { name: "Resize navigation" });
const paneRem = () => parseFloat(pane()!.style.width);

function layOutPane() {
  document.documentElement.style.fontSize = "16px";
  onTestFinished(() => void (document.documentElement.style.fontSize = ""));
  const original = Element.prototype.getBoundingClientRect;
  const spy = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (!(this instanceof HTMLElement) || !this.matches("[data-nav-pane]")) return original.call(this);
    return new DOMRect(0, 0, Math.max(NARROWEST_REM, parseFloat(this.style.width)) * 16, 800);
  });
  onTestFinished(() => spy.mockRestore());
}

function dragGrip(from: number, ...path: number[]) {
  fireEvent.pointerDown(grip(), { pointerId: 1, button: 0, clientX: from });
  for (const clientX of path) fireEvent.pointerMove(grip(), { clientX });
}

const dropGrip = () => fireEvent.lostPointerCapture(grip());

test("dragging the pane's edge resizes it between the longest name and the full width, and the width survives a restart", async () => {
  layOutPane();
  const first = renderWithClient(<RouterProvider router={createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/"] }) })} />);
  await screen.findByRole("heading", { level: 1, name: "Transactions" });
  await openPane();
  expect(paneRem()).toBe(16);

  expect(pane()!.classList).toContain("min-w-min");
  expect(grip().dataset.dragging).toBe("false");
  dragGrip(256, 224);
  expect(paneRem()).toBe(14);
  expect(grip().dataset.dragging).toBe("true");
  fireEvent.pointerMove(grip(), { clientX: 20 });
  expect(paneRem()).toBe(NARROWEST_REM);
  fireEvent.pointerMove(grip(), { clientX: 900 });
  expect(paneRem()).toBe(16);
  fireEvent.pointerMove(grip(), { clientX: 216 });
  dropGrip();
  expect(grip().dataset.dragging).toBe("false");
  fireEvent.pointerMove(grip(), { clientX: 250 });
  expect(paneRem()).toBe(13.5);

  first.unmount();
  await renderHome();
  await openPane();
  expect(paneRem()).toBe(13.5);
});

test("a pane on the right widens when its edge is dragged or moved left", async () => {
  layOutPane();
  localStorage.setItem("zeni.sidebarPosition", "right");
  localStorage.setItem("zeni.navPaneWidth", "13");
  await renderHome();
  await openPane();

  dragGrip(992, 976);
  dropGrip();
  expect(paneRem()).toBe(14);
  fireEvent.keyDown(grip(), { key: "ArrowLeft" });
  expect(paneRem()).toBe(14.5);
  fireEvent.keyDown(grip(), { key: "ArrowRight" });
  expect(paneRem()).toBe(14);
});

test("the keyboard resizes the pane within its limits and announces the width", async () => {
  layOutPane();
  await renderHome();
  await openPane();
  expect(grip().tabIndex).toBe(0);
  const press = (key: string) => fireEvent.keyDown(grip(), { key });
  const announced = () => ["aria-valuemin", "aria-valuenow", "aria-valuemax"].map((name) => grip().getAttribute(name));

  press("ArrowRight");
  expect(paneRem()).toBe(16);
  press("ArrowLeft");
  expect(paneRem()).toBe(15.5);
  expect(announced()).toEqual(["75", "97", "100"]);
  press("Home");
  expect(paneRem()).toBe(NARROWEST_REM);
  press("ArrowLeft");
  expect(paneRem()).toBe(NARROWEST_REM);
  expect(announced()).toEqual(["75", "75", "100"]);
  press("End");
  expect(paneRem()).toBe(16);
  expect(pane()).not.toBeNull();
});

test.each(["", "wide", "-3", "0", "40", "Infinity"])("a saved width of %j falls back to the full width", async (saved) => {
  localStorage.setItem("zeni.navPaneWidth", saved);
  await renderHome();
  await openPane();
  expect(paneRem()).toBe(16);
});

test("only the main mouse button drags the edge", async () => {
  layOutPane();
  await renderHome();
  await openPane();
  fireEvent.pointerDown(grip(), { pointerId: 1, button: 2, clientX: 256 });
  fireEvent.pointerMove(grip(), { clientX: 224 });
  expect(paneRem()).toBe(16);
});

test("a drag captures the pointer, so leaving a pane opened by hovering can't end it", async () => {
  layOutPane();
  const capture = vi.spyOn(Element.prototype, "setPointerCapture").mockImplementation(() => {});
  onTestFinished(() => capture.mockRestore());
  await renderWithHoverOn();
  hoverOpen();

  fireEvent.pointerDown(grip(), { button: 0, clientX: 256, pointerId: 7 });
  expect(capture).toHaveBeenCalledExactlyOnceWith(7);
  expect(capture.mock.contexts[0]).toBe(grip());
});

test("a pane that shrinks away from a resting pointer stays open while the grip has keyboard focus", async () => {
  layOutPane();
  await renderWithHoverOn();
  const open = hoverOpen();
  act(() => grip().focus());

  fireEvent.keyDown(grip(), { key: "Home" });
  fireEvent.pointerLeave(open);
  wait(1000);
  expect(pane()).not.toBeNull();

  act(() => within(open).getByRole("button", { name: "Collapse navigation" }).focus());
  fireEvent.pointerEnter(open);
  fireEvent.pointerLeave(open);
  wait(1000);
  expect(pane()).toBeNull();
});

const barElement = () => document.querySelector<HTMLElement>('[data-slot="nav-bar"]');
const bar = () => within(barElement()!);
const barNav = () => within(bar().getByRole("navigation", { name: "Main" }));
const barFollowsPage = () =>
  Boolean(document.querySelector("main")!.compareDocumentPosition(barElement()!) & Node.DOCUMENT_POSITION_FOLLOWING);

function hideBarNames() {
  const style = document.createElement("style");
  style.textContent = ".hidden { display: none }";
  document.head.append(style);
  onTestFinished(() => style.remove());
}

test.each([
  ["Top", "top", false],
  ["Bottom", "bottom", true],
] as const)("Position %s replaces the rail with a bar and survives a restart", async (name, side, follows) => {
  const settings = () => createMemoryHistory({ initialEntries: ["/settings"] });
  const first = renderWithClient(<RouterProvider router={createRouter({ routeTree, history: settings() })} />);
  const choice = await positionChoice(name);
  const main = document.querySelector("main");
  fireEvent.click(choice);
  expect(barElement()?.getAttribute("data-side")).toBe(side);
  expect(barFollowsPage()).toBe(follows);
  expect(document.querySelector('[data-slot="nav-rail"]')).toBeNull();
  expect(document.querySelector("main")).toBe(main);
  expect(localStorage.getItem("zeni.sidebarPosition")).toBe(side);

  first.unmount();
  renderApp(settings());
  expect((await positionChoice(name)).getAttribute("aria-checked")).toBe("true");
  expect(barFollowsPage()).toBe(follows);
});

test("the bar lists every page, marks the active one and shows the unreviewed count", async () => {
  localStorage.setItem("zeni.sidebarPosition", "top");
  backend.set("unreviewed_count", 3);
  await renderHome();
  await waitFor(() =>
    expect(barNav().getAllByRole("link").map((link) => link.getAttribute("aria-label"))).toEqual(
      PAGES.map((page) => (page === "Review" ? "Review, 3 unreviewed" : page)),
    ),
  );
  const review = barNav().getByRole("link", { name: "Review, 3 unreviewed" });
  expect(within(review).getAllByText("3").map((count) => count.className.includes("@min-[68rem]:hidden"))).toEqual([false, true]);
  expect(barNav().getByRole("link", { name: "Transactions" }).getAttribute("aria-current")).toBe("page");

  fireEvent.click(barNav().getByRole("link", { name: "Settings" }));
  await screen.findByRole("heading", { level: 1, name: "Settings" });
  expect(barNav().getByRole("link", { name: "Settings" }).getAttribute("aria-current")).toBe("page");
  expect(barNav().getByRole("link", { name: "Transactions" }).getAttribute("aria-current")).toBeNull();
});

test("the bar's logo opens the page chosen in Logo opens", async () => {
  localStorage.setItem("zeni.sidebarPosition", "top");
  localStorage.setItem("zeni.logoTarget", "/review");
  await renderHome();
  fireEvent.click(bar().getByRole("link", { name: "Zeni, go to Review" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Review" })).toBeTruthy();
});

test.each([
  ["top", "bottom"],
  ["bottom", "top"],
])("tooltips on the %s bar's icons open towards the page", async (side, towardsPage) => {
  hideBarNames();
  localStorage.setItem("zeni.sidebarPosition", side);
  await renderHome();
  const targets = [
    ...PAGES.map((name) => [barNav().getByRole("link", { name }), name] as const),
    [bar().getByRole("button", { name: "Command palette" }), "Command palette (Ctrl K)"] as const,
  ];
  for (const [target, text] of targets) {
    act(() => target.focus());
    expect((await screen.findByRole("tooltip")).textContent).toBe(text);
    expect(document.querySelector('[data-slot="tooltip-content"]')?.getAttribute("data-side")).toBe(towardsPage);
    act(() => target.blur());
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
  }
});

test("a page whose name shows in the bar has no tooltip", async () => {
  localStorage.setItem("zeni.sidebarPosition", "top");
  await renderHome();
  act(() => barNav().getByRole("link", { name: "Review" }).focus());
  await settle();
  expect(screen.queryByRole("tooltip")).toBeNull();
});

test("the bar's palette button opens the palette and hides when the palette is off", async () => {
  localStorage.setItem("zeni.sidebarPosition", "bottom");
  await renderSettings();
  fireEvent.click(bar().getByRole("button", { name: "Command palette" }));
  fireEvent.keyDown(await screen.findByRole("combobox", { name: "Search commands" }), { key: "Escape" });
  await paneGone();

  fireEvent.click(await screen.findByRole("switch", { name: "Command palette" }));
  expect(bar().queryByRole("button", { name: "Command palette" })).toBeNull();
});

test("closing the palette with nothing focused before moves focus to the bar", async () => {
  localStorage.setItem("zeni.sidebarPosition", "top");
  await renderHome();
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  fireEvent.keyDown(await screen.findByRole("combobox", { name: "Search commands" }), { key: "Escape" });
  await waitFor(() => expect(document.activeElement).toBe(bar().getByRole("link", { name: "Zeni, go to Transactions" })));
});

test("with a bar, Expand on hover is greyed out but keeps its value, and Ctrl B does nothing", async () => {
  localStorage.setItem("zeni.hoverExpand", "true");
  await renderSettings();
  fireEvent.click(await positionChoice("Top"));
  const hover = await hoverSwitch();
  expect(hover.hasAttribute("disabled")).toBe(true);
  expect(hover.getAttribute("aria-checked")).toBe("true");
  expect(localStorage.getItem("zeni.hoverExpand")).toBe("true");

  fireEvent.keyDown(window, { key: "b", ctrlKey: true });
  await settle();
  expect(pane()).toBeNull();

  fireEvent.click(await positionChoice("Left"));
  expect((await hoverSwitch()).hasAttribute("disabled")).toBe(false);
  expect((await hoverSwitch()).getAttribute("aria-checked")).toBe("true");
});
