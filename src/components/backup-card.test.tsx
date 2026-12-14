import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { BackupCard } from "@/components/backup-card";
import type { BackupFile } from "@/types/bindings/BackupFile";
import { backend, deferred, never, renderWithClient, settle } from "@/test-setup";
import type { BackupSettings } from "@/types/bindings/BackupSettings";

const settings = { folder: "/data/backups", isDefaultFolder: true, keepAutomatic: 14, dailyWarning: null };
const daily: BackupFile = {
  fileName: "zeni-20261115-090012-daily.zip",
  path: "/data/backups/zeni-20261115-090012-daily.zip",
  kind: "daily",
  createdAt: "2026-11-15 09:00:12",
  sizeBytes: 1843200,
};
const manual: BackupFile = {
  ...daily,
  fileName: "zeni-20261114-183045-manual.zip",
  path: "/data/backups/zeni-20261114-183045-manual.zip",
  kind: "manual",
  createdAt: "2026-11-14 18:30:45",
};
const preRevert: BackupFile = {
  ...daily,
  fileName: "zeni-20261113-120000-pre-revert.db",
  path: "/data/backups/zeni-20261113-120000-pre-revert.db",
  kind: "preRevert",
  createdAt: "2026-11-13 12:00:00",
};

beforeEach(() => backend.set("backup_settings", settings).set("list_backups", [daily, manual]));
const renderCard = () => renderWithClient(<BackupCard />);
const dataRows = () => screen.getAllByRole("row").slice(1);

const liveStatus = () => screen.getAllByRole("status")[0];

test("lists backups with date, kind and size, and the folder in use", async () => {
  backend.set("list_backups", [daily, manual, preRevert, { ...preRevert, fileName: "zeni-20261112-080000-pre-update.db", kind: "preUpdate", createdAt: "2026-11-12 08:00:00" }]);
  renderCard();
  expect(liveStatus().textContent).toBe("Loading backups…");
  const rows = await screen.findAllByRole("row");
  expect(rows.slice(1).map((row) => [...row.querySelectorAll("td")].slice(0, 3).map((cell) => cell.textContent))).toEqual([
    ["Nov 15, 2026 at 09:00", "Daily", "1.8 MB"],
    ["Nov 14, 2026 at 18:30", "Manual", "1.8 MB"],
    ["Nov 13, 2026 at 12:00", "Before revert", "1.8 MB"],
    ["Nov 12, 2026 at 08:00", "Before update", "1.8 MB"],
  ]);
  expect(screen.getByText("/data/backups")).toBeTruthy();
  expect(screen.getByText("(default)")).toBeTruthy();
  expect(screen.queryByText(/automatic backup didn't work/)).toBeNull();
});

test("shows an empty list", async () => {
  backend.set("list_backups", []);
  renderCard();
  expect(await screen.findByText("No backups in this folder yet")).toBeTruthy();
});

test("retries the list, keeping the error and button up and ignoring repeat presses, then focuses the heading", async () => {
  const retried = deferred<BackupFile[]>();
  backend.on("list_backups", () => retried.promise).failOnce("list_backups", { kind: "Backup", message: "Folder missing." });
  renderCard();
  const retry = await screen.findByRole("button", { name: "Try again" });
  retry.focus();
  fireEvent.click(retry);
  await waitFor(() => expect(retry.getAttribute("aria-disabled")).toBe("true"));
  expect(retry.textContent).toBe("Trying again…");
  expect(document.activeElement).toBe(retry);
  expect(screen.getByText("Folder missing.")).toBeTruthy();
  expect(liveStatus().textContent).toBe("Retrying…");
  fireEvent.click(retry);
  expect(retry.textContent).toBe("Trying again…");
  retried.resolve([daily]);
  expect(await screen.findByText("Daily")).toBeTruthy();
  expect(screen.queryByText("Folder missing.")).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Backups" })));
});

test("keeps the list's Try again button focused when the retry fails again", async () => {
  backend.fail("list_backups", { kind: "Backup", message: "Still missing." }).failOnce("list_backups", { kind: "Backup", message: "Folder missing." });
  renderCard();
  const retry = await screen.findByRole("button", { name: "Try again" });
  retry.focus();
  fireEvent.click(retry);
  expect(await screen.findByText("Still missing.")).toBeTruthy();
  await waitFor(() => expect(retry.getAttribute("aria-disabled")).toBe("false"));
  expect(retry.textContent).toBe("Try again");
  expect(document.activeElement).toBe(retry);
});

test("warns when today's daily backup failed", async () => {
  backend.set("backup_settings", { ...settings, dailyWarning: "The folder doesn't exist." });
  renderCard();
  expect(await screen.findByText("Today's automatic backup didn't work")).toBeTruthy();
  expect(screen.getByText(/The folder doesn't exist\./)).toBeTruthy();
});

test("backs up now, shows the path and refreshes the list, ignoring repeat presses", async () => {
  backend.set("back_up_now", { ...manual, fileName: "zeni-20261115-140322-manual.zip", path: "/data/backups/zeni-20261115-140322-manual.zip", createdAt: "2026-11-15 14:03:22" });
  const release = backend.hold("back_up_now");
  renderCard();
  await screen.findByText("Daily");
  const button = screen.getByRole("button", { name: "Back up now" });
  fireEvent.click(button);
  const busy = await screen.findByRole("button", { name: "Backing up…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(busy);
  release();
  expect(await screen.findByText("/data/backups/zeni-20261115-140322-manual.zip")).toBeTruthy();
  expect(screen.getByText("Backup saved")).toBeTruthy();
  await waitFor(() => expect(dataRows()).toHaveLength(3));
  expect(dataRows()[0].textContent).toContain("Nov 15, 2026 at 14:03");
});

test("shows a failed backup", async () => {
  backend.fail("back_up_now", { kind: "Backup", message: "The folder isn't writable." });
  renderCard();
  fireEvent.click(screen.getByRole("button", { name: "Back up now" }));
  expect(within(await screen.findByRole("alert")).getByText("Couldn't back up")).toBeTruthy();
});

test("changes the folder, and keeps it when the picker is cancelled", async () => {
  backend.set("choose_backup_folder", null);
  renderCard();
  const button = await screen.findByRole("button", { name: "Change folder…" });
  fireEvent.click(button);
  await settle();
  expect(screen.getByText("/data/backups")).toBeTruthy();
  await waitFor(() => expect(button.getAttribute("aria-disabled")).toBe("false"));
  backend.set("choose_backup_folder", { ...settings, folder: "/media/usb", isDefaultFolder: false });
  fireEvent.click(button);
  expect(await screen.findByText("/media/usb")).toBeTruthy();
  expect(screen.queryByText("(default)")).toBeNull();
});

test("ignores repeat presses while choosing a folder", async () => {
  backend.on("choose_backup_folder", never);
  renderCard();
  fireEvent.click(await screen.findByRole("button", { name: "Change folder…" }));
  const busy = await screen.findByRole("button", { name: "Choosing…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(busy);
  expect(screen.getByRole("button", { name: "Choosing…" })).toBe(busy);
});

test("saves how many automatic backups to keep, and shows a range error on the field", async () => {
  backend.failOnce("set_backup_retention", { kind: "Validation", message: "Keep between 1 and 365 automatic backups." });
  renderCard();
  const input = (await screen.findByLabelText("Automatic backups to keep")) as HTMLInputElement;
  expect(input.value).toBe("14");
  fireEvent.change(input, { target: { value: "0" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Keep between 1 and 365 automatic backups.");
  fireEvent.change(input, { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("Saved.")).toBeTruthy();
  expect(input.value).toBe("3");
  expect((backend.get("backup_settings") as BackupSettings).keepAutomatic).toBe(3);
  fireEvent.change(input, { target: { value: "4" } });
  expect(screen.queryByText("Saved.")).toBeNull();
});

test("ignores repeat presses while saving the setting", async () => {
  backend.on("set_backup_retention", never);
  renderCard();
  fireEvent.change(await screen.findByLabelText("Automatic backups to keep"), { target: { value: "7" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  const busy = await screen.findByRole("button", { name: "Saving…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(busy);
  expect(screen.getByRole("button", { name: "Saving…" })).toBe(busy);
});

test("confirms a restore naming the date, restores that backup, then re-reads the list", async () => {
  const release = backend.hold("restore_backup");
  renderCard();
  const opener = await screen.findByRole("button", { name: "Restore the manual backup from Nov 14, 2026 at 18:30" });
  fireEvent.click(opener);
  const dialog = screen.getByRole("alertdialog");
  expect(within(dialog).getByRole("heading", { name: "Restore the backup from Nov 14, 2026 at 18:30?" })).toBeTruthy();
  expect(within(dialog).getByText("Your current data will be replaced. A safety copy is kept first.")).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: "Replace my data" }));
  const busy = await within(dialog).findByRole("button", { name: "Restoring…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(busy);
  expect(within(dialog).getByRole("button", { name: "Cancel" }).getAttribute("aria-disabled")).toBe("true");
  release();
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(backend.get("restored")).toEqual({ kind: "backup", fileName: manual.fileName });
  await waitFor(() => expect(dataRows()[0].textContent).toContain("Safety copy"));
  await waitFor(() => expect(document.activeElement).toBe(opener));
  const restored =
    "Restored the backup from Nov 14, 2026 at 18:30. Your previous data is in the newest safety copy below; restore it to undo.";
  expect(liveStatus().textContent).toBe(restored);
  expect(screen.getByText("Backup restored")).toBeTruthy();
});

test("keeps the dialog open to show a failed restore", async () => {
  backend.fail("restore_backup", { kind: "Backup", message: "That file isn't a Zeni backup. Your current data wasn't changed." });
  renderCard();
  fireEvent.click(await screen.findByRole("button", { name: "Restore the daily backup from Nov 15, 2026 at 09:00" }));
  fireEvent.click(screen.getByRole("button", { name: "Replace my data" }));
  const dialog = screen.getByRole("alertdialog");
  const alert = await within(dialog).findByRole("alert");
  expect(within(alert).getByText("That file isn't a Zeni backup. Your current data wasn't changed.")).toBeTruthy();
  expect(within(alert).getByText("Choose another backup, or check the backup folder.")).toBeTruthy();
});

test("shows the backend's message when putting the data back failed too", async () => {
  const message = "Couldn't open the restored backup: Permission denied (os error 13). Putting your data back failed too, so your data is in the safety copy zeni-20261102-101500-safety.db in the backup folder.";
  backend.fail("restore_backup", { kind: "Backup", message });
  renderCard();
  fireEvent.click(await screen.findByRole("button", { name: "Restore the daily backup from Nov 15, 2026 at 09:00" }));
  fireEvent.click(screen.getByRole("button", { name: "Replace my data" }));
  const alert = await within(screen.getByRole("alertdialog")).findByRole("alert");
  expect(within(alert).getByText(message)).toBeTruthy();
  expect(within(alert).queryByText(/wasn't changed/)).toBeNull();
});

test("restores a picked file, and does nothing when the picker is cancelled", async () => {
  const picked: BackupFile = { ...daily, fileName: "copy.db", path: "/home/sam/copy.db", kind: "other", createdAt: "2026-10-30 21:12:05" };
  backend.set("pick_restore_file", null);
  renderCard();
  const button = screen.getByRole("button", { name: "Restore from file…" });
  fireEvent.click(button);
  await settle();
  await waitFor(() => expect(button.getAttribute("aria-disabled")).toBe("false"));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  backend.set("pick_restore_file", picked);
  fireEvent.click(button);
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByRole("heading", { name: "Restore the backup from Oct 30, 2026 at 21:12?" })).toBeTruthy();
  const description = document.getElementById(dialog.getAttribute("aria-describedby") ?? "");
  expect(description?.textContent).toBe("Zeni will restore copy.db. Your current data will be replaced. A safety copy is kept first.");
  const path = within(dialog).getByText("/home/sam/copy.db");
  expect(description?.contains(path)).toBe(false);
  fireEvent.click(within(dialog).getByRole("button", { name: "Replace my data" }));
  await waitFor(() => expect(backend.get("restored")).toEqual({ kind: "pickedFile" }));
});

test("ignores repeat presses while picking a file", async () => {
  backend.on("pick_restore_file", never);
  renderCard();
  fireEvent.click(screen.getByRole("button", { name: "Restore from file…" }));
  const busy = await screen.findByRole("button", { name: "Choosing…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(busy);
  expect(screen.getByRole("button", { name: "Choosing…" })).toBe(busy);
});

const failure = { kind: "Backup", message: "The backup folder isn't writable." } as const;

test("shows a settings load error without the folder or keep field", async () => {
  backend.fail("backup_settings", failure);
  renderCard();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't load backup settings")).toBeTruthy();
  expect(within(alert).getByText(failure.message)).toBeTruthy();
  expect(
    within(alert).getByText("Zeni couldn't read its settings just now. Try again; if it keeps failing, restart Zeni."),
  ).toBeTruthy();
  expect(screen.queryByText("Folder")).toBeNull();
  expect(screen.queryByLabelText("Automatic backups to keep")).toBeNull();
});

test("shows a failed folder change", async () => {
  backend.fail("choose_backup_folder", failure);
  renderCard();
  fireEvent.click(await screen.findByRole("button", { name: "Change folder…" }));
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't change the backup folder")).toBeTruthy();
  expect(within(alert).getByText(failure.message)).toBeTruthy();
});

test("shows a failed retention save that isn't a range error", async () => {
  backend.fail("set_backup_retention", failure);
  renderCard();
  fireEvent.change(await screen.findByLabelText("Automatic backups to keep"), { target: { value: "7" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't save the setting")).toBeTruthy();
  expect(within(alert).getByText(failure.message)).toBeTruthy();
});

test("shows a failed file pick", async () => {
  backend.fail("pick_restore_file", failure);
  renderCard();
  fireEvent.click(screen.getByRole("button", { name: "Restore from file…" }));
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't open the file")).toBeTruthy();
  expect(within(alert).getByText(failure.message)).toBeTruthy();
});

test("names each restore button with the backup's kind and date", async () => {
  const at = (kind: BackupFile["kind"], minute: string): BackupFile => ({
    ...daily,
    kind,
    fileName: `${kind}.db`,
    createdAt: `2026-11-15 09:${minute}:00`,
  });
  backend.set("list_backups", [
    at("manual", "01"),
    at("daily", "02"),
    at("preRevert", "03"),
    at("safety", "04"),
    at("other", "05"),
    at("preUpdate", "06"),
  ]);
  renderCard();
  await screen.findAllByRole("row");
  const names = screen.getAllByRole("button", { name: /^Restore the / }).map((button) => button.getAttribute("aria-label"));
  expect(names).toEqual([
    "Restore the manual backup from Nov 15, 2026 at 09:01",
    "Restore the daily backup from Nov 15, 2026 at 09:02",
    "Restore the before-revert backup from Nov 15, 2026 at 09:03",
    "Restore the safety copy from Nov 15, 2026 at 09:04",
    "Restore the backup from Nov 15, 2026 at 09:05",
    "Restore the before-update backup from Nov 15, 2026 at 09:06",
  ]);
});

test("retries loading the settings, ignoring repeat presses, and moves focus to the heading", async () => {
  const retried = deferred<BackupSettings>();
  backend.on("backup_settings", () => retried.promise).failOnce("backup_settings", failure);
  renderCard();
  const retry = await screen.findByRole("button", { name: "Try again" });
  retry.focus();
  fireEvent.click(retry);
  await waitFor(() => expect(retry.getAttribute("aria-disabled")).toBe("true"));
  expect(retry.textContent).toBe("Trying again…");
  expect(document.activeElement).toBe(retry);
  expect(screen.getByText("Couldn't load backup settings")).toBeTruthy();
  expect(liveStatus().textContent).toBe("Retrying…");
  fireEvent.click(retry);
  expect(retry.textContent).toBe("Trying again…");
  retried.resolve(settings);
  expect(await screen.findByLabelText("Automatic backups to keep")).toBeTruthy();
  expect(screen.queryByText("Couldn't load backup settings")).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Backups" })));
});

test("keeps the Try again button focused when the settings retry fails again", async () => {
  backend.fail("backup_settings", { kind: "Backup", message: "Still missing." }).failOnce("backup_settings", failure);
  renderCard();
  const retry = await screen.findByRole("button", { name: "Try again" });
  retry.focus();
  fireEvent.click(retry);
  expect(await screen.findByText("Still missing.")).toBeTruthy();
  await waitFor(() => expect(retry.getAttribute("aria-disabled")).toBe("false"));
  expect(screen.getByRole("button", { name: "Try again" })).toBe(retry);
  expect(document.activeElement).toBe(retry);
  expect(liveStatus().textContent).toBe("");
});

test("clears the last action's message when another action in the card starts", async () => {
  backend.set("choose_backup_folder", { ...settings, folder: "/media/usb", isDefaultFolder: false });
  backend.on("pick_restore_file", never);
  renderCard();

  fireEvent.click(await screen.findByRole("button", { name: "Change folder…" }));
  await waitFor(() => expect(liveStatus().textContent).toBe("Backup folder changed."));
  fireEvent.click(screen.getByRole("button", { name: "Back up now" }));
  await waitFor(() => expect(liveStatus().textContent).toBe(""));
  expect(await screen.findByText("Backup saved")).toBeTruthy();

  fireEvent.change(screen.getByLabelText("Automatic backups to keep"), { target: { value: "7" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByText("Backup saved")).toBeNull());
  expect(await screen.findByText("Saved.")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Restore from file…" }));
  await waitFor(() => expect(screen.queryByText("Saved.")).toBeNull());
});

test("clears a restore's message when another action starts", async () => {
  backend.on("back_up_now", never);
  renderCard();
  fireEvent.click(await screen.findByRole("button", { name: "Restore the daily backup from Nov 15, 2026 at 09:00" }));
  fireEvent.click(screen.getByRole("button", { name: "Replace my data" }));
  expect(await screen.findByText("Backup restored")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Back up now" }));
  await waitFor(() => expect(screen.queryByText("Backup restored")).toBeNull());
  expect(liveStatus().textContent).toBe("");
});

test("shows a backup taken before an account delete, and says pruning counts it", async () => {
  backend.set("list_backups", [
    { ...daily, fileName: "zeni-20261115-090012-pre-delete.db", path: "/data/backups/zeni-20261115-090012-pre-delete.db", kind: "preDelete" },
  ]);
  renderCard();
  expect(await screen.findByRole("cell", { name: "Before account delete" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Restore the before-account-delete backup from Nov 15, 2026 at 09:00" })).toBeTruthy();
  expect(screen.getByText(/Copies of your Zeni data/).textContent).toMatch(/before-account-delete backups are deleted/);
});

test("shows the retention hint as just the range", async () => {
  renderCard();
  expect(hintText(await screen.findByLabelText("Automatic backups to keep"))).toBe("1 to 365");
});

test("puts Restore from file… on the Restore heading row, above the list", async () => {
  renderCard();
  const table = await screen.findByRole("table");
  const row = sharedAncestor(screen.getByRole("heading", { name: "Restore" }), screen.getByRole("button", { name: "Restore from file…" }));
  expect(row?.contains(table)).toBe(false);
});

test("puts Back up now on the row with the retention field and Save", async () => {
  renderCard();
  const input = await screen.findByLabelText("Automatic backups to keep");
  const row = sharedAncestor(input, screen.getByRole("button", { name: "Back up now" }));
  expect(row?.contains(screen.getByRole("button", { name: "Save" }))).toBe(true);
  expect(row?.contains(screen.getByText("Folder"))).toBe(false);
  expect(row?.contains(screen.getByRole("table"))).toBe(false);
});

test("lays out the retention label, field, Save and hint on one row", async () => {
  renderCard();
  const input = await screen.findByLabelText("Automatic backups to keep");
  const parts = [
    screen.getByText("Automatic backups to keep"),
    input,
    screen.getByRole("button", { name: "Save" }),
    screen.getByText("1 to 365"),
  ];
  const row = parts.reduce<Element>((ancestor, part) => sharedAncestor(ancestor, part)!, input);
  expect(row.classList.contains("flex")).toBe(true);
  const stacked = parts.flatMap((part) => {
    const found = [];
    for (let node = part.parentElement; node && row.contains(node); node = node.parentElement)
      if (node.classList.contains("flex-col")) found.push(`${part.textContent || part.tagName} is stacked`);
    return found;
  });
  expect(stacked).toEqual([]);
});

function hintText(input: HTMLElement) {
  return (input.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent)
    .join(" ");
}

function sharedAncestor(a: Element, b: Element) {
  let node: Element | null = a;
  while (node && !node.contains(b)) node = node.parentElement;
  return node;
}

test("the title has an info icon and keeps its heading name", async () => {
  renderCard();
  expect(await screen.findByRole("button", { name: "About Backups" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Backups", level: 2 })).toBeTruthy();
});
