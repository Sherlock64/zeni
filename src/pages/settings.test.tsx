import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { SettingsPage } from "@/pages/settings";
import { FAKE_MASTER_PASSWORD } from "@/lib/fake-backend";
import { backend, deferred, never, renderWithClient, settle } from "@/test-setup";
import type { NicknameSettings } from "@/types/bindings/NicknameSettings";

// The layouts, backup, Ollama and About cards have their own tests and status regions.
vi.mock("@/components/csv-layouts-card", () => ({ CsvLayoutsCard: () => null }));
vi.mock("@/components/backup-card", () => ({ BackupCard: () => null }));
vi.mock("@/components/ollama-card", () => ({ OllamaCard: () => null }));
vi.mock("@/components/about-card", async (actual) => ({ ...(await actual<object>()), AboutCard: () => null }));
const staleDays = () => (backend.get("nickname_settings") as NicknameSettings).staleDays;

const invokeError = { kind: "Invoke", message: "not running in Tauri" } as const;
const invokeHint = "The request never reached Zeni's backend. Restart Zeni and try again.";

const renderPage = () => renderWithClient(<SettingsPage />);

const valueOf = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling?.textContent;

test("shows no Error handling card", async () => {
  renderPage();

  expect(await screen.findByRole("heading", { name: "Security" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Error handling" })).toBeNull();
});

const codes = ["AAAAA-AAAAA-AAAAA-AAAAA", "BBBBB-BBBBB-BBBBB-BBBBB"];
const security = (keyringSaved: boolean, recoveryCodesLeft: number) =>
  backend.set("security_status", { state: "unlocked", keyringSaved, recoveryCodesLeft });

test("shows that the key is in the keyring and how many recovery codes are left", async () => {
  renderPage();
  expect(await screen.findByText("Key saved in your system keyring")).toBeTruthy();
  expect(valueOf("Recovery codes left")).toBe("8");
  expect(screen.queryByText(/recovery codes? left$/)).toBeNull();
});

test("says Zeni asks for the master password when the key isn't in the keyring", async () => {
  security(false, 8);
  renderPage();
  expect(await screen.findByText(/Not in your keyring — Zeni asks for your master password/)).toBeTruthy();
});

test.each([
  [2, "Only 2 recovery codes left"],
  [1, "Only 1 recovery code left"],
  [0, "No recovery codes left"],
])("warns when %i recovery codes are left", async (left, title) => {
  security(true, left);
  renderPage();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText(title)).toBeTruthy();
  expect(valueOf("Recovery codes left")).toBe(String(left));
});

async function openRegenerate() {
  renderPage();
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
  // Focus was already in the field, so the error is announced as an alert.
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
  renderPage();
  const field = (await staleField()) as HTMLInputElement;
  expect(field.value).toBe("90");
  fireEvent.change(field, { target: { value: "30" } });
  fireEvent.click(nicknamesCard().getByRole("button", { name: "Save" }));
  expect(await nicknamesCard().findByText("Saved.")).toBeTruthy();
  expect(field.value).toBe("30");
  expect(staleDays()).toBe(30);
});

test.each(["0", "3651", "1.5", ""])("rejects %j inline without saving", async (value) => {
  renderPage();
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
  renderPage();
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
  renderPage();
  await staleField();
  fireEvent.click(nicknamesCard().getByRole("button", { name: "Save" }));
  const busy = await nicknamesCard().findByRole("button", { name: "Saving…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(busy);
  expect(nicknamesCard().getByRole("button", { name: "Saving…" })).toBe(busy);
});

test.each(["1", "3650"])("saves the boundary value %s", async (value) => {
  renderPage();
  fireEvent.change(await staleField(), { target: { value } });
  fireEvent.click(nicknamesCard().getByRole("button", { name: "Save" }));
  expect(await nicknamesCard().findByText("Saved.")).toBeTruthy();
  expect(staleDays()).toBe(Number(value));
});

test("shows no stale days field or Save while the setting loads", async () => {
  backend.on("nickname_settings", never);
  renderPage();
  await screen.findByRole("heading", { name: "Nicknames" });
  expect(screen.queryByLabelText("Flag nicknames as stale after (days)")).toBeNull();
  expect(nicknamesCard().getByRole("status").textContent).toBe("Loading nickname settings…");
  expect(nicknamesCard().queryByRole("button", { name: "Save" })).toBeNull();
});

test("shows an error when the stale days setting can't load, retries once while busy, then focuses the card", async () => {
  const retried = deferred<NicknameSettings>();
  backend.on("nickname_settings", () => retried.promise).failOnce("nickname_settings", invokeError);
  renderPage();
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
  renderPage();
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
