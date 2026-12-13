import { accountDeleteCounts, appInfo, deleteAccount, linkTransferRows, listTransactionLines, saveTransactionLines } from "@/lib/commands";
import { backend } from "@/test-setup";

test("resolves with the command's response", async () => {
  const info = { name: "Zeni", version: "0.1.0", dbPath: "/tmp/zeni.db", migrationsApplied: 1 };
  backend.set("app_info", info);
  await expect(appInfo()).resolves.toEqual(info);
});

test("passes a Rust AppError through as a typed error", async () => {
  backend.fail("app_info", { kind: "Validation", message: "boom" });
  await expect(appInfo()).rejects.toEqual({ kind: "Validation", message: "boom" });
});

test("maps any other rejection to an Invoke error", async () => {
  backend.fail("app_info", "command app_info not found");
  await expect(appInfo()).rejects.toEqual({ kind: "Invoke", message: "command app_info not found" });
});

test("maps an object without a message to an Invoke error", async () => {
  backend.fail("app_info", { kind: "Validation" });
  await expect(appInfo()).rejects.toEqual({ kind: "Invoke", message: '{"kind":"Validation"}' });
});

test("uses an Error's message, and a fallback when the rejection can't be encoded", async () => {
  backend.fail("app_info", new Error("IPC down"));
  await expect(appInfo()).rejects.toEqual({ kind: "Invoke", message: "IPC down" });

  const circular: Record<string, unknown> = {};
  circular.self = circular;
  backend.fail("app_info", circular);
  await expect(appInfo()).rejects.toEqual({ kind: "Invoke", message: "Unknown error" });

  backend.fail("app_info", undefined);
  await expect(appInfo()).rejects.toEqual({ kind: "Invoke", message: "Unknown error" });
});

test("account delete commands send their request", async () => {
  const seen: unknown[] = [];
  const record = (command: string) => backend.on(command, (request: unknown) => (seen.push([command, request]), null));
  record("account_delete_counts");
  record("delete_account");
  await accountDeleteCounts({ accountId: 7 });
  await deleteAccount({ accountId: 7 });
  expect(seen).toEqual([
    ["account_delete_counts", { accountId: 7 }],
    ["delete_account", { accountId: 7 }],
  ]);
});

test("linkTransferRows sends its request", async () => {
  const seen: unknown[] = [];
  backend.on("link_transfer_rows", (request: unknown) => (seen.push(request), null));
  await linkTransferRows({ outflowId: 1, inflowId: 2 });
  expect(seen).toEqual([{ outflowId: 1, inflowId: 2 }]);
});

test("the transaction line commands send their request", async () => {
  const seen: unknown[] = [];
  backend.on("list_transaction_lines", (request: unknown) => (seen.push(["list", request]), []));
  backend.on("save_transaction_lines", (request: unknown) => (seen.push(["save", request]), null));
  await listTransactionLines({ transactionId: 4 });
  await saveTransactionLines({ transactionId: 4, lines: [{ name: "Milk", amount: "4.99", categoryId: null }] });
  expect(seen).toEqual([
    ["list", { transactionId: 4 }],
    ["save", { transactionId: 4, lines: [{ name: "Milk", amount: "4.99", categoryId: null }] }],
  ]);
});
