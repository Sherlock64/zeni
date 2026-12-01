import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useSecurityStatus } from "@/hooks/use-security-status";
import { FAKE_MASTER_PASSWORD } from "@/lib/fake-backend";
import { SECURITY_STATUS_KEY } from "@/lib/query-keys";
import { recoveryCodeValid, UnlockPage } from "@/pages/unlock";
import { backend, deferred, never, settle } from "@/test-setup";
import type { LockReason } from "@/types/bindings/LockReason";

// What the shell's gate sees; it swaps this page for the app once this reads unlocked.
function Gate() {
  return <output aria-label="Gate">{useSecurityStatus().data?.state}</output>;
}

function renderPage(reason: LockReason = "keyringLocked", canUndoRestore = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // The page reads the status the shell already fetched.
  const status = { state: "locked", reason, canUndoRestore } as const;
  client.setQueryData(SECURITY_STATUS_KEY, status);
  backend.set("security_status", status);
  render(
    <QueryClientProvider client={client}>
      <Gate />
      <UnlockPage />
    </QueryClientProvider>,
  );
}
const gate = () => screen.getByRole("status", { name: "Gate", hidden: true }).textContent;
// The page's own status line, apart from the gate.
const pageStatus = () => screen.getAllByRole("status").find((element) => element.getAttribute("aria-label") !== "Gate")!;

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const errorOf = (label: string) => {
  const ids = screen.getByLabelText(label).getAttribute("aria-describedby") ?? "";
  return ids.split(" ").map((id) => document.getElementById(id)?.textContent).join(" ");
};

test.each([
  ["keyringLocked", "Your system keyring is locked"],
  ["keyringUnavailable", "Zeni couldn't reach your system keyring."],
  ["keyMissing", "Zeni's key isn't in your system keyring."],
] as const)("explains the %s reason", (reason, text) => {
  renderPage(reason);
  expect(screen.getByText(new RegExp(text))).toBeTruthy();
});

test("normalizes recovery codes like the backend", () => {
  expect(recoveryCodeValid("7k3qd-m9x2a-pz4tb-hn6we")).toBe(true);
  expect(recoveryCodeValid("7K3QD M9X2A PZ4TB HN6WE")).toBe(true);
  expect(recoveryCodeValid("7K3QD-M9X2A-PZ4TB-HN6WU")).toBe(false);
  expect(recoveryCodeValid("7K3QD-M9X2A-PZ4TB-HN6W")).toBe(false);
});

test("asks for a password before unlocking", async () => {
  renderPage();
  fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
  expect(errorOf("Master password")).toBe("Enter your master password.");
  expect(screen.getByRole("alert").textContent).toBe("Enter your master password.");
  await settle();
  expect(gate()).toBe("locked");
});

test("shows a wrong password inline and returns focus to the field", async () => {
  renderPage();
  type("Master password", "not my password");
  const button = screen.getByRole("button", { name: "Unlock" });
  button.focus();
  fireEvent.click(button);
  await waitFor(() => expect(errorOf("Master password")).toBe("That master password is incorrect."));
  expect(document.activeElement).toBe(screen.getByLabelText("Master password"));
  // Shown inline, not in a CommandErrorAlert, and announced because focus may not move.
  expect(screen.getByRole("alert").textContent).toBe("That master password is incorrect.");
  expect(gate()).toBe("locked");
});

test("the right password unlocks", async () => {
  renderPage();
  type("Master password", FAKE_MASTER_PASSWORD);
  fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
  await waitFor(() => expect(gate()).toBe("unlocked"));
});

test("recovers with a code and a new password", async () => {
  renderPage();
  fireEvent.click(screen.getByRole("button", { name: "Use a recovery code" }));
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Use a recovery code" }));

  fireEvent.click(screen.getByRole("button", { name: "Set password and unlock" }));
  expect(errorOf("Recovery code")).toMatch("Enter a 20-character code");
  expect(errorOf("New master password")).toMatch("Use at least 12 characters.");

  // Well formed, but not one of this vault's codes.
  type("Recovery code", "7k3qd-m9x2a-pz4tb-hn6wa");
  type("New master password", "a brand new password");
  type("Confirm new master password", "a brand new password");
  fireEvent.click(screen.getByRole("button", { name: "Set password and unlock" }));
  await waitFor(() => expect(errorOf("Recovery code")).toBe("That recovery code isn't valid or was already used."));
  expect(document.activeElement).toBe(screen.getByLabelText("Recovery code"));
  expect(gate()).toBe("locked");

  type("Recovery code", "7k3qd-m9x2a-pz4tb-hn6we");
  fireEvent.click(screen.getByRole("button", { name: "Set password and unlock" }));
  await waitFor(() => expect(gate()).toBe("unlocked"));
  // The new password is the one that unlocks from now on.
  await expect(backend.handle("unlock", { request: { masterPassword: "a brand new password" } })).resolves.toBeNull();
});

test("erases only after confirming in the dialog", async () => {
  backend.failOnce("reset_security", { kind: "Locked", message: "Unlock Zeni first." });
  renderPage();
  fireEvent.click(screen.getByRole("button", { name: "Can't unlock?" }));
  const dialog = await screen.findByRole("alertdialog", { name: "Erase and set up again?" });
  expect(within(dialog).getByText(/Nobody can recover them/)).toBeTruthy();

  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await settle();
  expect(gate()).toBe("locked");

  fireEvent.click(screen.getByRole("button", { name: "Can't unlock?" }));
  const again = await screen.findByRole("alertdialog");
  fireEvent.click(within(again).getByRole("button", { name: "Erase and set up again" }));
  expect(await within(again).findByText("Couldn't erase")).toBeTruthy();

  expect(gate()).toBe("locked");

  fireEvent.click(within(again).getByRole("button", { name: "Erase and set up again" }));
  await waitFor(() => expect(gate()).toBe("needsSetup"));
});

// The busy button keeps focus (aria-disabled, not disabled) and stays busy on a repeat press.
async function expectBusy(name: string) {
  const button = await screen.findByRole("button", { name });
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(button.hasAttribute("disabled")).toBe(false);
  fireEvent.click(button);
  expect(screen.getByRole("button", { name })).toBe(button);
}

test("marks Unlock busy and ignores repeat presses", async () => {
  backend.on("unlock", never);
  renderPage();
  type("Master password", "correct horse battery");
  fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
  await expectBusy("Unlocking…");
});

test("marks recovery busy and ignores repeat presses", async () => {
  backend.on("recover", never);
  renderPage();
  fireEvent.click(screen.getByRole("button", { name: "Use a recovery code" }));
  type("Recovery code", "7k3qd-m9x2a-pz4tb-hn6we");
  type("New master password", "a brand new password");
  type("Confirm new master password", "a brand new password");
  fireEvent.click(screen.getByRole("button", { name: "Set password and unlock" }));
  await expectBusy("Unlocking…");
});

test("marks Erase busy and ignores repeat presses", async () => {
  backend.on("reset_security", never);
  renderPage();
  fireEvent.click(screen.getByRole("button", { name: "Can't unlock?" }));
  const dialog = await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Erase and set up again" }));
  await expectBusy("Erasing…");
});

test("offers Undo restore only after a restore, and says which password to use", () => {
  renderPage("keyMissing");
  expect(screen.queryByRole("button", { name: "Undo restore" })).toBeNull();
  expect(screen.getByText(/Enter your master password to unlock\./)).toBeTruthy();
  cleanup();
  renderPage("keyMissing", true);
  expect(screen.getByRole("button", { name: "Undo restore" })).toBeTruthy();
  expect(screen.getByText(/enter the master password you used when that backup was made, use a recovery code from then, or undo the restore\./)).toBeTruthy();
});

test("in recovery mode after a restore, asks for a code from that backup's time", () => {
  renderPage("keyMissing");
  fireEvent.click(screen.getByRole("button", { name: "Use a recovery code" }));
  expect(screen.queryByText(/Use a recovery code that was valid when this backup was made\./)).toBeNull();
  cleanup();
  renderPage("keyMissing", true);
  fireEvent.click(screen.getByRole("button", { name: "Use a recovery code" }));
  expect(screen.getByText(/Use a recovery code that was valid when this backup was made\./)).toBeTruthy();
});

test("undoes a restore, re-reads every query, ignores repeat presses, confirms it and focuses the heading", async () => {
  const undone = deferred<null>();
  backend.on("undo_restore", () => undone.promise);
  renderPage("keyMissing", true);
  fireEvent.click(screen.getByRole("button", { name: "Undo restore" }));
  const busy = await screen.findByRole("button", { name: "Undoing…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(busy);
  expect(screen.getByRole("button", { name: "Undoing…" })).toBe(busy);
  expect(pageStatus().textContent).toBe("");
  // Zeni stays locked, now with nothing to undo.
  backend.set("security_status", { state: "locked", reason: "keyMissing", canUndoRestore: false });
  undone.resolve(null);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Unlock Zeni" })));
  expect(pageStatus().textContent).toBe("Restore undone. Your previous data is back.");
  expect(screen.queryByRole("button", { name: /Undo/ })).toBeNull();
});

test("shows a failed undo with what to do next", async () => {
  backend.fail("undo_restore", { kind: "Backup", message: "That backup isn't readable. The restored data is still in place." });
  renderPage("keyMissing", true);
  fireEvent.click(screen.getByRole("button", { name: "Undo restore" }));
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("That backup isn't readable. The restored data is still in place.")).toBeTruthy();
  expect(
    within(alert).getByText(
      "Try again, or unlock and restore a safety copy from Settings. The backup folder keeps every safety copy.",
    ),
  ).toBeTruthy();
  expect(pageStatus().textContent).toBe("");
});

test("lets a failed undo be tried again", async () => {
  backend
    .fail("undo_restore", { kind: "Backup", message: "Still not readable." })
    .failOnce("undo_restore", { kind: "Backup", message: "That backup isn't readable. The restored data is still in place." });
  renderPage("keyMissing", true);
  const button = screen.getByRole("button", { name: "Undo restore" });
  fireEvent.click(button);
  await screen.findByText("That backup isn't readable. The restored data is still in place.");
  fireEvent.click(screen.getByRole("button", { name: "Undo restore" }));
  expect(await screen.findByText("Still not readable.")).toBeTruthy();
  // The same button stays, so focus stays on it.
  expect(screen.getByRole("button", { name: "Undo restore" })).toBe(button);
});
