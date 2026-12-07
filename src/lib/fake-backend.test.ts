import { addAccount, deleteCategory, listAccounts, listCategories, listNicknames, listTransactions, recover, saveNicknameRule, securityStatus, unlock } from "@/lib/commands";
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
  const fields = { name: "Rainy day", kind: "savings", owner: "", bankName: "Second Bank" } as const;
  const added = await addAccount({ ...fields, accountNumber: "98765432", routingNumber: "021000021" });
  const count = (await listAccounts()).length;
  expect(await addAccount({ ...fields, name: "Again", accountNumber: "9876 5432", routingNumber: "021 000 021" })).toEqual(added);
  expect(await listAccounts()).toHaveLength(count);
  const otherBank = await addAccount({ ...fields, accountNumber: "98765432", routingNumber: "011000015" });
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
