import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { AboutCard } from "@/components/about-card";
import architecture from "../../docs/architecture.md?raw";
import install from "../../docs/install.md?raw";
import type { AppInfo } from "@/types/bindings/AppInfo";
import type { UpdateStatus } from "@/types/bindings/UpdateStatus";
import { backend, deferred, never, renderWithClient, settle } from "@/test-setup";

const info = { name: "Zeni", version: "7.0.0", dbPath: "/data/zeni.db", migrationsApplied: 1 };
const upToDate: UpdateStatus = { checksEnabled: true, checking: false, last: { date: "2026-11-15", result: { state: "upToDate" } }, banner: null };
const newer = { version: "7.1.0", url: "https://github.com/Sherlock64/zeni/releases/tag/v7.1.0" };
const invokeError = { kind: "Invoke", message: "not running in Tauri" } as const;
const invokeHint = "The request never reached Zeni's backend. Restart Zeni and try again.";

beforeEach(() => backend.set("app_info", info).set("update_status", upToDate));
const renderPage = () => renderWithClient(<AboutCard />);

const aboutCard = () => within(screen.getByRole("heading", { name: "System" }).closest<HTMLElement>("[data-slot=card]")!);
const valueOf = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling?.textContent;
const lastCheck = async (text: string) => waitFor(() => expect(valueOf("Last check")).toBe(text));
const checkNow = () => screen.getByRole("button", { name: "Check now" });
const toggle = () => screen.getByRole("switch", { name: "Check for updates daily" });

test("is titled System, and the docs call it Settings > System", () => {
  renderPage();
  expect(screen.getByRole("heading", { level: 2, name: "System" })).toBeTruthy();
  for (const doc of [install, architecture]) {
    expect(doc).not.toContain("Settings > About");
    expect(doc).toContain("Settings > System");
  }
});

test("shows a loading status, then every app info value", async () => {
  renderPage();
  const status = aboutCard().getByRole("status");
  expect(status.textContent).toBe("Loading app info…");

  await screen.findByText("/data/zeni.db");
  expect(valueOf("Name")).toBe("Zeni");
  expect(valueOf("Version")).toBe("7.0.0");
  expect(valueOf("Database")).toBe("/data/zeni.db");
  expect(valueOf("Migrations applied")).toBe("1");
  expect(aboutCard().getByRole("status")).toBe(status);
  expect(status.textContent).toBe("");
});

test("shows a typed Invoke error, retries once while busy, then focuses the loaded section", async () => {
  const retried = deferred<AppInfo>();
  backend.on("app_info", () => retried.promise).failOnce("app_info", invokeError);
  renderPage();
  const status = aboutCard().getByRole("status");
  const alert = await screen.findByRole("alert");
  expect(status.textContent).toBe("");
  expect(within(alert).getByText("Couldn't load app info")).toBeTruthy();
  expect(within(alert).getByText("Invoke")).toBeTruthy();
  expect(within(alert).getByText("not running in Tauri")).toBeTruthy();
  expect(within(alert).getByText(invokeHint)).toBeTruthy();

  const retry = screen.getByRole("button", { name: "Try again" });
  fireEvent.click(retry);
  await waitFor(() => expect(status.textContent).toBe("Retrying…"));
  expect(aboutCard().getByRole("status")).toBe(status);
  expect(retry.getAttribute("aria-disabled")).toBe("true");
  expect(retry.hasAttribute("disabled")).toBe(false);
  fireEvent.click(retry);
  expect(status.textContent).toBe("Retrying…");

  retried.resolve(info);
  expect(await screen.findByText("/data/zeni.db")).toBeTruthy();
  expect(status.textContent).toBe("");
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "System" }));
});

test("remounts the alert when a retry fails again, so it is announced again", async () => {
  backend.fail("app_info", invokeError);
  renderPage();
  const firstAlert = await screen.findByRole("alert");

  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.getByRole("alert")).not.toBe(firstAlert));
});

test("shows each last check result with its date", async () => {
  const cases: [UpdateStatus["last"], string][] = [
    [upToDate.last, "Up to date (Nov 15, 2026)"],
    [{ date: "2026-11-16", result: { state: "newer", ...newer } }, "Zeni 7.1.0 is available (Nov 16, 2026)"],
    [{ date: "2026-11-17", result: { state: "failed", reason: "GitHub answered 503" } }, "Check failed: GitHub answered 503 (Nov 17, 2026)"],
    [null, "Not checked yet"],
  ];
  for (const [last, text] of cases) {
    backend.set("update_status", { ...upToDate, last });
    renderPage();
    await lastCheck(text);
    cleanup();
  }
});

test("describes the switch with the hint about GitHub and personal data", async () => {
  renderPage();
  await waitFor(() => expect(toggle().getAttribute("aria-checked")).toBe("true"));
  const hint = document.getElementById(toggle().getAttribute("aria-describedby")!);
  expect(hint?.textContent).toBe("Once a day, Zeni asks GitHub whether a newer version is out. It sends no personal data.");
});

test("turns daily checks off once while busy", async () => {
  const release = backend.hold("set_update_checks");
  renderPage();
  await waitFor(() => expect(toggle().getAttribute("aria-checked")).toBe("true"));

  fireEvent.click(toggle());
  await waitFor(() => expect(toggle().getAttribute("aria-disabled")).toBe("true"));
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  fireEvent.click(toggle());
  expect(toggle().getAttribute("aria-checked")).toBe("false");

  release();
  await waitFor(() => expect(toggle().getAttribute("aria-disabled")).toBe("false"));
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  expect((backend.get("update_status") as UpdateStatus).checksEnabled).toBe(false);
});

test("shows a failed switch save", async () => {
  backend.fail("set_update_checks", invokeError);
  renderPage();
  await waitFor(() => expect(toggle().getAttribute("aria-checked")).toBe("true"));
  fireEvent.click(toggle());
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't save the setting")).toBeTruthy();
  expect(toggle().getAttribute("aria-checked")).toBe("true");
});

test("Check now shows a spinner while running, ignores repeat presses, then shows the new result", async () => {
  const checked = deferred<UpdateStatus>();
  backend.on("check_for_updates", () => checked.promise);
  renderPage();
  await lastCheck("Up to date (Nov 15, 2026)");

  fireEvent.click(checkNow());
  await lastCheck("Checking…");
  expect(checkNow().getAttribute("aria-disabled")).toBe("true");
  expect(checkNow().querySelector(".animate-spin")).not.toBeNull();
  fireEvent.click(checkNow());
  expect(checkNow().getAttribute("aria-disabled")).toBe("true");

  await act(async () => checked.resolve({ ...upToDate, last: { date: "2026-11-18", result: { state: "newer", ...newer } }, banner: newer }));
  await lastCheck("Zeni 7.1.0 is available (Nov 18, 2026)");
  expect(checkNow().getAttribute("aria-disabled")).toBe("false");
  expect(checkNow().querySelector(".animate-spin")).toBeNull();
});

test("Check now shows a failed check's reason", async () => {
  backend.set("check_for_updates", {
    ...upToDate,
    last: { date: "2026-11-18", result: { state: "failed", reason: "Couldn't reach GitHub: timed out" } },
  });
  renderPage();
  await lastCheck("Up to date (Nov 15, 2026)");
  fireEvent.click(checkNow());
  await lastCheck("Check failed: Couldn't reach GitHub: timed out (Nov 18, 2026)");
});

test("Check now shows a command error", async () => {
  backend.fail("check_for_updates", invokeError);
  renderPage();
  await lastCheck("Up to date (Nov 15, 2026)");
  fireEvent.click(checkNow());
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't check for updates")).toBeTruthy();
  expect(within(alert).getByText(invokeHint)).toBeTruthy();
  expect(valueOf("Last check")).toBe("Up to date (Nov 15, 2026)");
});

test("shows a spinner while a launch check runs and polls until it ends", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    backend.set("update_status", { ...upToDate, checking: true });
    renderPage();
    await lastCheck("Checking…");
    expect(checkNow().getAttribute("aria-disabled")).toBe("true");
    backend.set("update_status", upToDate);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    await lastCheck("Up to date (Nov 15, 2026)");
    backend.set("update_status", { ...upToDate, last: null });
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(valueOf("Last check")).toBe("Up to date (Nov 15, 2026)");
  } finally {
    vi.useRealTimers();
  }
});

test("shows an update status error", async () => {
  backend.fail("update_status", invokeError);
  renderPage();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't load the update status")).toBeTruthy();
  expect(screen.queryByRole("switch")).toBeNull();
  expect(screen.getByRole("button", { name: "Release notes" })).toBeTruthy();
  expect(within(alert).getByText("Try again. If it keeps failing, restart Zeni.")).toBeTruthy();
});

test("retries a failed update status once while busy, then shows the status and focuses the switch", async () => {
  const retried = deferred<UpdateStatus>();
  backend.on("update_status", () => retried.promise).failOnce("update_status", invokeError);
  renderPage();
  await screen.findByRole("alert");

  const retry = screen.getByRole("button", { name: "Try again" });
  fireEvent.click(retry);
  await waitFor(() => expect(retry.getAttribute("aria-disabled")).toBe("true"));
  expect(retry.hasAttribute("disabled")).toBe(false);
  expect(screen.getByRole("alert")).toBeTruthy();
  fireEvent.click(retry);
  expect(retry.getAttribute("aria-disabled")).toBe("true");

  await act(async () => retried.resolve(upToDate));
  await lastCheck("Up to date (Nov 15, 2026)");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(document.activeElement).toBe(toggle());
});

test("remounts the update status alert when a retry fails again", async () => {
  backend.fail("update_status", invokeError);
  renderPage();
  const firstAlert = await screen.findByRole("alert");

  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.getByRole("alert")).not.toBe(firstAlert));
  expect(screen.getByRole("button", { name: "Try again" }).getAttribute("aria-disabled")).toBe("false");
});

test("keeps the switch off and busy while the update status loads", async () => {
  backend.on("update_status", never);
  renderPage();
  await screen.findByText("/data/zeni.db");
  expect(screen.getByText("Last check", { selector: "dt" }).closest("dl")?.getAttribute("aria-busy")).toBe("true");
  expect(toggle().getAttribute("aria-disabled")).toBe("true");
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  fireEvent.click(toggle());
  await settle();
  expect((backend.get("update_status") as UpdateStatus).checksEnabled).toBe(true);
});

test("Release notes opens every section and returns focus to the button", async () => {
  backend.set("release_notes", {
    pending: [],
    all: [
      { version: "7.1.0", lines: ["- Monthly totals."] },
      { version: "7.0.0", lines: ["- Update notice."] },
    ],
  });
  renderPage();
  const button = screen.getByRole("button", { name: "Release notes" });
  fireEvent.click(button);
  const dialog = await screen.findByRole("dialog", { name: "What's new in Zeni" });
  expect((await within(dialog).findAllByRole("heading", { level: 3 })).map((h) => h.textContent)).toEqual(["7.1.0", "7.0.0"]);
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(button);
});
