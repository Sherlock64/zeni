import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { FAKE_MASTER_PASSWORD } from "@/lib/fake-backend";
import { routeTree } from "@/router";
import { backend, deferred, never, renderWithClient, settle } from "@/test-setup";
import type { BackupFile } from "@/types/bindings/BackupFile";
import type { NicknameSettings } from "@/types/bindings/NicknameSettings";
import type { SecurityStatus } from "@/types/bindings/SecurityStatus";

window.matchMedia = () => ({ addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
window.scrollTo = () => {};

const staleDays = () => (backend.get("nickname_settings") as NicknameSettings).staleDays;

const invokeError = { kind: "Invoke", message: "not running in Tauri" } as const;
const invokeHint = "The request never reached Zeni's backend. Restart Zeni and try again.";

function renderPage(search = "") {
  const history = createMemoryHistory({ initialEntries: [`/settings${search}`] });
  renderWithClient(<RouterProvider router={createRouter({ routeTree, history })} />);
  return history;
}
const renderSecurity = () => renderPage("?tab=security");
const renderData = () => renderPage("?tab=data");

const valueOf = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling?.textContent;

const tab = (name: string) => screen.getByRole("tab", { name });
const findTab = (name: string) => screen.findByRole("tab", { name });
const selected = () => screen.getByRole("tab", { selected: true }).textContent;
const cardTitles = () =>
  within(screen.getByRole("tabpanel"))
    .getAllByRole("heading", { level: 2 })
    .map((heading) => heading.textContent);
const selectTab = (name: string) => {
  fireEvent.mouseDown(tab(name), { button: 0 });
  fireEvent.click(tab(name));
};

test("shows the five tabs in order with Appearance selected, under the new description", async () => {
  renderPage();
  await findTab("Appearance");
  expect(screen.getAllByRole("tab").map((item) => item.textContent)).toEqual(["Appearance", "Data", "AI", "Security", "System"]);
  expect(selected()).toBe("Appearance");
  expect(screen.getByText("Appearance, data, AI, security and system.")).toBeTruthy();
});

test.each([
  ["Appearance", ["Text size", "Layout", "Primary colour"]],
  ["Data", ["Backups", "CSV layouts", "Transfers", "Nicknames"]],
  ["AI", ["Ollama"]],
  ["Security", ["Security"]],
  ["System", ["System", "Zeni logo"]],
])("the %s tab shows only its cards", async (name, titles) => {
  renderPage();
  await findTab(name);
  selectTab(name);
  await waitFor(() => expect(selected()).toBe(name));
  expect(cardTitles()).toEqual(titles);
});

test("clicking a tab replaces tab in the URL and drops setting", async () => {
  const history = renderPage("?tab=ai&setting=ollama");
  await findTab("Data");
  const entries = history.length;
  selectTab("Data");
  await waitFor(() => expect(history.location.search).toBe("?tab=data"));
  expect(history.length).toBe(entries);
  expect(selected()).toBe("Data");
});

test("arrow keys move between tabs, and the panel can be tabbed into", async () => {
  const history = renderPage();
  const first = await findTab("Appearance");
  first.focus();
  fireEvent.keyDown(first, { key: "ArrowRight" });
  await waitFor(() => expect(selected()).toBe("Data"));
  expect(document.activeElement).toBe(tab("Data"));
  await waitFor(() => expect(history.location.search).toBe("?tab=data"));
  fireEvent.keyDown(tab("Data"), { key: "ArrowLeft" });
  await waitFor(() => expect(selected()).toBe("Appearance"));
  expect(screen.getByRole("tabpanel").tabIndex).toBe(0);
});

test.each([
  ["appearance", "text-size", "Text size"],
  ["data", "backups", "Backups"],
  ["data", "csv-layouts", "CSV layouts"],
  ["data", "transfers", "Transfers"],
  ["data", "nicknames", "Nicknames"],
  ["ai", "ollama", "Ollama"],
  ["ai", "model-builds", "Model builds"],
  ["security", "security", "Security"],
  ["system", "system", "System"],
])("?tab=%s&setting=%s scrolls to the setting and focuses its heading", async (tabId, setting, title) => {
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  renderPage(`?tab=${tabId}&setting=${setting}`);
  const heading = await screen.findByRole("heading", { name: title, level: setting === "model-builds" ? 3 : 2 });
  await waitFor(() => expect(document.activeElement).toBe(heading));
  expect(scroll.mock.contexts).toContain(heading);
  scroll.mockRestore();
});

async function openModelBuildsWhileOllamaLoads() {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private mutations: MutationObserver;
      constructor(callback: ResizeObserverCallback) {
        this.mutations = new MutationObserver(() => callback([], this as unknown as ResizeObserver));
      }
      observe() {
        this.mutations.observe(document.body, { childList: true, subtree: true });
      }
      unobserve() {}
      disconnect() {
        this.mutations.disconnect();
      }
    },
  );
  onTestFinished(() => void vi.unstubAllGlobals());
  const status = deferred();
  const loaded = backend.get("ollama_status");
  backend.on("ollama_status", () => status.promise);
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  renderPage("?tab=ai&setting=model-builds");
  const heading = await screen.findByRole("heading", { name: "Model builds", level: 3 });
  await settle();
  scroll.mockClear();
  const finishLoading = async () => {
    status.resolve(loaded);
    await screen.findByRole("heading", { name: "Recommended models" });
    await settle();
  };
  return { heading, scroll, finishLoading };
}

test("a deep link scrolls to the setting again once the content above it has loaded", async () => {
  const { heading, scroll, finishLoading } = await openModelBuildsWhileOllamaLoads();
  await finishLoading();
  await waitFor(() => expect(scroll.mock.contexts).toContain(heading));
});

test.each([
  ["scrolls with the wheel", (target: Element) => fireEvent.wheel(target)],
  ["presses a key", (target: Element) => fireEvent.keyDown(target, { key: "PageUp" })],
  ["presses the pointer", (target: Element) => fireEvent.pointerDown(target)],
])("a deep link stops scrolling once the user %s", async (_, interact) => {
  const { heading, scroll, finishLoading } = await openModelBuildsWhileOllamaLoads();
  interact(heading);
  await finishLoading();
  expect(scroll).not.toHaveBeenCalled();
});

async function navigateFromTransactions(search: { tab: "ai"; setting?: "model-builds" }) {
  const scrolls: unknown[] = [];
  const toElement = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
    scrolls.push(this.id);
  });
  const toWindow = vi.spyOn(window, "scrollTo").mockImplementation(() => void scrolls.push("top"));
  onTestFinished(() => {
    toElement.mockRestore();
    toWindow.mockRestore();
  });
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/transactions"] }) });
  renderWithClient(<RouterProvider router={router} />);
  await screen.findByRole("heading", { name: "Transactions", level: 1 });
  await settle();
  scrolls.length = 0;
  await router.navigate({ to: "/settings", search });
  await screen.findByRole("heading", { name: "Model builds", level: 3 });
  await settle();
  return scrolls;
}

test("navigating to a linked setting from another page leaves it scrolled into view", async () => {
  const scrolls = await navigateFromTransactions({ tab: "ai", setting: "model-builds" });
  expect(scrolls.at(-1)).toBe("setting-model-builds");
});

test("navigating to a tab without a setting from another page starts at the top", async () => {
  const scrolls = await navigateFromTransactions({ tab: "ai" });
  expect(scrolls.at(-1)).toBe("top");
});

test.each([
  ["?tab=data", "Data"],
  ["?tab=data&setting=ollama", "Data"],
  ["?tab=data&setting=nope", "Data"],
  ["?tab=nope", "Appearance"],
  ["?tab=nope&setting=backups", "Appearance"],
])("%s opens %s at the top", async (search, name) => {
  renderPage(search);
  await findTab(name);
  await settle();
  expect(selected()).toBe(name);
  expect(document.activeElement).toBe(document.body);
});

test("the logo target defaults to Transactions and is saved", async () => {
  localStorage.clear();
  onTestFinished(() => localStorage.clear());
  const history = () => createMemoryHistory({ initialEntries: ["/settings?tab=system"] });
  const first = renderWithClient(<RouterProvider router={createRouter({ routeTree, history: history() })} />);
  const select = await screen.findByRole("combobox", { name: "Logo opens" });
  expect(select.textContent).toBe("Transactions");

  fireEvent.keyDown(select, { key: "ArrowDown" });
  expect((await screen.findAllByRole("option")).map((option) => option.textContent)).toEqual([
    "Transactions",
    "Budget",
    "Review",
    "Transfers",
    "Nicknames",
    "Categories",
    "Accounts",
    "Settings",
  ]);
  fireEvent.keyDown(screen.getByRole("option", { name: "Accounts" }), { key: "Enter" });
  await waitFor(() => expect(select.textContent).toBe("Accounts"));
  expect(localStorage.getItem("zeni.logoTarget")).toBe("/accounts");

  first.unmount();
  renderPage("?tab=system");
  expect((await screen.findByRole("combobox", { name: "Logo opens" })).textContent).toBe("Accounts");
});

test("shows no Error handling card", async () => {
  renderSecurity();

  expect(await screen.findByRole("heading", { name: "Security" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Error handling" })).toBeNull();
});

const codes = ["AAAAA-AAAAA-AAAAA-AAAAA", "BBBBB-BBBBB-BBBBB-BBBBB"];
const security = (keyringSaved: boolean, recoveryCodesLeft: number) =>
  backend.set("security_status", { state: "unlocked", keyringSaved, recoveryCodesLeft });

test("shows that the key is in the keyring and how many recovery codes are left", async () => {
  renderSecurity();
  expect(await screen.findByText("Key saved in your system keyring")).toBeTruthy();
  expect(valueOf("Recovery codes left")).toBe("8");
  expect(screen.queryByText(/recovery codes? left$/)).toBeNull();
});

test("says Zeni asks for the master password when the key isn't in the keyring", async () => {
  security(false, 8);
  renderSecurity();
  expect(await screen.findByText(/Not in your keyring — Zeni asks for your master password/)).toBeTruthy();
});

test.each([
  [2, "Only 2 recovery codes left"],
  [1, "Only 1 recovery code left"],
  [0, "No recovery codes left"],
])("warns when %i recovery codes are left", async (left, title) => {
  security(true, left);
  renderSecurity();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText(title)).toBeTruthy();
  expect(valueOf("Recovery codes left")).toBe(String(left));
});

async function openRegenerate() {
  renderSecurity();
  await screen.findByText("Key saved in your system keyring");
  fireEvent.click(screen.getByRole("button", { name: "Generate new recovery codes" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByText(/all your old codes stop working/)).toBeTruthy();
  expect(document.activeElement).toBe(within(dialog).getByLabelText("Master password"));
  return within(dialog);
}

const typePassword = (value: string) =>
  fireEvent.change(screen.getByLabelText("Master password"), { target: { value } });

test("asks for the master password before generating codes", async () => {
  const dialog = await openRegenerate();
  fireEvent.click(dialog.getByRole("button", { name: "Generate codes" }));
  expect(dialog.getByRole("alert").textContent).toBe("Enter your master password.");
  expect(document.activeElement).toBe(screen.getByLabelText("Master password"));
  await settle();
  expect(dialog.queryByRole("heading", { name: "Save your new recovery codes" })).toBeNull();
});

test("shows a wrong password inline and focuses the field", async () => {
  const dialog = await openRegenerate();
  typePassword("not my password");
  fireEvent.click(dialog.getByRole("button", { name: "Generate codes" }));
  const field = screen.getByLabelText("Master password");
  await waitFor(() => expect(field.getAttribute("aria-invalid")).toBe("true"));
  expect(document.getElementById(field.getAttribute("aria-describedby")!)?.textContent).toBe(
    "That master password is incorrect.",
  );
  expect(document.activeElement).toBe(field);
  expect(dialog.getByRole("alert").textContent).toBe("That master password is incorrect.");
});

test("shows other errors in an alert", async () => {
  backend.fail("regenerate_recovery_codes", { kind: "Locked", message: "Unlock Zeni first." });
  const dialog = await openRegenerate();
  typePassword(FAKE_MASTER_PASSWORD);
  fireEvent.click(dialog.getByRole("button", { name: "Generate codes" }));
  const alert = await dialog.findByRole("alert");
  expect(within(alert).getByText("Couldn't generate recovery codes")).toBeTruthy();
  expect(within(alert).getByText("Locked")).toBeTruthy();
});

test("marks Generate codes busy and ignores repeat presses", async () => {
  backend.on("regenerate_recovery_codes", never);
  const dialog = await openRegenerate();
  typePassword(FAKE_MASTER_PASSWORD);
  fireEvent.click(dialog.getByRole("button", { name: "Generate codes" }));
  const button = await dialog.findByRole("button", { name: "Generating…" });
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(button.hasAttribute("disabled")).toBe(false);
  fireEvent.click(button);
  expect(dialog.getByRole("button", { name: "Generating…" })).toBe(button);
});

test("shows the new codes, stays open until Continue, then shows the new count", async () => {
  backend.set("regenerate_recovery_codes", { codes });
  const dialog = await openRegenerate();
  typePassword(FAKE_MASTER_PASSWORD);
  fireEvent.click(dialog.getByRole("button", { name: "Generate codes" }));

  const title = await dialog.findByRole("heading", { name: "Save your new recovery codes" });
  expect(document.activeElement).toBe(title);
  const list = dialog.getByRole("list", { name: "Recovery codes" });
  expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual(codes);

  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(screen.getByRole("alertdialog")).toBeTruthy();

  fireEvent.click(dialog.getByRole("checkbox", { name: "I've saved these codes" }));
  fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await waitFor(() => expect(valueOf("Recovery codes left")).toBe("2"));
});

test("cancelling clears the password", async () => {
  const dialog = await openRegenerate();
  typePassword("secret password");
  fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Generate new recovery codes" }));
  expect(((await screen.findByLabelText("Master password")) as HTMLInputElement).value).toBe("");
});

const staleField = () => screen.findByLabelText("Flag nicknames as stale after (days)");
const nicknamesCard = () => within(screen.getByRole("heading", { name: "Nicknames" }).closest<HTMLElement>("[data-slot=card]")!);

test("shows the stale days setting and saves a new value", async () => {
  renderData();
  const field = (await staleField()) as HTMLInputElement;
  expect(field.value).toBe("90");
  fireEvent.change(field, { target: { value: "30" } });
  fireEvent.click(nicknamesCard().getByRole("button", { name: "Save" }));
  expect(await nicknamesCard().findByText("Saved.")).toBeTruthy();
  expect(field.value).toBe("30");
  expect(staleDays()).toBe(30);
});

test.each(["0", "3651", "1.5", ""])("rejects %j inline without saving", async (value) => {
  renderData();
  const field = await staleField();
  fireEvent.change(field, { target: { value } });
  fireEvent.click(nicknamesCard().getByRole("button", { name: "Save" }));
  expect(field.getAttribute("aria-invalid")).toBe("true");
  expect(nicknamesCard().getByRole("alert").textContent).toBe("Stale days must be 1 to 3650.");
  await settle();
  expect(staleDays()).toBe(90);
  fireEvent.change(field, { target: { value: "5" } });
  expect(field.getAttribute("aria-invalid")).toBeNull();
});

test("shows a backend validation error under the field and other errors in an alert", async () => {
  backend.fail("set_nickname_stale_days", invokeError).failOnce("set_nickname_stale_days", { kind: "Validation", message: "Stale days must be 1 to 3650." });
  renderData();
  const field = await staleField();
  const save = nicknamesCard().getByRole("button", { name: "Save" });
  fireEvent.click(save);
  await waitFor(() => expect(field.getAttribute("aria-invalid")).toBe("true"));

  fireEvent.click(save);
  const alert = await nicknamesCard().findByText("Couldn't save the setting");
  expect(alert.closest("[role=alert]")?.textContent).toContain(invokeHint);
  expect(field.getAttribute("aria-invalid")).toBeNull();
  expect(nicknamesCard().queryByText("Saved.")).toBeNull();
});

test("marks Save busy while saving and ignores repeat presses", async () => {
  backend.on("set_nickname_stale_days", never);
  renderData();
  await staleField();
  fireEvent.click(nicknamesCard().getByRole("button", { name: "Save" }));
  const busy = await nicknamesCard().findByRole("button", { name: "Saving…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(busy);
  expect(nicknamesCard().getByRole("button", { name: "Saving…" })).toBe(busy);
});

test.each(["1", "3650"])("saves the boundary value %s", async (value) => {
  renderData();
  fireEvent.change(await staleField(), { target: { value } });
  fireEvent.click(nicknamesCard().getByRole("button", { name: "Save" }));
  expect(await nicknamesCard().findByText("Saved.")).toBeTruthy();
  expect(staleDays()).toBe(Number(value));
});

test("shows no stale days field or Save while the setting loads", async () => {
  backend.on("nickname_settings", never);
  renderData();
  await screen.findByRole("heading", { name: "Nicknames" });
  expect(screen.queryByLabelText("Flag nicknames as stale after (days)")).toBeNull();
  expect(nicknamesCard().getByRole("status").textContent).toBe("Loading nickname settings…");
  expect(nicknamesCard().queryByRole("button", { name: "Save" })).toBeNull();
});

test("shows an error when the stale days setting can't load, retries once while busy, then focuses the card", async () => {
  const retried = deferred<NicknameSettings>();
  backend.on("nickname_settings", () => retried.promise).failOnce("nickname_settings", invokeError);
  renderData();
  expect((await screen.findByText("Couldn't load nickname settings")).closest("[role=alert]")).toBeTruthy();
  expect(screen.queryByLabelText("Flag nicknames as stale after (days)")).toBeNull();

  const retry = nicknamesCard().getByRole("button", { name: "Try again" });
  retry.focus();
  fireEvent.click(retry);
  await waitFor(() => expect(retry.getAttribute("aria-disabled")).toBe("true"));
  expect(retry.hasAttribute("disabled")).toBe(false);
  expect(retry.textContent).toBe("Trying again…");
  expect(document.activeElement).toBe(retry);
  expect(nicknamesCard().getByText("Couldn't load nickname settings")).toBeTruthy();
  expect(nicknamesCard().getByRole("status").textContent).toBe("Retrying…");
  fireEvent.click(retry);
  expect(retry.textContent).toBe("Trying again…");

  retried.resolve({ staleDays: 90 });
  expect(((await staleField()) as HTMLInputElement).value).toBe("90");
  expect(nicknamesCard().getByRole("status").textContent).toBe("");
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Nicknames" }));
});

test("remounts the nickname settings alert when a retry fails again", async () => {
  backend.fail("nickname_settings", invokeError);
  renderData();
  const firstAlert = (await screen.findByText("Couldn't load nickname settings")).closest("[role=alert]");
  const retry = nicknamesCard().getByRole("button", { name: "Try again" });
  retry.focus();
  fireEvent.click(retry);
  await waitFor(() =>
    expect(nicknamesCard().getByText("Couldn't load nickname settings").closest("[role=alert]")).not.toBe(firstAlert),
  );
  await waitFor(() => expect(retry.getAttribute("aria-disabled")).toBe("false"));
  expect(retry.textContent).toBe("Try again");
  expect(document.activeElement).toBe(retry);
});

test("the Nicknames card title has an info icon and keeps its heading name", async () => {
  renderPage("?tab=data&setting=nicknames");
  expect(await screen.findByRole("button", { name: "About Nicknames" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Nicknames", level: 2 })).toBeTruthy();
});

function lockOnRestore(statusAfterRestore: SecurityStatus) {
  const answers = { backup_settings: backend.get("backup_settings"), list_backups: backend.get("list_backups") as BackupFile[] };
  const safety: BackupFile = { ...answers.list_backups[0], fileName: "zeni-20261115-141000-safety.zip", kind: "safety", createdAt: "2026-11-15 14:10:00" };
  const before = backend.get("security_status") as SecurityStatus;
  let restored = false;
  let session = true;
  const guarded = (answer: () => unknown) => () => {
    if (!session) throw { kind: "Locked", message: "Unlock Zeni first." };
    return answer();
  };
  backend
    .on("restore_backup", () => {
      restored = true;
      session = false;
      return null;
    })
    .on("security_status", async () => {
      if (!restored) return before;
      await new Promise((resolve) => setTimeout(resolve, 5));
      session = statusAfterRestore.state === "unlocked";
      return statusAfterRestore;
    })
    .on("unlock", () => {
      session = true;
      statusAfterRestore = before;
      return null;
    })
    .on("backup_settings", guarded(() => answers.backup_settings))
    .on("list_backups", guarded(() => (restored ? [safety, ...answers.list_backups] : answers.list_backups)));
}

async function restoreFirstBackup() {
  renderData();
  fireEvent.click((await screen.findAllByRole("button", { name: /^Restore the / }))[0]);
  fireEvent.click(await screen.findByRole("button", { name: "Replace my data" }));
}

test("after a restore, the backup settings and the new safety copy load once the key is back", async () => {
  lockOnRestore({ state: "unlocked", keyringSaved: true, recoveryCodesLeft: 8 });
  await restoreFirstBackup();
  expect(await screen.findByText("Backup restored")).toBeTruthy();
  expect(await screen.findByRole("button", { name: "Restore the safety copy from Nov 15, 2026 at 14:10" })).toBeTruthy();
  await settle();
  expect(screen.getByLabelText("Automatic backups to keep")).toBeTruthy();
  expect(screen.queryByText("Couldn't load backup settings")).toBeNull();
  expect(screen.queryByText("Couldn't list backups")).toBeNull();
});

test("a restored backup that needs its master password opens the unlock screen", async () => {
  lockOnRestore({ state: "locked", reason: "keyMissing", canUndoRestore: true });
  await restoreFirstBackup();
  expect(await screen.findByRole("heading", { level: 1, name: "Unlock Zeni" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Undo restore" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Backups" })).toBeNull();
});

test("unlocking after a restore shows no leftover backup errors while the card reloads", async () => {
  lockOnRestore({ state: "locked", reason: "keyMissing", canUndoRestore: true });
  await restoreFirstBackup();
  fireEvent.change(await screen.findByLabelText("Master password"), { target: { value: FAKE_MASTER_PASSWORD } });
  await settle();
  const releases = [backend.hold("backup_settings"), backend.hold("list_backups")];
  fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
  expect(await screen.findByRole("heading", { name: "Backups" })).toBeTruthy();
  await settle();
  expect(screen.queryByText("Unlock Zeni first.")).toBeNull();
  for (const release of releases) release();
  expect(await screen.findByRole("button", { name: "Restore the safety copy from Nov 15, 2026 at 14:10" })).toBeTruthy();
});
