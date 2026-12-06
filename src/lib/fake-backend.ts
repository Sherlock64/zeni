// The fake backend: one in-memory stand-in for the Rust commands, shared by UI tests (src/test-setup.ts) and
// snapshots (src/snapshot.ts). It starts from the snapshot fixtures and keeps state, so a write shows up in the
// next read. Tests change it only for errors and unusual states: `set` a command's answer, `on` a command's handler.
import { mockIPC } from "@tauri-apps/api/mocks";
import { errorMessages, fixtures, securityStatus } from "@/lib/snapshot-fixtures";
import type { Account } from "@/types/bindings/Account";
import type { AccountNumbers } from "@/types/bindings/AccountNumbers";
import type { BackupFile } from "@/types/bindings/BackupFile";
import type { BackupSettings } from "@/types/bindings/BackupSettings";
import type { BuildRequest } from "@/types/bindings/BuildRequest";
import type { Category } from "@/types/bindings/Category";
import type { ChooseImportAccountRequest } from "@/types/bindings/ChooseImportAccountRequest";
import type { CsvLayout } from "@/types/bindings/CsvLayout";
import type { DeleteAccountRequest } from "@/types/bindings/DeleteAccountRequest";
import type { DeleteCategoryRequest } from "@/types/bindings/DeleteCategoryRequest";
import type { DeleteNicknameRequest } from "@/types/bindings/DeleteNicknameRequest";
import type { DeleteNicknameRuleRequest } from "@/types/bindings/DeleteNicknameRuleRequest";
import type { DeleteCsvLayoutRequest } from "@/types/bindings/DeleteCsvLayoutRequest";
import type { CommitImportRequest } from "@/types/bindings/CommitImportRequest";
import type { ImportFileRequest } from "@/types/bindings/ImportFileRequest";
import type { ImportRecord } from "@/types/bindings/ImportRecord";
import type { ImportStep } from "@/types/bindings/ImportStep";
import type { ImportSummary } from "@/types/bindings/ImportSummary";
import type { JobStatus } from "@/types/bindings/JobStatus";
import type { MarkReviewedRequest } from "@/types/bindings/MarkReviewedRequest";
import type { ModelBuild } from "@/types/bindings/ModelBuild";
import type { NewCategory } from "@/types/bindings/NewCategory";
import type { Nickname } from "@/types/bindings/Nickname";
import type { NicknameSettings } from "@/types/bindings/NicknameSettings";
import type { OllamaSettings } from "@/types/bindings/OllamaSettings";
import type { RecoverRequest } from "@/types/bindings/RecoverRequest";
import type { RecoveryCodes } from "@/types/bindings/RecoveryCodes";
import type { ReleaseNotes } from "@/types/bindings/ReleaseNotes";
import type { ReorderCategoriesRequest } from "@/types/bindings/ReorderCategoriesRequest";
import type { RestoreBackupRequest } from "@/types/bindings/RestoreBackupRequest";
import type { ReviewGroup } from "@/types/bindings/ReviewGroup";
import type { RevertImportRequest } from "@/types/bindings/RevertImportRequest";
import type { SaveNicknameRuleRequest } from "@/types/bindings/SaveNicknameRuleRequest";
import type { SaveCsvLayoutRequest } from "@/types/bindings/SaveCsvLayoutRequest";
import type { SecurityStatus } from "@/types/bindings/SecurityStatus";
import type { SetAllowOverWindowRequest } from "@/types/bindings/SetAllowOverWindowRequest";
import type { SetAutoCategorizeRequest } from "@/types/bindings/SetAutoCategorizeRequest";
import type { SetBackupRetentionRequest } from "@/types/bindings/SetBackupRetentionRequest";
import type { SetBaseModelRequest } from "@/types/bindings/SetBaseModelRequest";
import type { SetExamplesPerCategoryRequest } from "@/types/bindings/SetExamplesPerCategoryRequest";
import type { SetOllamaPortRequest } from "@/types/bindings/SetOllamaPortRequest";
import type { SetTransactionCategoryRequest } from "@/types/bindings/SetTransactionCategoryRequest";
import type { SetTransactionsCategoryRequest } from "@/types/bindings/SetTransactionsCategoryRequest";
import type { SetUpdateChecksRequest } from "@/types/bindings/SetUpdateChecksRequest";
import type { RevealAccountNumbersRequest } from "@/types/bindings/RevealAccountNumbersRequest";
import type { NewAccount } from "@/types/bindings/NewAccount";
import type { UpdateAccountRequest } from "@/types/bindings/UpdateAccountRequest";
import type { SetupRequest } from "@/types/bindings/SetupRequest";
import type { SetupResponse } from "@/types/bindings/SetupResponse";
import type { StartCategorizeRequest } from "@/types/bindings/StartCategorizeRequest";
import type { TransactionPage } from "@/types/bindings/TransactionPage";
import type { TransactionQuery } from "@/types/bindings/TransactionQuery";
import type { UnlockRequest } from "@/types/bindings/UnlockRequest";
import type { UpdateCategoryRequest } from "@/types/bindings/UpdateCategoryRequest";
import type { UpdateCsvLayoutRequest } from "@/types/bindings/UpdateCsvLayoutRequest";
import type { UpdateNicknameRequest } from "@/types/bindings/UpdateNicknameRequest";
import type { UpdateNicknameRuleRequest } from "@/types/bindings/UpdateNicknameRuleRequest";
import type { UpdateStatus } from "@/types/bindings/UpdateStatus";
import type { FakeBackend, FakeHandler } from "@/types/command";

/** The fake's master password until setup or recovery sets another. */
export const FAKE_MASTER_PASSWORD = "correct horse battery";

const nextId = (items: { id: number }[]) => Math.max(0, ...items.map((item) => item.id)) + 1;

export function createFakeBackend(initial: Record<string, unknown> = {}): FakeBackend {
  // Each command's current answer; reads return it, writes change it.
  const state: Record<string, unknown> = structuredClone({
    ...fixtures,
    security_status: securityStatus(new URLSearchParams()),
    ...initial,
  });
  // Account numbers saved by setup, by account id; other accounts reveal the fixture's numbers.
  const numbers = new Map<number, AccountNumbers>();
  const get = <T>(command: string) => state[command] as T;
  // The master password and the unused recovery codes (upper case, no dashes).
  let password = FAKE_MASTER_PASSWORD;
  const plain = (code: string) => code.toUpperCase().replace(/[^0-9A-Z]/g, "");
  let codes = (fixtures.complete_setup as SetupResponse).recoveryCodes.map(plain);
  const checkPassword = (given: string) => {
    if (given !== password) throw { kind: "WrongPassword", message: errorMessages.WrongPassword };
  };
  const unlocked = (keyringSaved = true): SecurityStatus => ({ state: "unlocked", keyringSaved, recoveryCodesLeft: codes.length });
  const nicknames = () => get<Nickname[]>("list_nicknames");
  const setNicknames = (list: Nickname[]) => {
    state.list_nicknames = [...list].sort((a, b) => a.name.localeCompare(b.name));
  };
  const categories = () => get<Category[]>("list_categories");
  const page = () => get<TransactionPage>("list_transactions");
  const setRows = (ids: number[], change: (row: TransactionPage["rows"][number]) => object) => {
    const category = (id: number | null) => categories().find((c) => c.id === id)?.name ?? null;
    state.list_transactions = {
      ...page(),
      rows: page().rows.map((row) => {
        if (!ids.includes(row.id)) return row;
        const changed = { ...row, ...change(row) };
        return { ...changed, category: category(changed.categoryId), setBy: changed.categoryId === null ? null : "user", reviewed: true };
      }),
    };
  };
  // Takes rows out of the review and its count.
  const review = (ids: number[]) => {
    const groups = get<ReviewGroup[]>("review_groups").map((g) => ({ ...g, rows: g.rows.filter((r) => !ids.includes(r.id)) }));
    state.review_groups = groups.filter((g) => g.rows.length > 0);
    state.unreviewed_count = groups.reduce((sum, g) => sum + g.rows.length, 0);
  };
  // The headers of the CSV waiting for a layout.
  let pendingHeaders: string[] = [];
  // Whether a file waits for `choose_import_account`.
  let needsAccount = false;
  const imported = (step: ImportStep | null) => {
    if (step?.step === "imported") {
      const { importId, fileName, accountId, format, added, ledgerBalanceCents, expectedBalanceCents, balanceCheck, fileBalanceCheck } = step.data;
      const record: ImportRecord = { id: importId, fileName, format, importedAt: "2026-11-15 14:00:00", accountId, rowCount: added, ledgerBalanceCents, balanceAsOf: "2026-10-31", expectedBalanceCents, balanceCheck, fileBalanceCheck };
      state.list_imports = [record, ...get<ImportRecord[]>("list_imports").filter((i) => i.id !== importId)];
    }
    return step;
  };
  const startJob = (command: string) => (state.job_status = state[command]);

  const handlers: Record<string, FakeHandler> = {
    complete_setup: (request: SetupRequest) => {
      const response = get<SetupResponse>("complete_setup");
      password = request.masterPassword;
      codes = response.recoveryCodes.map(plain);
      const { accountNumber, routingNumber, ...account } = request.account;
      const accounts = get<Account[]>("list_accounts");
      const id = nextId(accounts);
      state.list_accounts = [...accounts, { id, ...account }];
      numbers.set(id, { accountNumber, routingNumber });
      state.security_status = unlocked(response.keyringSaved);
      return response;
    },
    add_account: (request: NewAccount) => {
      const { accountNumber, routingNumber, ...fields } = request;
      const accounts = get<Account[]>("list_accounts");
      // Like the backend: both numbers already saved returns that account and adds nothing.
      const bare = (n: string) => n.replace(/\s/g, "");
      const existing = accounts.find((a) => {
        const saved = numbers.get(a.id) ?? get<AccountNumbers>("reveal_account_numbers");
        return bare(saved.accountNumber) === bare(accountNumber) && bare(saved.routingNumber) === bare(routingNumber);
      });
      if (existing) return existing;
      const account: Account = { ...fields, id: nextId(accounts), name: fields.name.trim(), owner: fields.owner.trim(), bankName: fields.bankName.trim() };
      state.list_accounts = [...accounts, account];
      numbers.set(account.id, { accountNumber, routingNumber });
      return account;
    },
    update_account: ({ accountId, ...fields }: UpdateAccountRequest) => {
      const account: Account = { id: accountId, ...fields, name: fields.name.trim(), owner: fields.owner.trim(), bankName: fields.bankName.trim() };
      state.list_accounts = get<Account[]>("list_accounts").map((a) => (a.id === accountId ? account : a));
      return account;
    },
    // Takes the account's imports with it; the last account is refused. Its counts are the fixture's.
    delete_account: (request: DeleteAccountRequest) => {
      const accounts = get<Account[]>("list_accounts");
      if (accounts.length === 1) throw { kind: "Validation", message: "You can't delete your only account." };
      state.list_accounts = accounts.filter((a) => a.id !== request.accountId);
      state.list_imports = get<ImportRecord[]>("list_imports").filter((i) => i.accountId !== request.accountId);
      return null;
    },
    reveal_account_numbers: (request: RevealAccountNumbersRequest) => numbers.get(request.accountId) ?? get("reveal_account_numbers"),
    unlock: (request: UnlockRequest) => {
      checkPassword(request.masterPassword);
      state.security_status = unlocked();
      return null;
    },
    // A code works once, written in any case with or without dashes.
    recover: (request: RecoverRequest) => {
      if (!codes.includes(plain(request.recoveryCode))) throw { kind: "InvalidRecoveryCode", message: errorMessages.InvalidRecoveryCode };
      codes = codes.filter((code) => code !== plain(request.recoveryCode));
      password = request.newMasterPassword;
      state.security_status = unlocked();
      return null;
    },
    regenerate_recovery_codes: (request: UnlockRequest) => {
      checkPassword(request.masterPassword);
      const fresh = get<RecoveryCodes>("regenerate_recovery_codes");
      codes = fresh.codes.map(plain);
      state.security_status = unlocked();
      return fresh;
    },
    reset_security: () => (state.security_status = { state: "needsSetup", defaultOwner: "sam" }) && null,
    undo_restore: () => {
      state.security_status = { ...get<object>("security_status"), canUndoRestore: false };
      return null;
    },
    continue_startup: () => (state.startup_status = get("continue_startup")),

    add_category: (request: NewCategory) => {
      const list = categories();
      const added: Category = { ...request, id: nextId(list), sortOrder: list.length + 1, rowCount: 0, nicknameCount: 0 };
      state.list_categories = [...list, added];
      return added;
    },
    update_category: (request: UpdateCategoryRequest) => {
      const updated = { ...categories().find((c) => c.id === request.id)!, ...request };
      state.list_categories = categories().map((c) => (c.id === request.id ? updated : c));
      return updated;
    },
    reorder_categories: (request: ReorderCategoriesRequest) =>
      (state.list_categories = request.ids.map((id, index) => ({ ...categories().find((c) => c.id === id)!, sortOrder: index + 1 }))),
    // Its rows and nicknames move to the replacement.
    delete_category: (request: DeleteCategoryRequest) => {
      const gone = categories().find((c) => c.id === request.id)!;
      state.list_categories = categories()
        .filter((c) => c.id !== request.id)
        .map((c) => (c.id === request.replacementId ? { ...c, rowCount: c.rowCount + gone.rowCount, nicknameCount: c.nicknameCount + gone.nicknameCount } : c));
      return null;
    },

    save_nickname_rule: (request: SaveNicknameRuleRequest) => {
      const list = nicknames();
      const name = request.name.trim();
      const existing = list.find((n) => n.name.toLowerCase() === name.toLowerCase());
      const id = existing?.id ?? nextId(list);
      const rule = { ...request.rule, id: nextId(list.flatMap((n) => n.rules)), nicknameId: id, matchCount: 0, lastMatched: null };
      const saved: Nickname = existing
        ? { ...existing, defaultCategoryId: request.defaultCategoryId ?? null, rules: [...existing.rules, rule] }
        : { id, name, enabled: true, staleExempt: false, matchCount: 0, lastMatched: null, stale: false, defaultCategoryId: request.defaultCategoryId ?? null, rules: [rule] };
      setNicknames([...list.filter((n) => n.id !== id), saved]);
      return saved;
    },
    update_nickname: (request: UpdateNicknameRequest) => {
      const updated = { ...nicknames().find((n) => n.id === request.id)!, ...request, defaultCategoryId: request.defaultCategoryId ?? null };
      setNicknames(nicknames().map((n) => (n.id === request.id ? updated : n)));
      return updated;
    },
    delete_nickname: (request: DeleteNicknameRequest) => {
      state.list_nicknames = nicknames().filter((n) => n.id !== request.id);
      return null;
    },
    update_nickname_rule: (request: UpdateNicknameRuleRequest) => {
      const owner = nicknames().find((n) => n.rules.some((r) => r.id === request.id))!;
      const updated = { ...owner, rules: owner.rules.map((r) => (r.id === request.id ? { ...r, ...request.rule } : r)) };
      setNicknames(nicknames().map((n) => (n.id === owner.id ? updated : n)));
      return updated;
    },
    // The backend deletes a nickname with its last rule.
    delete_nickname_rule: (request: DeleteNicknameRuleRequest) => {
      const list = nicknames().map((n) => ({ ...n, rules: n.rules.filter((r) => r.id !== request.id) }));
      state.list_nicknames = list.filter((n) => n.rules.length > 0);
      return null;
    },
    set_nickname_stale_days: (request: NicknameSettings) => (state.nickname_settings = request),

    update_csv_layout: (request: UpdateCsvLayoutRequest) => {
      const layouts = get<CsvLayout[]>("list_csv_layouts");
      const updated = { ...layouts.find((l) => l.id === request.layoutId)!, name: request.name.trim(), mapping: request.mapping };
      state.list_csv_layouts = layouts.map((l) => (l.id === request.layoutId ? updated : l));
      return updated;
    },
    delete_csv_layout: (request: DeleteCsvLayoutRequest) => {
      state.list_csv_layouts = get<CsvLayout[]>("list_csv_layouts").filter((l) => l.id !== request.layoutId);
      return null;
    },
    // An import that stores rows lands in the history; a CSV that needs a layout waits with its headers.
    // A CSV goes into the picked account; an OFX/QFX answer already names the account its file matched.
    import_file: (request: ImportFileRequest) => {
      let step = get<ImportStep | null>("import_file");
      pendingHeaders = step?.step === "needsMapping" ? step.data.headers : [];
      needsAccount = step?.step === "needsAccount";
      if (step?.step === "imported" && step.data.format === "csv" && request.accountId !== null)
        step = { step: "imported", data: { ...step.data, accountId: request.accountId } };
      return imported(step);
    },
    choose_import_account: ({ accountId }: ChooseImportAccountRequest) => {
      if (!needsAccount || !get<Account[]>("list_accounts").some((a) => a.id === accountId))
        throw { kind: "NotFound", message: errorMessages.NotFound };
      needsAccount = false;
      const step = get<ImportStep>("choose_import_account");
      pendingHeaders = step.step === "needsMapping" ? step.data.headers : [];
      return imported(step.step === "imported" || step.step === "review" ? ({ ...step, data: { ...step.data, accountId } } as ImportStep) : step);
    },
    save_csv_layout: (request: SaveCsvLayoutRequest) => {
      const layouts = get<CsvLayout[]>("list_csv_layouts");
      const headers = pendingHeaders.map((header) => header.toLowerCase());
      state.list_csv_layouts = [...layouts, { id: nextId(layouts), name: request.name.trim(), headers, mapping: request.mapping }];
      return imported(get<ImportStep>("save_csv_layout"));
    },
    commit_import: (request: CommitImportRequest) => {
      const summary = { ...get<ImportSummary>("commit_import"), reviewSkipped: request.skipRows.length };
      return (imported({ step: "imported", data: summary }) as { data: ImportSummary }).data;
    },
    revert_import: (request: RevertImportRequest) => {
      state.list_imports = get<ImportRecord[]>("list_imports").filter((i) => i.id !== request.importId);
      return null;
    },

    set_backup_retention: (request: SetBackupRetentionRequest) =>
      (state.backup_settings = { ...get<BackupSettings>("backup_settings"), ...request }),
    choose_backup_folder: () => {
      const chosen = get<BackupSettings | null>("choose_backup_folder");
      if (chosen) state.backup_settings = chosen;
      return chosen;
    },
    // The current data goes to a safety copy first; `restored` records what came back, for tests.
    restore_backup: (request: RestoreBackupRequest) => {
      const now = "2026-11-15 14:10:00";
      const folder = get<BackupSettings>("backup_settings").folder;
      const safety: BackupFile = { fileName: "zeni-20261115-141000-safety.db", path: `${folder}/zeni-20261115-141000-safety.db`, kind: "safety", createdAt: now, sizeBytes: 1622016 };
      state.list_backups = [safety, ...get<BackupFile[]>("list_backups")];
      state.restored = request.source;
      return null;
    },
    back_up_now: () => {
      const file = get<BackupFile>("back_up_now");
      state.list_backups = [file, ...get<BackupFile[]>("list_backups")];
      return file;
    },

    // Filters, sorts and pages the stored rows like the backend. A stored total above the row count stands for
    // rows the fixtures leave out, so an unfiltered list keeps it.
    list_transactions: (query: TransactionQuery) => {
      const { rows, total } = page();
      const search = query.search?.toLowerCase();
      const accounts = new Map(get<Account[]>("list_accounts").map((a) => [a.id, a]));
      const matches = rows.filter(
        (row) =>
          (query.accountId === undefined || row.accountId === query.accountId) &&
          (query.accountKind === undefined || accounts.get(row.accountId)?.kind === query.accountKind) &&
          (query.owner === undefined || accounts.get(row.accountId)?.owner === query.owner) &&
          (!query.from || row.postedDate >= query.from) &&
          (!query.to || row.postedDate <= query.to) &&
          (!search || [row.description, row.memo, row.nickname].some((text) => text?.toLowerCase().includes(search))) &&
          (query.categoryId === undefined || row.categoryId === query.categoryId) &&
          (!query.uncategorized || row.categoryId === null),
      );
      // Text ignores case. Account sorts break ties newest first, whatever the direction.
      const keys: Record<TransactionQuery["sort"], (row: TransactionPage["rows"][number]) => number | string> = {
        date: (row) => row.postedDate,
        amount: (row) => row.amountCents,
        description: (row) => (row.nickname ?? row.description).toLowerCase(),
        accountName: (row) => row.accountName.toLowerCase(),
        accountKind: (row) => accounts.get(row.accountId)?.kind ?? "",
        owner: (row) => accounts.get(row.accountId)?.owner.toLowerCase() ?? "",
      };
      const key = keys[query.sort];
      const sign = query.direction === "asc" ? 1 : -1;
      const byAccount = ["accountName", "accountKind", "owner"].includes(query.sort);
      const tie = (a: TransactionPage["rows"][number], b: TransactionPage["rows"][number]) =>
        byAccount ? b.postedDate.localeCompare(a.postedDate) || b.id - a.id : sign * (a.id - b.id);
      matches.sort((a, b) => (key(a) < key(b) ? -sign : key(a) > key(b) ? sign : tie(a, b)));
      const filtered =
        query.from || query.to || search || query.categoryId !== undefined || query.uncategorized ||
        query.accountId !== undefined || query.accountKind !== undefined || query.owner !== undefined;
      const start = query.page * query.pageSize;
      return { rows: matches.slice(start, start + query.pageSize), total: filtered ? matches.length : Math.max(total, rows.length) };
    },
    // A category the user sets also counts as reviewed, so the row leaves the review.
    set_transaction_category: (request: SetTransactionCategoryRequest) => {
      setRows([request.transactionId], () => ({ categoryId: request.categoryId, note: request.note }));
      review([request.transactionId]);
      return null;
    },
    // Answers how many of the rows still existed.
    set_transactions_category: (request: SetTransactionsCategoryRequest) => {
      const known = new Set([...page().rows, ...get<ReviewGroup[]>("review_groups").flatMap((g) => g.rows)].map((r) => r.id));
      setRows(request.transactionIds, () => ({ categoryId: request.categoryId }));
      review(request.transactionIds);
      return request.transactionIds.filter((id) => known.has(id)).length;
    },
    mark_reviewed: (request: MarkReviewedRequest) => {
      review(request.transactionIds);
      return null;
    },

    start_categorize: (request: StartCategorizeRequest) =>
      request.scope === "notUserSet"
        ? (state.job_status = { running: { kind: "recategorizeAll", label: "Recategorize all", done: 0, total: 310 }, last: null })
        : startJob("start_categorize"),
    start_model_download: () => startJob("start_model_download"),
    start_build: () => startJob("start_build"),
    cancel_job: () => (state.job_status = { running: null, last: null }) && null,
    clear_job_outcome: () => (state.job_status = { ...get<JobStatus>("job_status"), last: null }) && null,
    activate_build: (request: BuildRequest) => {
      state.list_builds = get<ModelBuild[]>("list_builds").map((b) => ({ ...b, active: b.id === request.id }));
      return null;
    },
    delete_build: (request: BuildRequest) => {
      state.list_builds = get<ModelBuild[]>("list_builds").filter((b) => b.id !== request.id);
      return null;
    },

    dismiss_update: () => (state.update_status = { ...get<UpdateStatus>("update_status"), banner: null }),
    set_update_checks: (request: SetUpdateChecksRequest) =>
      (state.update_status = { ...get<UpdateStatus>("update_status"), checksEnabled: request.enabled }),
    check_for_updates: () => (state.update_status = get("check_for_updates")),
    acknowledge_release_notes: () => (state.release_notes = { ...get<ReleaseNotes>("release_notes"), pending: [] }) && null,
  };
  // Each Ollama setting's request field, by command.
  const ollamaSetters: Record<string, (value: never) => Partial<OllamaSettings>> = {
    set_ollama_port: (request: SetOllamaPortRequest) => ({ port: request.port }),
    set_base_model: (request: SetBaseModelRequest) => ({ baseModel: request.name }),
    set_auto_categorize: (request: SetAutoCategorizeRequest) => ({ autoCategorize: request.enabled }),
    set_examples_per_category: (request: SetExamplesPerCategoryRequest) => ({ examplesPerCategory: request.count }),
    set_allow_over_window: (request: SetAllowOverWindowRequest) => ({ allowOverWindow: request.enabled }),
  };
  for (const [command, change] of Object.entries(ollamaSetters)) {
    handlers[command] = (request: never) => (state.ollama_settings = { ...get<OllamaSettings>("ollama_settings"), ...change(request) });
  }

  const overrides = new Map<string, FakeHandler>();
  const holds = new Map<string, Promise<void>>();
  return {
    async handle(command, args) {
      await holds.get(command);
      const handler = overrides.get(command) ?? handlers[command];
      const request = (args as { request?: unknown } | undefined)?.request;
      if (!handler && !(command in state)) throw { kind: "Invoke", message: `No fake for ${command}` };
      const answer = handler ? await handler(request as never) : state[command];
      // IPC serializes, so the UI never shares an object with the fake.
      return answer === undefined ? null : structuredClone(answer);
    },
    set(command, answer) {
      state[command] = answer;
      overrides.delete(command);
      return this;
    },
    on(command, handler) {
      overrides.set(command, handler);
      return this;
    },
    fail(command, error) {
      return this.on(command, () => {
        throw error;
      });
    },
    failOnce(command, error) {
      const before = overrides.get(command);
      return this.on(command, () => {
        if (before) overrides.set(command, before);
        else overrides.delete(command);
        throw error;
      });
    },
    hold(command) {
      let release!: () => void;
      holds.set(command, new Promise<void>((resolve) => (release = resolve)));
      return () => {
        holds.delete(command);
        release();
      };
    },
    get: (command) => state[command],
  };
}

/** Answers every command from a fresh fake backend and returns it. */
export function installFakeBackend(initial?: Record<string, unknown>): FakeBackend {
  const backend = createFakeBackend(initial);
  mockIPC((command, args) => backend.handle(command, args));
  return backend;
}
