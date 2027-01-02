import { mockIPC } from "@tauri-apps/api/mocks";
import { errorMessages, fixtures, securityStatus } from "@/lib/snapshot-fixtures";
import { shiftMonth } from "@/lib/dates";
import { ACCOUNT_NAME_TAKEN, billAmountCents, billAmountError, lineAmountError, sameText } from "@/lib/validation";
import type { Account } from "@/types/bindings/Account";
import type { AccountNumbers } from "@/types/bindings/AccountNumbers";
import type { BackupFile } from "@/types/bindings/BackupFile";
import type { BackupSettings } from "@/types/bindings/BackupSettings";
import type { BuildRequest } from "@/types/bindings/BuildRequest";
import type { UpdateBillRequest } from "@/types/bindings/UpdateBillRequest";
import type { NewBill } from "@/types/bindings/NewBill";
import type { DeleteBillRequest } from "@/types/bindings/DeleteBillRequest";
import type { BudgetMonthRequest } from "@/types/bindings/BudgetMonthRequest";
import type { BudgetMonth } from "@/types/bindings/BudgetMonth";
import type { Bill } from "@/types/bindings/Bill";
import type { PlanKind } from "@/types/bindings/PlanKind";
import type { SetPlannedAmountRequest } from "@/types/bindings/SetPlannedAmountRequest";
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
import type { SetReceiptModelRequest } from "@/types/bindings/SetReceiptModelRequest";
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
import type { AttachFilesRequest } from "@/types/bindings/AttachFilesRequest";
import type { Attachment } from "@/types/bindings/Attachment";
import type { AttachFilesResult } from "@/types/bindings/AttachFilesResult";
import type { AttachmentRequest } from "@/types/bindings/AttachmentRequest";
import type { ListAttachmentsRequest } from "@/types/bindings/ListAttachmentsRequest";
import type { ListTransactionLinesRequest } from "@/types/bindings/ListTransactionLinesRequest";
import type { SaveTransactionLinesRequest } from "@/types/bindings/SaveTransactionLinesRequest";
import type { TransactionLine } from "@/types/bindings/TransactionLine";
import type { TransactionPage } from "@/types/bindings/TransactionPage";
import type { TransactionQuery } from "@/types/bindings/TransactionQuery";
import type { UnlockRequest } from "@/types/bindings/UnlockRequest";
import type { UpdateCategoryRequest } from "@/types/bindings/UpdateCategoryRequest";
import type { UpdateCsvLayoutRequest } from "@/types/bindings/UpdateCsvLayoutRequest";
import type { UpdateNicknameRequest } from "@/types/bindings/UpdateNicknameRequest";
import type { UpdateNicknameRuleRequest } from "@/types/bindings/UpdateNicknameRuleRequest";
import type { TransferSettings } from "@/types/bindings/TransferSettings";
import type { UpdateStatus } from "@/types/bindings/UpdateStatus";
import type { FakeBackend, FakeHandler, FakePlan, FakeReal, FakeSpending, FakeTransfer, FakeTransferIdRequest, FakeTransferListRequest, FakeTransferRowsRequest, FakeTransferStatus } from "@/types/command";

export const FAKE_MASTER_PASSWORD = "correct horse battery";

const nextId = (items: { id: number }[]) => Math.max(0, ...items.map((item) => item.id)) + 1;

export function createFakeBackend(initial: Record<string, unknown> = {}): FakeBackend {
  const state: Record<string, unknown> = structuredClone({
    ...fixtures,
    security_status: securityStatus(new URLSearchParams()),
    ...initial,
  });
  const numbers = new Map<number, AccountNumbers>();
  const get = <T>(command: string) => state[command] as T;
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
  const lineStore = () => get<Record<string, TransactionLine[]>>("list_transaction_lines");
  const linesOf = (id: number) => lineStore()[id] ?? [];
  const attachmentStore = () => get<Record<string, Attachment[]>>("list_attachments");
  const attachmentsOf = (id: number) => attachmentStore()[id] ?? [];
  const setAttachments = (id: number, list: Attachment[]) => {
    state.list_attachments = { ...attachmentStore(), [id]: list };
    state.list_transactions = { ...page(), rows: page().rows.map((r) => (r.id === id ? { ...r, attachmentCount: list.length } : r)) };
  };
  const findAttachment = (id: number) => {
    const found = Object.values(attachmentStore()).flat().find((a) => a.id === id);
    if (!found) throw { kind: "NotFound", message: "That attachment no longer exists." };
    return found;
  };
  const review = (ids: number[]) => {
    const groups = get<ReviewGroup[]>("review_groups").map((g) => ({ ...g, rows: g.rows.filter((r) => !ids.includes(r.id)) }));
    state.review_groups = groups.filter((g) => g.rows.length > 0);
    state.unreviewed_count = groups.reduce((sum, g) => sum + g.rows.length, 0);
  };
  const transfers = () => get<FakeTransfer[]>("list_transfer_links");
  const sharesRow = (a: FakeTransfer, b: FakeTransfer) => a.id !== b.id && (a.outflowId === b.outflowId || a.inflowId === b.inflowId);
  const setStatuses = (status: (pair: FakeTransfer) => FakeTransferStatus) => {
    state.list_transfer_links = transfers().map((pair) => ({ ...pair, status: status(pair) }));
  };
  const transferWith = (id: number, from: FakeTransferStatus[]) => {
    const pair = transfers().find((p) => p.id === id);
    if (!pair || !from.includes(pair.status)) throw { kind: "Validation", message: "That pair can't be changed." };
    return pair;
  };
  let pendingHeaders: string[] = [];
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

  const savedFields = (fields: Omit<Account, "id">, others: Account[]): Omit<Account, "id"> => {
    const owner = fields.owner.trim();
    if (!owner) throw { kind: "Validation", message: "owner must not be empty" };
    if (others.some((other) => sameText(other.name, fields.name))) throw { kind: "Validation", message: ACCOUNT_NAME_TAKEN };
    return {
      ...fields,
      name: fields.name.trim(),
      owner: others.find((other) => sameText(other.owner, owner))?.owner ?? owner,
      bankName: fields.bankName.trim(),
    };
  };

  const billStore = () => get<Record<string, Bill[]>>("budget_bills");
  const changeBills = (change: (bill: Bill) => Bill) => {
    state.budget_bills = Object.fromEntries(Object.entries(billStore()).map(([month, bills]) => [month, bills.map(change)]));
  };
  const planStore = () => get<Record<string, FakePlan[]>>("budget_plans");
  const openMonth = (month: string) => {
    if (month > shiftMonth(get<string>("budget_today"), 1)) throw { kind: "Validation", message: "You can plan up to one month ahead." };
    const budgeted = (other: string) => (billStore()[other]?.length ?? 0) > 0 || (planStore()[other] ?? []).some((plan) => plan.amountCents > 0);
    const source = [...Object.keys(billStore()), ...Object.keys(planStore())].filter((other) => other < month && budgeted(other)).sort().at(-1);
    if (billStore()[month] || planStore()[month] || !source) return;
    let id = nextId(Object.values(billStore()).flat());
    state.budget_bills = { ...billStore(), [month]: (billStore()[source] ?? []).map((bill) => ({ ...bill, id: id++ })) };
    state.budget_plans = { ...planStore(), [month]: (planStore()[source] ?? []).filter((plan) => plan.amountCents > 0).map((plan) => ({ ...plan })) };
  };
  const billAmount = (amount: string) => {
    const problem = billAmountError(amount);
    if (problem) throw { kind: "Validation", message: problem };
    return billAmountCents(amount);
  };
  const countsInBudget = (category: Category) => category.kind === "spending" || category.cardPayment;
  const planOf = (month: string, kind: PlanKind, owners: string[], ticked: (owner: string) => boolean): BudgetMonth["savings"] => {
    const plans = (planStore()[month] ?? []).filter((plan) => plan.kind === kind);
    const real = get<Record<string, FakeReal[]>>("budget_real")[month] ?? [];
    const gone = (planStore()[month] ?? []).map((plan) => plan.owner).filter((name) => !owners.some((owner) => sameText(owner, name)));
    const everyone = [...owners, ...gone.filter((name, index) => gone.findIndex((other) => sameText(other, name)) === index)];
    const rows = everyone.filter(ticked).sort((a, b) => a.localeCompare(b)).map((owner) => {
      const own = owners.includes(owner) ? real.find((row) => sameText(row.owner, owner)) : undefined;
      return {
        owner,
        plannedCents: plans.find((plan) => sameText(plan.owner, owner))?.amountCents ?? 0,
        realCents: (kind === "savings" ? own?.savedCents : own?.receivedCents) ?? 0,
      };
    });
    return {
      plannedCents: rows.reduce((total, row) => total + row.plannedCents, 0),
      realCents: rows.reduce((total, row) => total + row.realCents, 0),
      owners: rows,
    };
  };
  const budgetOf = (month: string, wanted: string[] = []): BudgetMonth => {
    const accounts = get<Account[]>("list_accounts");
    const budget: BudgetMonth = {
      month,
      lastMonth: shiftMonth(get<string>("budget_today"), 1),
      accountsWithoutOwner: accounts.filter((a) => !a.owner).map((a) => a.name),
      owners: [...new Set(accounts.map((a) => a.owner).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
      offeredOwners: [],
      categories: [],
      plannedCents: 0,
      spentCents: 0,
      savings: { plannedCents: 0, realCents: 0, owners: [] },
      income: { plannedCents: 0, realCents: 0, owners: [] },
      split: { needsPercent: 0, wantsPercent: 0, savingsPercent: 0 },
      unplannedCents: 0,
      needsBudget: { totalCents: 0, categories: [], uncategorized: null },
    };
    if (budget.accountsWithoutOwner.length > 0) return budget;
    openMonth(month);
    const ticked = (owner: string) => wanted.length === 0 || wanted.some((name) => sameText(name, owner));
    const named = [...budget.owners, ...(billStore()[month] ?? []).map((bill) => bill.owner), ...(planStore()[month] ?? []).map((plan) => plan.owner)];
    const offeredOwners = named
      .filter((name, index) => named.findIndex((other) => sameText(other, name)) === index)
      .sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1));
    const bills = (billStore()[month] ?? []).filter((bill) => ticked(bill.owner));
    const everySpending = get<Record<string, FakeSpending[]>>("budget_spending")[month] ?? [];
    const spending = everySpending
      .filter((s) => wanted.length === 0 || (s.owner !== undefined && ticked(s.owner) && budget.owners.some((owner) => sameText(owner, s.owner!))))
      .reduce<FakeSpending[]>((merged, s) => {
        const same = merged.find((other) => other.categoryId === s.categoryId);
        if (!same) return [...merged, { ...s }];
        same.cents += s.cents;
        if (s.categoryId === null) same.count = (same.count ?? 1) + (s.count ?? 1);
        return merged;
      }, []);
    const sum = (list: Bill[]) => list.reduce((total, bill) => total + bill.amountCents, 0);
    const group = (category: Category | null): BudgetMonth["categories"][number] => {
      const own = bills.filter((bill) => bill.categoryId === (category?.id ?? null));
      const real = spending.find((s) => s.categoryId === category?.id)?.cents ?? 0;
      return { categoryId: category?.id ?? null, name: category?.name ?? null, plannedCents: sum(own), realCents: category && countsInBudget(category) ? real : null, bills: own };
    };
    const savings = planOf(month, "savings", budget.owners, ticked);
    const income = planOf(month, "income", budget.owners, ticked);
    const share = (cents: number) => (income.plannedCents ? Math.floor((cents * 200 + income.plannedCents) / (income.plannedCents * 2)) : 0);
    const unbilled = categories()
      .filter((category) => countsInBudget(category) && !bills.some((bill) => bill.categoryId === category.id))
      .map((category) => ({ categoryId: category.id, name: category.name, spentCents: spending.find((s) => s.categoryId === category.id)?.cents ?? 0, sortOrder: category.sortOrder }))
      .filter((row) => row.spentCents > 0)
      .sort((a, b) => b.spentCents - a.spentCents || a.sortOrder - b.sortOrder)
      .map(({ sortOrder, ...row }) => row);
    const loose = spending.find((s) => s.categoryId === null);
    const uncategorized = loose ? { count: loose.count ?? 1, spentCents: loose.cents } : null;
    const totalCents = unbilled.reduce((total, row) => total + row.spentCents, uncategorized?.spentCents ?? 0);
    return {
      ...budget,
      offeredOwners,
      savings,
      income,
      split: {
        needsPercent: share(sum(bills.filter((bill) => bill.billType === "need"))),
        wantsPercent: share(sum(bills.filter((bill) => bill.billType === "want"))),
        savingsPercent: share(savings.plannedCents),
      },
      unplannedCents: income.plannedCents - sum(bills) - savings.plannedCents,
      needsBudget: { totalCents, categories: unbilled, uncategorized },
      categories: [...categories(), null].map(group).filter((g) => g.bills.length > 0),
      plannedCents: sum(bills),
      spentCents: spending.reduce((total, s) => total + s.cents, 0),
    };
  };

  const handlers: Record<string, FakeHandler> = {
    budget_month: (request: BudgetMonthRequest) => budgetOf(request.month ?? get<string>("budget_today"), request.owners),
    add_bill: ({ month, amount, ...fields }: NewBill) => {
      const amountCents = billAmount(amount);
      openMonth(month);
      const added: Bill = { ...fields, name: fields.name.trim(), amountCents, id: nextId(Object.values(billStore()).flat()) };
      state.budget_bills = { ...billStore(), [month]: [...(billStore()[month] ?? []), added] };
      return added;
    },
    update_bill: ({ amount, ...fields }: UpdateBillRequest) => {
      const bill = Object.values(billStore()).flat().find((b) => b.id === fields.id);
      if (!bill) throw { kind: "NotFound", message: "That bill no longer exists." };
      const updated: Bill = { ...bill, ...fields, amountCents: amount === undefined ? bill.amountCents : billAmount(amount) };
      changeBills((b) => (b.id === bill.id ? updated : b));
      return updated;
    },
    delete_bill: ({ id }: DeleteBillRequest) => {
      state.budget_bills = Object.fromEntries(Object.entries(billStore()).map(([month, bills]) => [month, bills.filter((b) => b.id !== id)]));
      return null;
    },
    set_planned_amount: ({ month, owner, kind, amount }: SetPlannedAmountRequest) => {
      const amountCents = billAmount(amount);
      const before = { budget_bills: billStore(), budget_plans: planStore() };
      openMonth(month);
      const plans = planStore()[month] ?? [];
      const known = get<Account[]>("list_accounts").find((a) => sameText(a.owner, owner))?.owner ?? plans.find((plan) => sameText(plan.owner, owner))?.owner;
      if (!known) {
        Object.assign(state, before);
        throw { kind: "Validation", message: "Pick an owner from your accounts." };
      }
      const others = plans.filter((plan) => plan.kind !== kind || !sameText(plan.owner, known));
      state.budget_plans = { ...planStore(), [month]: [...others, { owner: known, kind, amountCents }] };
      state.budget_bills = { ...billStore(), [month]: billStore()[month] ?? [] };
      return null;
    },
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
      const bare = (n: string) => n.replace(/\s/g, "");
      const existing = accounts.find((a) => {
        const saved = numbers.get(a.id) ?? get<AccountNumbers>("reveal_account_numbers");
        return bare(saved.accountNumber) === bare(accountNumber) && bare(saved.routingNumber) === bare(routingNumber);
      });
      if (existing) return existing;
      const account: Account = { ...savedFields(fields, accounts), id: nextId(accounts) };
      state.list_accounts = [...accounts, account];
      numbers.set(account.id, { accountNumber, routingNumber });
      return account;
    },
    update_account: ({ accountId, ...fields }: UpdateAccountRequest) => {
      const accounts = get<Account[]>("list_accounts");
      const account: Account = { id: accountId, ...savedFields(fields, accounts.filter((a) => a.id !== accountId)) };
      state.list_accounts = accounts.map((a) => (a.id === accountId ? account : a));
      return account;
    },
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
      const added: Category = { ...request, id: nextId(list), sortOrder: list.length + 1, rowCount: 0, nicknameCount: 0, budgetMonthCount: 0, builtIn: false, cardPayment: request.cardPayment && request.kind === "transfer" };
      state.list_categories = [...list, added];
      return added;
    },
    update_category: (request: UpdateCategoryRequest) => {
      const updated = { ...categories().find((c) => c.id === request.id)!, ...request, cardPayment: request.cardPayment && request.kind === "transfer" };
      state.list_categories = categories().map((c) => (c.id === request.id ? updated : c));
      return updated;
    },
    reorder_categories: (request: ReorderCategoriesRequest) =>
      (state.list_categories = request.ids.map((id, index) => ({ ...categories().find((c) => c.id === id)!, sortOrder: index + 1 }))),
    delete_category: (request: DeleteCategoryRequest) => {
      const gone = categories().find((c) => c.id === request.id)!;
      state.list_categories = categories()
        .filter((c) => c.id !== request.id)
        .map((c) => (c.id === request.replacementId ? { ...c, rowCount: c.rowCount + gone.rowCount, nicknameCount: c.nicknameCount + gone.nicknameCount } : c));
      changeBills((bill) => (bill.categoryId === request.id ? { ...bill, categoryId: request.replacementId } : bill));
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
    delete_nickname_rule: (request: DeleteNicknameRuleRequest) => {
      const list = nicknames().map((n) => ({ ...n, rules: n.rules.filter((r) => r.id !== request.id) }));
      state.list_nicknames = list.filter((n) => n.rules.length > 0);
      return null;
    },
    set_transfer_settings: (request: TransferSettings) => (state.transfer_settings = request),
    list_transfer_links: ({ status, page, pageSize }: FakeTransferListRequest) => {
      const matches = transfers()
        .filter((p) => p.status === status)
        .sort((a, b) => b.from.postedDate.localeCompare(a.from.postedDate) || b.id - a.id);
      const count = (of: FakeTransferStatus) => transfers().filter((p) => p.status === of).length;
      return {
        rows: matches.slice(page * pageSize, (page + 1) * pageSize).map(({ id, amountCents, from, to }) => ({ id, amountCents, from, to })),
        total: matches.length,
        counts: { suggested: count("suggested"), linked: count("linked"), unlinked: count("unlinked"), dismissed: count("dismissed") },
      };
    },
    link_transfer: ({ id }: FakeTransferIdRequest) => {
      const pair = transferWith(id, ["suggested", "unlinked"]);
      if (transfers().some((p) => p.status === "linked" && sharesRow(p, pair)))
        throw { kind: "Validation", message: "One of these rows is already linked." };
      setStatuses((p) => (p.id === id ? "linked" : p.status === "suggested" && sharesRow(p, pair) ? "dismissed" : p.status));
      return null;
    },
    link_transfer_rows: ({ outflowId, inflowId }: FakeTransferRowsRequest) => {
      const refuse = (message: string) => ({ kind: "Validation", message });
      const out = page().rows.find((r) => r.id === outflowId);
      const into = page().rows.find((r) => r.id === inflowId);
      if (!out || !into) throw refuse("That row no longer exists.");
      if (out.accountId === into.accountId) throw refuse("Pick rows from two different accounts.");
      if (out.amountCents >= 0 || into.amountCents <= 0) throw refuse("Pick one sent and one received row.");
      const taken = transfers().some((p) => p.status === "linked" && (p.outflowId === outflowId || p.inflowId === inflowId));
      if (taken || out.linkedAccount || into.linkedAccount) throw refuse("One of these rows is already linked.");
      const saved = transfers().find((p) => p.outflowId === outflowId && p.inflowId === inflowId);
      const side = ({ accountName, postedDate, description }: typeof out) => ({ accountName, postedDate, description });
      const pair: FakeTransfer = saved ?? { id: nextId(transfers()), status: "linked", outflowId, inflowId, amountCents: into.amountCents, from: side(out), to: side(into) };
      if (!saved) state.list_transfer_links = [...transfers(), pair];
      setStatuses((p) => (p.id === pair.id ? "linked" : p.status === "suggested" && sharesRow(p, pair) ? "dismissed" : p.status));
      state.list_transactions = {
        ...page(),
        rows: page().rows.map((r) =>
          r.id === outflowId || r.id === inflowId ? { ...r, category: "Account transfer", linkedAccount: (r.id === outflowId ? into : out).accountName } : r,
        ),
      };
      return null;
    },
    unlink_transfer: ({ id }: FakeTransferIdRequest) => {
      const pair = transferWith(id, ["suggested", "linked"]);
      setStatuses((p) => (p.id === id ? "unlinked" : p.status));
      const linked = transfers().filter((p) => p.status === "linked");
      setStatuses((p) => (p.status === "dismissed" && sharesRow(p, pair) && !linked.some((l) => sharesRow(l, p)) ? "suggested" : p.status));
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
      state.list_csv_layouts = [...layouts, { id: nextId(layouts), name: request.name.trim(), headers, mapping: request.mapping, accountId: null, severalAccounts: false }];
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
    restore_backup: (request: RestoreBackupRequest) => {
      const now = "2026-11-15 14:10:00";
      const folder = get<BackupSettings>("backup_settings").folder;
      const safety: BackupFile = { fileName: "zeni-20261115-141000-safety.zip", path: `${folder}/zeni-20261115-141000-safety.zip`, kind: "safety", createdAt: now, sizeBytes: 1622016 };
      state.list_backups = [safety, ...get<BackupFile[]>("list_backups")];
      state.restored = request.source;
      return null;
    },
    back_up_now: () => {
      const file = get<BackupFile>("back_up_now");
      state.list_backups = [file, ...get<BackupFile[]>("list_backups")];
      return file;
    },

    list_transaction_lines: ({ transactionId }: ListTransactionLinesRequest) => linesOf(transactionId),
    save_transaction_lines: ({ transactionId, lines }: SaveTransactionLinesRequest) => {
      const row = page().rows.find((r) => r.id === transactionId);
      if (!row) throw { kind: "NotFound", message: "That transaction no longer exists." };
      if (row.linkedAccount) throw { kind: "Validation", message: "A transfer can't be split." };
      const saved = lines.map((line, index): TransactionLine => {
        const problem = lineAmountError(line.amount);
        if (problem) throw { kind: "Validation", message: `Line ${index + 1}: ${problem}` };
        const [, sign, whole, fraction = ""] = /^(-?)\$?(\d+)(?:\.(\d+))?$/.exec(line.amount.startsWith("$-") ? `-${line.amount.slice(2)}` : line.amount)!;
        const cents = Number(whole) * 100 + Number(fraction.slice(0, 2).padEnd(2, "0"));
        return { name: line.name, amountCents: sign ? -cents : cents, categoryId: line.categoryId };
      });
      state.list_transaction_lines = { ...lineStore(), [transactionId]: saved };
      const discrepancyCents = saved.length === 0 ? 0 : Math.abs(row.amountCents) - saved.reduce((sum, l) => sum + l.amountCents, 0);
      state.list_transactions = { ...page(), rows: page().rows.map((r) => (r.id === transactionId ? { ...r, lineCount: saved.length, discrepancyCents } : r)) };
      return null;
    },
    list_attachments: ({ transactionId }: ListAttachmentsRequest) => attachmentsOf(transactionId),
    attach_files: ({ transactionId }: AttachFilesRequest) => {
      if (!page().rows.some((r) => r.id === transactionId)) throw { kind: "NotFound", message: "That transaction no longer exists." };
      const result = get<AttachFilesResult>("attach_files");
      const added = result.attached.map((a) => ({ ...a, transactionId }));
      const kept = attachmentsOf(transactionId).filter((a) => !added.some((n) => n.id === a.id));
      setAttachments(transactionId, [...kept, ...added]);
      return result;
    },
    remove_attachment: ({ attachmentId }: AttachmentRequest) => {
      const { transactionId } = findAttachment(attachmentId);
      setAttachments(transactionId, attachmentsOf(transactionId).filter((a) => a.id !== attachmentId));
      return null;
    },
    read_attachment: ({ attachmentId }: AttachmentRequest) => (findAttachment(attachmentId), get<ArrayBuffer>("read_attachment")),
    open_attachment: ({ attachmentId }: AttachmentRequest) => (findAttachment(attachmentId), null),
    list_transactions: (query: TransactionQuery) => {
      const { rows, total } = page();
      const search = query.search?.toLowerCase();
      const amount = query.amount?.replace(/[$,\-\s]/g, "");
      const description = query.description?.trim().toLowerCase();
      const accounts = new Map(get<Account[]>("list_accounts").map((a) => [a.id, a]));
      const matches = rows.filter(
        (row) =>
          (query.accountId === undefined || row.accountId === query.accountId) &&
          (query.accountKind === undefined || accounts.get(row.accountId)?.kind === query.accountKind) &&
          (query.owner === undefined || accounts.get(row.accountId)?.owner === query.owner) &&
          (!query.from || row.postedDate >= query.from) &&
          (!query.to || row.postedDate <= query.to) &&
          (!search || [row.description, row.memo, row.nickname, ...linesOf(row.id).map((l) => l.name)].some((text) => text?.toLowerCase().includes(search))) &&
          (query.categoryId === undefined || row.categoryId === query.categoryId || linesOf(row.id).some((l) => l.categoryId === query.categoryId)) &&
          (!query.uncategorized || row.categoryId === null || linesOf(row.id).some((l) => l.categoryId === null)) &&
          (query.flow === undefined || (query.flow === "out" ? row.amountCents < 0 : row.amountCents > 0)) &&
          (!amount || (Math.abs(row.amountCents) / 100).toFixed(2).includes(amount)) &&
          (!description || [row.description, row.nickname].some((text) => text?.toLowerCase().includes(description))),
      );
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
        query.accountId !== undefined || query.accountKind !== undefined || query.owner !== undefined || query.flow !== undefined || amount || description;
      const start = query.page * query.pageSize;
      return { rows: matches.slice(start, start + query.pageSize), total: filtered ? matches.length : Math.max(total, rows.length) };
    },
    set_transaction_category: (request: SetTransactionCategoryRequest) => {
      setRows([request.transactionId], () => ({ categoryId: request.categoryId, note: request.note }));
      review([request.transactionId]);
      return null;
    },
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
  const ollamaSetters: Record<string, (value: never) => Partial<OllamaSettings>> = {
    set_ollama_port: (request: SetOllamaPortRequest) => ({ port: request.port }),
    set_base_model: (request: SetBaseModelRequest) => ({ baseModel: request.name }),
    set_receipt_model: (request: SetReceiptModelRequest) => ({ receiptModel: request.name }),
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

export function installFakeBackend(initial?: Record<string, unknown>): FakeBackend {
  const backend = createFakeBackend(initial);
  mockIPC((command, args) => backend.handle(command, args));
  return backend;
}
