import { addAccount, attachFiles, deleteCategory, listAttachments, openAttachment, readAttachment, removeAttachment, listAccounts, listCategories, listNicknames, listTransactionLines, listTransactions, recover, saveNicknameRule, saveTransactionLines, securityStatus, unlock } from "@/lib/commands";
import { FAKE_MASTER_PASSWORD } from "@/lib/fake-backend";
import { backend } from "@/test-setup";
import type { TransactionPage } from "@/types/bindings/TransactionPage";

const rule = { mode: "contains", field: "description", pattern: "bakery" } as const;

test("a saved nickname rule shows up in the next list, sorted by name", async () => {
  await saveNicknameRule({ name: "Bakery", rule });
  const names = (await listNicknames()).map((n) => n.name);
  expect(names).toContain("Bakery");
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
});

test("a rule for an existing name, in any case, joins that nickname", async () => {
  await saveNicknameRule({ name: "corner coffee", rule });
  const coffee = (await listNicknames()).find((n) => n.name === "Corner Coffee")!;
  expect(coffee.rules.map((r) => r.pattern)).toEqual(["CORNER COFFEE ROASTERS", "bakery"]);
});

test("each test starts from the fixtures again", async () => {
  expect((await listNicknames()).some((n) => n.name === "Bakery")).toBe(false);
});

test("set replaces the state that writes change", async () => {
  backend.set("list_categories", [{ id: 7, name: "Pets", description: "", kind: "spending", sortOrder: 1, rowCount: 0, nicknameCount: 0 }]);
  await deleteCategory({ id: 7, replacementId: null });
  expect(await listCategories()).toEqual([]);
});

test("failOnce rejects once with the given error, then answers again", async () => {
  backend.set("security_status", { state: "locked", reason: "keyringLocked", canUndoRestore: false });
  backend.failOnce("unlock", { kind: "WrongPassword", message: "That master password is incorrect." });
  await expect(unlock({ masterPassword: "x" })).rejects.toEqual({ kind: "WrongPassword", message: "That master password is incorrect." });
  await unlock({ masterPassword: FAKE_MASTER_PASSWORD });
  expect((await securityStatus()).state).toBe("unlocked");
});

test("adding an account with saved numbers returns that account and adds nothing", async () => {
  const fields = { name: "Rainy day", kind: "savings", owner: "Alex", bankName: "Second Bank" } as const;
  const added = await addAccount({ ...fields, accountNumber: "98765432", routingNumber: "021000021" });
  const count = (await listAccounts()).length;
  expect(await addAccount({ ...fields, name: "Again", accountNumber: "9876 5432", routingNumber: "021 000 021" })).toEqual(added);
  expect(await listAccounts()).toHaveLength(count);
  const otherBank = await addAccount({ ...fields, name: "Other bank", accountNumber: "98765432", routingNumber: "011000015" });
  expect(otherBank.id).not.toBe(added.id);
});

test("an unknown command rejects as an IPC failure", async () => {
  await expect(backend.handle("no_such_command", undefined)).rejects.toMatchObject({ kind: "Invoke" });
});

test("unlock checks the master password, and a recovery code works once", async () => {
  await expect(unlock({ masterPassword: "wrong" })).rejects.toMatchObject({ kind: "WrongPassword" });
  const code = "7k3qd m9x2a pz4tb hn6we";
  await recover({ recoveryCode: code, newMasterPassword: "a brand new password" });
  expect(await securityStatus()).toEqual({ state: "unlocked", keyringSaved: true, recoveryCodesLeft: 7 });
  await expect(recover({ recoveryCode: code, newMasterPassword: "x" })).rejects.toMatchObject({ kind: "InvalidRecoveryCode" });
  await unlock({ masterPassword: "a brand new password" });
});

test("hold delays a command until released, then runs it as usual", async () => {
  const release = backend.hold("delete_category");
  let done = false;
  const deleting = deleteCategory({ id: 1, replacementId: null }).then(() => (done = true));
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(done).toBe(false);
  release();
  await deleting;
  expect((await listCategories()).some((c) => c.id === 1)).toBe(false);
});

test("link_transfer_rows refuses same account, same sign, linked and missing rows, else links the pair", async () => {
  const base = (backend.get("list_transactions") as TransactionPage).rows[0];
  const row = (id: number, accountId: number, amountCents: number, linkedAccount: string | null = null) => ({ ...base, id, accountId, amountCents, linkedAccount });
  const rows = [row(1, 1, -500), row(2, 1, 500), row(3, 2, -500), row(4, 2, 450), row(5, 2, 500, "Checking")];
  backend.set("list_transactions", { rows, total: rows.length }).set("list_transfer_links", []);
  const link = (outflowId: number, inflowId: number) => backend.handle("link_transfer_rows", { request: { outflowId, inflowId } });
  const refused = (message: string) => ({ kind: "Validation", message });

  await expect(link(1, 99)).rejects.toEqual(refused("That row no longer exists."));
  await expect(link(1, 2)).rejects.toEqual(refused("Pick rows from two different accounts."));
  await expect(link(1, 3)).rejects.toEqual(refused("Pick one sent and one received row."));
  await expect(link(4, 1)).rejects.toEqual(refused("Pick one sent and one received row."));
  await expect(link(1, 5)).rejects.toEqual(refused("One of these rows is already linked."));
  expect(backend.get("list_transfer_links")).toEqual([]);

  expect(await link(1, 4)).toBeNull();
  expect(backend.get("list_transfer_links")).toMatchObject([{ status: "linked", outflowId: 1, inflowId: 4 }]);
  await expect(link(1, 4)).rejects.toEqual(refused("One of these rows is already linked."));
});

test("list_transactions' description filter matches the nickname as well as the raw description", async () => {
  const base = (backend.get("list_transactions") as TransactionPage).rows[0];
  const rows = [{ ...base, id: 1, description: "ACH 5521", nickname: "Rent", memo: null }];
  backend.set("list_transactions", { rows, total: 1 });
  const found = async (description: string) =>
    (await listTransactions({ from: null, to: null, search: null, sort: "date", direction: "desc", page: 0, pageSize: 25, description })).rows.map((r) => r.id);

  expect(await found("rent")).toEqual([1]);
  expect(await found("ach")).toEqual([1]);
  expect(await found("mortgage")).toEqual([]);
});

test("the fake backend saves lines and shows them in the next list", async () => {
  const shown = async (id: number) =>
    (await listTransactions({ from: null, to: null, search: null, sort: "date", direction: "desc", page: 0, pageSize: 50 })).rows.find((r) => r.id === id)!;
  expect(await listTransactionLines({ transactionId: 101 })).toEqual([]);

  await saveTransactionLines({ transactionId: 101, lines: [{ name: "Milk", amount: "4.99", categoryId: 5 }, { name: "Coupon", amount: "$-1.00", categoryId: null }] });
  expect(await listTransactionLines({ transactionId: 101 })).toEqual([
    { name: "Milk", amountCents: 499, categoryId: 5 },
    { name: "Coupon", amountCents: -100, categoryId: null },
  ]);
  expect(await shown(101)).toMatchObject({ lineCount: 2, discrepancyCents: 1850 - 399, amountCents: -1850 });

  await saveTransactionLines({ transactionId: 101, lines: [{ name: "Only", amount: "30", categoryId: null }] });
  expect(await listTransactionLines({ transactionId: 101 })).toHaveLength(1);
  expect(await shown(101)).toMatchObject({ lineCount: 1, discrepancyCents: -1150 });

  await saveTransactionLines({ transactionId: 101, lines: [] });
  expect(await listTransactionLines({ transactionId: 101 })).toEqual([]);
  expect(await shown(101)).toMatchObject({ lineCount: 0, discrepancyCents: 0 });
});

test("the fake backend attaches and removes files and keeps the row's count", async () => {
  const count = async (id: number) =>
    (await listTransactions({ from: null, to: null, search: null, sort: "date", direction: "desc", page: 0, pageSize: 50 })).rows.find((r) => r.id === id)!.attachmentCount;
  expect(await count(102)).toBe(0);
  expect(await listAttachments({ transactionId: 102 })).toEqual([]);

  backend.set("attach_files", { attached: [{ id: 50, transactionId: 0, name: "a.png", kind: "image", sizeBytes: 10 }], refused: [{ name: "b.txt", reason: "No." }] });
  expect(await attachFiles({ transactionId: 102 })).toEqual({ attached: [{ id: 50, transactionId: 0, name: "a.png", kind: "image", sizeBytes: 10 }], refused: [{ name: "b.txt", reason: "No." }] });
  expect(await listAttachments({ transactionId: 102 })).toEqual([{ id: 50, transactionId: 102, name: "a.png", kind: "image", sizeBytes: 10 }]);
  expect(await count(102)).toBe(1);
  expect(await count(101)).toBe(2);

  expect((await readAttachment({ attachmentId: 50 })).byteLength).toBeGreaterThan(0);
  await expect(openAttachment({ attachmentId: 50 })).resolves.toBeNull();
  await removeAttachment({ attachmentId: 50 });
  expect(await listAttachments({ transactionId: 102 })).toEqual([]);
  expect(await count(102)).toBe(0);
});

test("attachment commands refuse a missing transaction and a missing attachment", async () => {
  await expect(attachFiles({ transactionId: 99999 })).rejects.toMatchObject({ kind: "NotFound" });
  for (const call of [removeAttachment, readAttachment, openAttachment]) {
    await expect(call({ attachmentId: 99999 })).rejects.toMatchObject({ kind: "NotFound" });
  }
});

test("saving lines refuses an unreadable amount by line, a linked row and a missing row", async () => {
  const line = (amount: string) => ({ name: "L", amount, categoryId: null });
  await expect(saveTransactionLines({ transactionId: 101, lines: [line("1"), line("abc")] })).rejects.toMatchObject({ kind: "Validation", message: expect.stringMatching(/^Line 2/) });
  expect(await listTransactionLines({ transactionId: 101 })).toEqual([]);
  await expect(saveTransactionLines({ transactionId: 70, lines: [line("1")] })).rejects.toMatchObject({ kind: "Validation" });
  await expect(saveTransactionLines({ transactionId: 99999, lines: [line("1")] })).rejects.toMatchObject({ kind: "NotFound" });
});

test("the uncategorized list leaves out a covered split and keeps every transaction with an uncategorized part", async () => {
  const base = (backend.get("list_transactions") as TransactionPage).rows[0];
  const row = (id: number, amountCents: number) => ({ ...base, id, amountCents, categoryId: null, postedDate: "2026-10-01" });
  const line = (amountCents: number, categoryId: number | null) => ({ name: "Part", amountCents, categoryId });
  const rows = [row(1, -3000), row(2, -3000), row(3, -100), row(4, -3000), row(5, -3000), row(6, -3000)];
  backend.set("list_transactions", { rows, total: rows.length });
  backend.set("list_transaction_lines", {
    1: [line(3000, 1)],
    2: [line(3500, 1), line(-500, 2)],
    4: [line(2999, 1)],
    5: [line(3001, 1)],
    6: [line(3000, 1), line(0, null)],
  });
  const page = await listTransactions({ uncategorized: true, from: "2026-10-01", to: "2026-10-31", search: "", sort: "date", direction: "asc", page: 0, pageSize: 50 });
  expect([page.rows.map((r) => r.id), page.total]).toEqual([[3, 4, 5, 6], 4]);
});
