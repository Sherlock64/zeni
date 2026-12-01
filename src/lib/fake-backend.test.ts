import { listNicknames, saveNicknameRule, unlock, securityStatus, listCategories, deleteCategory } from "@/lib/commands";
import { backend } from "@/test-setup";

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
  await unlock({ masterPassword: "x" });
  expect((await securityStatus()).state).toBe("unlocked");
});

test("an unknown command rejects as an IPC failure", async () => {
  await expect(backend.handle("no_such_command", undefined)).rejects.toMatchObject({ kind: "Invoke" });
});
