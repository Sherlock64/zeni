const recoveryCodes = [
  "7K3QD-M9X2A-PZ4TB-HN6WE",
  "Q2V8R-J5C1F-TY7GM-0KD3S",
  "B4NZ6-W8E2H-R1XAP-QM5TJ",
  "H9T3K-C6Y0V-NB2GD-ZP8RW",
  "M1S7E-X4QJA-F3V9K-TD6NB",
  "Y5G2P-R8H0W-KC4MZ-EJ1TQ",
  "D3W9N-T6B1X-QA7HS-VG2KM",
  "Z8C4J-E1M5R-PY3TW-HN0FB",
];

const bankHeaders = ["Transaction ID", "Posting Date", "Effective Date", "Transaction Type", "Amount", "Check Number", "Reference Number", "Description", "Transaction Category", "Type", "Balance", "Memo", "Extended Description", "Posting Status"];
const bankMapping = {
  dateFormat: "MM/DD/YYYY",
  postedDate: 1,
  description: 7,
  amount: { kind: "signed", column: 4 },
  transactionId: 0,
  memo: 12,
  transactionType: 3,
  runningBalance: 10,
  postingStatus: 13,
  bankCategory: 8,
};

export const csvSummary = {
  importId: 4,
  fileName: "checking-2026-10.csv",
  accountId: 1,
  format: "csv",
  added: 25,
  duplicates: 0,
  balanceCheck: "passed",
  ledgerBalanceCents: 1029791,
  expectedBalanceCents: 1029791,
  notPosted: 1,
  reviewSkipped: 2,
  fileBalanceCheck: "passed",
  categorizeNotice: null,
};

export const importSteps: Record<string, unknown> = {
  mapping: {
    step: "needsMapping",
    data: {
      fileName: "checking-2026-10.csv",
      headers: bankHeaders,
      rows: [],
    },
  },
  review: {
    step: "review",
    data: {
      fileName: "checking-2026-10.csv",
      accountId: 1,
      format: "csv",
      pairs: [
        {
          rowIndex: 4,
          newRow: { postedDate: "2026-10-05", amountCents: -4500, description: "CITY WATER UTILITY AUTOPAY" },
          existing: { postedDate: "2026-10-03", amountCents: -4500, description: "CITY WATER UTILITY" },
          existingFileName: "checking-2026-10.ofx",
          existingFormat: "ofx",
        },
        {
          rowIndex: 11,
          newRow: { postedDate: "2026-10-20", amountCents: -3275, description: "SHELL FUEL 0193 SPRINGFIELD" },
          existing: { postedDate: "2026-10-21", amountCents: -3275, description: "SHELL FUEL 0193" },
          existingFileName: "checking-2026-10.ofx",
          existingFormat: "ofx",
        },
      ],
    },
  },
  csv: { step: "imported", data: csvSummary },
  mismatch: { step: "imported", data: { ...csvSummary, notPosted: 0, reviewSkipped: 0, fileBalanceCheck: "mismatch" } },
};

const backupFolder = "/home/user/.local/share/com.sherlock64.zeni/backups";

export const fixtures: Record<string, unknown> = {
  app_info: {
    name: "Zeni",
    version: "7.0.0",
    dbPath: "/home/user/.local/share/com.sherlock64.zeni/zeni.db",
    migrationsApplied: 3,
  },
  complete_setup: { recoveryCodes, keyringSaved: true },
  unlock: null,
  recover: null,
  reset_security: null,
  regenerate_recovery_codes: { codes: [...recoveryCodes].reverse() },
  list_accounts: [
    { id: 1, name: "Checking", kind: "checking", owner: "Sam Rivera", bankName: "Example Community Bank" },
    { id: 2, name: "Joint savings", kind: "savings", owner: "Sam and Alex Rivera", bankName: "Sample Credit Union" },
  ],
  account_delete_counts: { importCount: 2, transactionCount: 41 },
  delete_account: null,
  reveal_account_numbers: { accountNumber: "000123456789", routingNumber: "011000015" },
  import_file: {
    step: "imported",
    data: {
      importId: 3,
      fileName: "checking-2026-10.qfx",
      accountId: 1,
      format: "qfx",
      added: 12,
      duplicates: 3,
      balanceCheck: "passed",
      ledgerBalanceCents: 482317,
      expectedBalanceCents: 482317,
      notPosted: 0,
      reviewSkipped: 0,
      fileBalanceCheck: "notChecked",
      categorizeNotice: null,
    },
  },
  choose_import_account: { step: "imported", data: csvSummary },
  list_imports: [
    {
      id: 3,
      fileName: "checking-2026-10.qfx",
      format: "qfx",
      importedAt: "2026-11-02 18:04:11",
      accountId: 1,
      rowCount: 12,
      ledgerBalanceCents: 482317,
      balanceAsOf: "2026-10-31",
      expectedBalanceCents: 482317,
      balanceCheck: "passed",
      fileBalanceCheck: "notChecked",
    },
    {
      id: 2,
      fileName: "checking-2026-09.ofx",
      format: "ofx",
      importedAt: "2026-10-03 08:41:57",
      accountId: 1,
      rowCount: 23,
      ledgerBalanceCents: 397150,
      balanceAsOf: "2026-09-30",
      expectedBalanceCents: 402150,
      balanceCheck: "mismatch",
      fileBalanceCheck: "notChecked",
    },
    {
      id: 1,
      fileName: "checking-2026-08.qfx",
      format: "qfx",
      importedAt: "2026-09-01 20:15:32",
      accountId: 1,
      rowCount: 22,
      ledgerBalanceCents: 351004,
      balanceAsOf: "2026-08-31",
      expectedBalanceCents: null,
      balanceCheck: "baseline",
      fileBalanceCheck: "notChecked",
    },
  ],
  revert_import: null,
  preview_csv_mapping: [
    { line: 2, postedDate: "2026-10-31", amountCents: -1850, description: "CORNER COFFEE ROASTERS", transactionId: "T-20261031-01", memo: "Card purchase 1234", transactionType: "Debit", runningBalanceCents: 1027941, postingStatus: "Posted", bankCategory: "Dining", error: null },
    { line: 3, postedDate: "2026-10-30", amountCents: 210000, description: "ACME CORP PAYROLL", transactionId: "T-20261030-01", memo: "Direct deposit", transactionType: "Credit", runningBalanceCents: 1029791, postingStatus: "Posted", bankCategory: "Income", error: null },
    { line: 4, postedDate: null, amountCents: null, description: null, transactionId: null, memo: null, transactionType: null, runningBalanceCents: null, postingStatus: null, bankCategory: null, error: "Posting Date: 13/45/2026 isn't a MM/DD/YYYY date." },
    { line: 5, postedDate: "2026-10-28", amountCents: -12000, description: "CITY WATER UTILITY", transactionId: "T-20261028-01", memo: "Autopay ref 88213", transactionType: "Debit", runningBalanceCents: 819791, postingStatus: "Posted", bankCategory: "Utilities", error: null },
    { line: 6, postedDate: "2026-10-27", amountCents: -4599, description: "STREAMFLIX SUBSCRIPTION", transactionId: null, memo: null, transactionType: "Debit", runningBalanceCents: 831791, postingStatus: "Pending", bankCategory: "Entertainment", error: null },
  ],
  save_csv_layout: { step: "imported", data: csvSummary },
  commit_import: csvSummary,
  cancel_import: null,
  delete_csv_layout: null,
  list_csv_layouts: [
    { id: 1, name: "Example Community Bank", headers: bankHeaders.map((h) => h.toLowerCase()), mapping: bankMapping, accountId: 1, severalAccounts: false },
    {
      id: 2,
      name: "Sample card (debit and credit)",
      headers: ["date", "description", "debit", "credit", "balance"],
      mapping: {
        dateFormat: "YYYY-MM-DD",
        postedDate: 0,
        description: 1,
        amount: { kind: "split", debit: 2, credit: 3 },
        transactionId: null,
        memo: null,
        transactionType: null,
        runningBalance: 4,
        postingStatus: null,
        bankCategory: null,
      },
      accountId: null,
      severalAccounts: true,
    },
  ],
  list_transactions: {
    rows: [
      { id: 101, importId: 1, accountId: 1, accountName: "Checking", postedDate: "2026-10-31", amountCents: -1850, description: "CORNER COFFEE ROASTERS", memo: "Card purchase 1234", transactionType: "POS", runningBalanceCents: null, nickname: "Corner Coffee", categoryId: 5, category: "Dining out", setBy: "model", reviewed: false, note: null, linkedAccount: null, lineCount: 0, attachmentCount: 2, discrepancyCents: 0 },
      { id: 70, importId: 1, accountId: 1, accountName: "Checking", postedDate: "2026-10-30", amountCents: -120000, description: "CARD PAYMENT", memo: null, transactionType: null, runningBalanceCents: null, nickname: null, categoryId: null, category: "Account transfer", setBy: "transfer", reviewed: true, note: null, linkedAccount: "Credit card", lineCount: 0, attachmentCount: 0, discrepancyCents: 0 },
      { id: 102, importId: 1, accountId: 1, accountName: "Checking", postedDate: "2026-10-30", amountCents: -15000, description: "WALMART SUPERCENTER", memo: null, transactionType: null, runningBalanceCents: null, nickname: null, categoryId: null, category: null, setBy: null, reviewed: false, note: null, linkedAccount: null, lineCount: 2, attachmentCount: 0, discrepancyCents: 9352 },
      { id: 103, importId: 1, accountId: 1, accountName: "Checking", postedDate: "2026-10-29", amountCents: -20000, description: "COSTCO WHOLESALE", memo: null, transactionType: null, runningBalanceCents: null, nickname: null, categoryId: null, category: null, setBy: null, reviewed: false, note: null, linkedAccount: null, lineCount: 2, attachmentCount: 0, discrepancyCents: -1500 },
      { id: 100, importId: 1, accountId: 1, accountName: "Checking", postedDate: "2026-10-30", amountCents: 245000, description: "ACME CORP PAYROLL", memo: "Direct deposit", transactionType: "DIRECTDEP", runningBalanceCents: null, nickname: "Paycheck", categoryId: 19, category: "Paycheck", setBy: "nickname", reviewed: true, note: null, linkedAccount: null, lineCount: 0, attachmentCount: 0, discrepancyCents: 0 },
      { id: 99, importId: 1, accountId: 1, accountName: "Checking", postedDate: "2026-10-29", amountCents: -8642, description: "GREENLEAF MARKET #42", memo: null, transactionType: null, runningBalanceCents: null, nickname: null, categoryId: 4, category: "Groceries", setBy: "model", reviewed: false, note: null, linkedAccount: null, lineCount: 0, attachmentCount: 0, discrepancyCents: 0 },
      { id: 98, importId: 1, accountId: 1, accountName: "Checking", postedDate: "2026-10-28", amountCents: -12000, description: "CITY WATER UTILITY", memo: "Autopay ref 88213", transactionType: null, runningBalanceCents: null, nickname: "Water bill", categoryId: 2, category: "Utilities", setBy: "nickname", reviewed: true, note: null, linkedAccount: null, lineCount: 0, attachmentCount: 0, discrepancyCents: 0 },
      { id: 97, importId: 1, accountId: 1, accountName: "Checking", postedDate: "2026-10-27", amountCents: -4599, description: "STREAMFLIX SUBSCRIPTION", memo: null, transactionType: null, runningBalanceCents: null, nickname: "Streamflix", categoryId: 9, category: "Subscriptions", setBy: "nickname", reviewed: true, note: null, linkedAccount: null, lineCount: 0, attachmentCount: 0, discrepancyCents: 0 },
      { id: 96, importId: 1, accountId: 1, accountName: "Checking", postedDate: "2026-10-26", amountCents: -6000, description: "ATM WITHDRAWAL 5TH AVE", memo: "Fee waived", transactionType: null, runningBalanceCents: null, nickname: null, categoryId: 17, category: "Cash and checks", setBy: "user", reviewed: true, note: "Cash for the farmers market", linkedAccount: null, lineCount: 0, attachmentCount: 0, discrepancyCents: 0 },
      { id: 95, importId: 1, accountId: 1, accountName: "Checking", postedDate: "2026-10-24", amountCents: 1525, description: "REFUND PAPER & INK CO", memo: null, transactionType: null, runningBalanceCents: null, nickname: null, categoryId: 8, category: "Shopping", setBy: "model", reviewed: true, note: null, linkedAccount: null, lineCount: 0, attachmentCount: 0, discrepancyCents: 0 },
      { id: 94, importId: 1, accountId: 1, accountName: "Checking", postedDate: "2026-10-22", amountCents: -185000, description: "MAPLE STREET APARTMENTS", memo: "Rent October", transactionType: null, runningBalanceCents: null, nickname: "Rent", categoryId: 1, category: "Housing", setBy: "nickname", reviewed: true, note: null, linkedAccount: null, lineCount: 0, attachmentCount: 0, discrepancyCents: 0 },
      { id: 93, importId: 1, accountId: 1, accountName: "Checking", postedDate: "2026-10-20", amountCents: -3275, description: "SHELL FUEL 0193", memo: null, transactionType: null, runningBalanceCents: null, nickname: null, categoryId: 6, category: "Gas and fuel", setBy: "model", reviewed: false, note: null, linkedAccount: null, lineCount: 0, attachmentCount: 0, discrepancyCents: 0 },
      { id: 92, importId: 1, accountId: 1, accountName: "Checking", postedDate: "2026-10-18", amountCents: -2210, description: "PIZZERIA NAPOLI", memo: null, transactionType: null, runningBalanceCents: null, nickname: null, categoryId: 5, category: "Dining out", setBy: "model", reviewed: false, note: null, linkedAccount: null, lineCount: 0, attachmentCount: 0, discrepancyCents: 0 },
      { id: 91, importId: 1, accountId: 1, accountName: "Checking", postedDate: "2026-10-16", amountCents: -15000, description: "TRANSFER TO SAVINGS", memo: "Online transfer", transactionType: null, runningBalanceCents: null, nickname: null, categoryId: 21, category: "Savings transfer", setBy: "user", reviewed: true, note: null, linkedAccount: null, lineCount: 0, attachmentCount: 0, discrepancyCents: 0 },
      { id: 90, importId: 1, accountId: 2, accountName: "Joint savings", postedDate: "2026-10-15", amountCents: 312, description: "INTEREST PAYMENT", memo: null, transactionType: null, runningBalanceCents: null, nickname: null, categoryId: null, category: null, setBy: null, reviewed: false, note: null, linkedAccount: null, lineCount: 0, attachmentCount: 0, discrepancyCents: 0 },
    ],
    total: 60,
  },
  list_transaction_lines: {
    "102": [
      { name: "Paper towels", amountCents: 1999, categoryId: 8 },
      { name: "Bananas", amountCents: 3649, categoryId: 4 },
    ],
    "103": [
      { name: "Bulk groceries", amountCents: 14500, categoryId: 4 },
      { name: "Tires", amountCents: 7000, categoryId: null },
    ],
  },
  list_attachments: {
    "101": [
      { id: 1, transactionId: 101, name: "receipt.jpg", kind: "image", sizeBytes: 482113 },
      { id: 2, transactionId: 101, name: "statement.pdf", kind: "pdf", sizeBytes: 90412 },
    ],
  },
  attach_files: { attached: [], refused: [] },
  read_attachment: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).buffer,
  open_attachment: null,
};

const backups = [
  { fileName: "zeni-20261115-090012-daily.db", kind: "daily", createdAt: "2026-11-15 09:00:12", sizeBytes: 1843200 },
  { fileName: "zeni-20261114-183045-manual.db", kind: "manual", createdAt: "2026-11-14 18:30:45", sizeBytes: 1839104 },
  { fileName: "zeni-20261113-080005-pre-update.db", kind: "preUpdate", createdAt: "2026-11-13 08:00:05", sizeBytes: 1810432 },
  { fileName: "zeni-20261112-150301-pre-revert.db", kind: "preRevert", createdAt: "2026-11-12 15:03:01", sizeBytes: 1802240 },
  { fileName: "zeni-20261102-101500-safety.db", kind: "safety", createdAt: "2026-11-02 10:15:00", sizeBytes: 1622016 },
].map((file) => ({ ...file, path: `${backupFolder}/${file.fileName}` }));

const backupSettings = {
  folder: backupFolder,
  isDefaultFolder: true,
  keepAutomatic: 14,
  dailyWarning:
    new URLSearchParams(globalThis.location?.search).get("dailyWarning") === "1"
      ? "The backup folder /media/usb/zeni-backups doesn't exist."
      : null,
};

Object.assign(fixtures, {
  backup_settings: backupSettings,
  choose_backup_folder: { ...backupSettings, folder: "/media/usb/zeni-backups", isDefaultFolder: false },
  set_backup_retention: backupSettings,
  back_up_now: { ...backups[1], fileName: "zeni-20261115-140322-manual.db", createdAt: "2026-11-15 14:03:22", path: `${backupFolder}/zeni-20261115-140322-manual.db` },
  list_backups: backups,
  pick_restore_file: { fileName: "zeni-copy.db", path: "/home/user/Documents/zeni-copy.db", kind: "other", createdAt: "2026-10-30 21:12:05", sizeBytes: 1720320 },
  restore_backup: null,
  undo_restore: null,
});

const upToDate = { checksEnabled: true, checking: false, last: { date: "2026-11-15", result: { state: "upToDate" } }, banner: null };
const newer = { version: "7.1.0", url: "https://github.com/Sherlock64/zeni/releases/tag/v7.1.0" };
const notes = [
  { version: "7.1.0", lines: ["Zeni now shows spending by month.", "- Monthly totals on the Transactions page.", "- Export a month as CSV."] },
  { version: "7.0.0", lines: ["- Zeni now tells you when an update is out.", "- A backup is taken before an update changes your data.", "- See what changed in Settings > About."] },
];
Object.assign(fixtures, {
  startup_status: { state: "ready" },
  continue_startup: { state: "ready" },
  update_status: upToDate,
  check_for_updates: upToDate,
  dismiss_update: upToDate,
  set_update_checks: { ...upToDate, checksEnabled: false },
  release_notes: { pending: [], all: notes },
  acknowledge_release_notes: null,
});

const nicknames = [
  { name: "Corner Coffee", matchCount: 9, lastMatched: "2026-10-31", rules: [{ mode: "exact", field: "description", pattern: "CORNER COFFEE ROASTERS", matchCount: 9, lastMatched: "2026-10-31" }] },
  { name: "Gym membership", matchCount: 4, lastMatched: "2026-05-02", stale: true, rules: [{ mode: "contains", field: "description", pattern: "ironworks gym", matchCount: 4, lastMatched: "2026-05-02" }] },
  { name: "Holiday shopping", enabled: false, matchCount: 0, lastMatched: null, stale: true, rules: [{ mode: "contains", field: "description", pattern: "gift barn", matchCount: 0, lastMatched: null }] },
  { name: "Home insurance", staleExempt: true, matchCount: 1, lastMatched: "2026-03-15", rules: [{ mode: "exact", field: "description", pattern: "SAFEHARBOR INSURANCE ANNUAL", matchCount: 1, lastMatched: "2026-03-15" }] },
  { name: "Parking", matchCount: 0, lastMatched: null, stale: true, rules: [{ mode: "regex", field: "description", pattern: "^park(ing)? \\d+", matchCount: 0, lastMatched: null }] },
  {
    name: "Paycheck",
    defaultCategoryId: 19,
    matchCount: 3,
    lastMatched: "2026-10-30",
    rules: [
      { mode: "exact", field: "description", pattern: "ACME CORP PAYROLL", matchCount: 2, lastMatched: "2026-10-30" },
      { mode: "contains", field: "memo", pattern: "direct deposit", matchCount: 1, lastMatched: "2026-09-30" },
    ],
  },
  { name: "Rent", defaultCategoryId: 1, matchCount: 3, lastMatched: "2026-10-22", rules: [{ mode: "exact", field: "description", pattern: "MAPLE STREET APARTMENTS", matchCount: 3, lastMatched: "2026-10-22" }] },
  { name: "Streamflix", defaultCategoryId: 9, matchCount: 3, lastMatched: "2026-10-27", rules: [{ mode: "contains", field: "description", pattern: "streamflix", matchCount: 3, lastMatched: "2026-10-27" }] },
  { name: "Water bill", defaultCategoryId: 2, matchCount: 3, lastMatched: "2026-10-28", rules: [{ mode: "exact", field: "description", pattern: "CITY WATER UTILITY", matchCount: 3, lastMatched: "2026-10-28" }] },
].map((nickname, index) => {
  const id = index + 1;
  const rules = nickname.rules.map((rule, ruleIndex) => ({ ...rule, id: id * 10 + ruleIndex, nicknameId: id }));
  return { enabled: true, staleExempt: false, stale: false, defaultCategoryId: null, ...nickname, id, rules };
});

Object.assign(fixtures, {
  list_nicknames: nicknames,
  save_nickname_rule: nicknames[0],
  count_rule_matches: 12,
  update_nickname: nicknames[0],
  delete_nickname: null,
  update_nickname_rule: nicknames[0],
  delete_nickname_rule: null,
  nickname_settings: { staleDays: 90 },
  set_nickname_stale_days: { staleDays: 90 },
  transfer_settings: { autoLink: true },
  set_transfer_settings: { autoLink: true },
});

const starterCategories: [string, string, string, number][] = [
  ["Housing", "spending", "Rent or mortgage, HOA fees, renter's or home insurance", 3],
  ["Utilities", "spending", "Electricity, gas, water, sewer and trash", 3],
  ["Phone and internet", "spending", "Mobile phone, home internet and cable", 2],
  ["Groceries", "spending", "Supermarkets and grocery stores; food to cook at home", 8],
  ["Dining out", "spending", "Restaurants, cafes, coffee shops, takeout and delivery", 11],
  ["Gas and fuel", "spending", "Gas stations and EV charging", 4],
  ["Transportation", "spending", "Car payments, auto insurance, repairs, parking, tolls, transit, rideshare", 1],
  ["Shopping", "spending", "General merchandise, online orders, clothing, electronics, household goods", 5],
  ["Subscriptions", "spending", "Streaming, music, software and other recurring memberships", 3],
  ["Entertainment", "spending", "Movies, events, games and hobbies", 0],
  ["Health and fitness", "spending", "Doctor, dentist, pharmacy and gym memberships", 2],
  ["Personal care", "spending", "Haircuts, cosmetics and toiletries", 0],
  ["Insurance", "spending", "Health, life and other premiums not tied to home or car", 1],
  ["Travel", "spending", "Flights, hotels and vacation rentals", 0],
  ["Gifts and donations", "spending", "Presents and charitable giving", 1],
  ["Fees and interest", "spending", "Bank fees, ATM fees, late fees and interest charges", 1],
  ["Cash and checks", "spending", "ATM withdrawals and checks whose purpose is unknown", 2],
  ["Other spending", "spending", "Spending that fits no other category", 0],
  ["Paycheck", "income", "Salary and wages from an employer", 3],
  ["Other income", "income", "Interest, dividends, tax refunds and money received", 1],
  ["Savings transfer", "transfer", "Money moved to or from your own savings account", 2],
  ["Credit card payment", "transfer", "Payments to your own credit card account", 0],
];
const categories = starterCategories.map(([name, kind, description, rowCount], index) => ({
  id: index + 1,
  name,
  description,
  kind,
  sortOrder: index + 1,
  rowCount,
  nicknameCount: nicknames.filter((nickname) => nickname.defaultCategoryId === index + 1).length,
  budgetMonthCount: 0,
  builtIn: false,
  cardPayment: name === "Credit card payment",
}));

const transactionRows = (fixtures.list_transactions as { rows: { id: number }[] }).rows;
const row = (id: number) => transactionRows.find((r) => r.id === id);
const reviewGroups = [
  {
    categoryId: 4,
    category: "Groceries",
    rows: [
      row(99),
      { id: 60, importId: 1, accountId: 2, accountName: "Joint savings", postedDate: "2026-10-12", amountCents: -5630, description: "FRESH MART #12", memo: null, transactionType: null, runningBalanceCents: null, nickname: null, categoryId: 4, category: "Groceries", setBy: "model", reviewed: false, note: null },
      ...Array.from({ length: 30 }, (_, i) => ({
        id: 300 - i,
        importId: 1,
        accountId: 1,
        accountName: "Checking",
        postedDate: `2026-09-${String(30 - i).padStart(2, "0")}`,
        amountCents: -(1200 + i * 137),
        description: ["FRESH MART #12", "GREENLEAF MARKET #42", "CORNER BAKERY"][i % 3],
        memo: null,
        transactionType: null,
        runningBalanceCents: null,
        nickname: null,
        categoryId: 4,
        category: "Groceries",
        setBy: "model",
        reviewed: false,
        note: null,
      })),
    ],
  },
  { categoryId: 5, category: "Dining out", rows: [row(101), row(92)] },
  { categoryId: 6, category: "Gas and fuel", rows: [row(93)] },
];

const recommended = [
  { name: "phi4-mini", sizeBytes: 2491876774, note: "Best pick: 51 of 52 sample rows right, about 0.4 s a row.", installed: true },
  { name: "qwen2.5:3b", sizeBytes: 1929912432, note: "Smallest download: 46 of 52 right, about 0.4 s a row.", installed: false },
  { name: "gemma3:4b", sizeBytes: 3350272403, note: "Slower alternative: 44 of 52 right, about 1.8 s a row.", installed: false },
];
const receiptRecommended = [
  { name: "qwen3.5:4b", sizeBytes: 3400000000, note: "Default pick: reads rotated and long receipts.", installed: false },
  { name: "qwen3-vl:4b-instruct", sizeBytes: 3300000000, note: "Alternative reader.", installed: false },
  { name: "ministral-3:3b", sizeBytes: 3000000000, note: "Smallest download.", installed: false },
];
const ollamaSettings = { port: 11434, baseModel: "phi4-mini", autoCategorize: true, examplesPerCategory: 5, allowOverWindow: false, receiptModel: null };
const idleJob = { running: null, last: null, waiting: null };
const categorizing = { running: { kind: "categorizeNow", label: "Categorize now", done: 18, total: 42 }, last: null };

Object.assign(fixtures, {
  list_categories: categories,
  add_category: { ...categories[21], id: 23, name: "Pets", description: "Food, vet and grooming", kind: "spending", sortOrder: 23, rowCount: 0, nicknameCount: 0, budgetMonthCount: 0, builtIn: false, cardPayment: false },
  budget_today: "2026-10",
  budget_plans: {
    "2026-10": [
      { owner: "Sam Rivera", kind: "savings", amountCents: 50000 },
      { owner: "Sam and Alex Rivera", kind: "savings", amountCents: 40000 },
      { owner: "Sam Rivera", kind: "income", amountCents: 420000 },
      { owner: "Sam and Alex Rivera", kind: "income", amountCents: 180000 },
    ],
  },
  budget_real: {
    "2026-10": [
      { owner: "Sam Rivera", savedCents: 0, receivedCents: 412500 },
      { owner: "Sam and Alex Rivera", savedCents: 35000, receivedCents: 180000 },
    ],
  },
  budget_bills: {
    "2026-10": [
      { id: 1, name: "Rent", billType: "need", owner: "Sam Rivera", amountCents: 185000, categoryId: 1 },
      { id: 2, name: "Electricity", billType: "need", owner: "Sam Rivera", amountCents: 9000, categoryId: 2 },
      { id: 3, name: "Water", billType: "need", owner: "Sam and Alex Rivera", amountCents: 4500, categoryId: 2 },
      { id: 4, name: "Weekly shop", billType: "need", owner: "Sam and Alex Rivera", amountCents: 12000, categoryId: 4 },
      { id: 5, name: "Music", billType: "want", owner: "Sam Rivera", amountCents: 1200, categoryId: 9 },
      { id: 6, name: "Movies and series", billType: "want", owner: "Sam and Alex Rivera", amountCents: 1599, categoryId: 9 },
      { id: 7, name: "Visa", billType: "need", owner: "Sam Rivera", amountCents: 30000, categoryId: 22 },
      { id: 8, name: "Old gym", billType: "want", owner: "Sam Rivera", amountCents: 3000, categoryId: null },
    ],
  },
  budget_spending: {
    "2026-10": [
      { categoryId: 1, cents: 185000, owner: "Sam Rivera" },
      { categoryId: 2, cents: 9000, owner: "Sam Rivera" },
      { categoryId: 2, cents: 4120, owner: "Sam and Alex Rivera" },
      { categoryId: 3, cents: 8500, owner: "Sam Rivera" },
      { categoryId: 4, cents: 14272, owner: "Sam and Alex Rivera" },
      { categoryId: 5, cents: 18745, owner: "Sam and Alex Rivera" },
      { categoryId: 6, cents: 9630, owner: "Sam Rivera" },
      { categoryId: 8, cents: 6475, owner: "Sam Rivera" },
      { categoryId: 9, cents: 1200, owner: "Sam Rivera" },
      { categoryId: 9, cents: 1599, owner: "Sam and Alex Rivera" },
      { categoryId: 14, cents: 21050, owner: "Sam and Alex Rivera" },
      { categoryId: 17, cents: 6000, owner: "Sam Rivera" },
      { categoryId: 22, cents: 27500, owner: "Sam Rivera" },
      { categoryId: null, cents: 23000, count: 2, owner: "Sam Rivera" },
      { categoryId: null, cents: 12000, count: 1, owner: "Sam and Alex Rivera" },
    ],
  },
  update_category: categories[3],
  reorder_categories: categories,
  delete_category: null,
  set_transaction_category: null,
  set_transactions_category: 11,
  ollama_settings: ollamaSettings,
  set_ollama_port: ollamaSettings,
  set_base_model: ollamaSettings,
  set_receipt_model: ollamaSettings,
  set_auto_categorize: ollamaSettings,
  set_examples_per_category: ollamaSettings,
  set_allow_over_window: ollamaSettings,
  ollama_status: {
    reachable: true,
    version: "0.12.6",
    installed: [
      { name: "phi4-mini:latest", sizeBytes: 2491876774 },
      { name: "zeni-2:latest", sizeBytes: 2491877102 },
    ],
    recommended,
    receiptRecommended,
  },
  start_model_download: { running: { kind: "download", label: "Download qwen2.5:3b", done: 0, total: 1929912432 }, last: null },
  job_status: idleJob,
  start_transfer_scan: { finished: true },
  list_transfer_links: [
    { id: 1, status: "suggested", outflowId: 91, inflowId: 201, amountCents: 15000, from: { accountName: "Checking", postedDate: "2026-10-16", description: "TRANSFER TO SAVINGS" }, to: { accountName: "Joint savings", postedDate: "2026-10-16", description: "TRANSFER FROM CHECKING" } },
    { id: 2, status: "suggested", outflowId: 80, inflowId: 202, amountCents: 50000, from: { accountName: "Checking", postedDate: "2026-10-05", description: "ONLINE TRANSFER 5521" }, to: { accountName: "Joint savings", postedDate: "2026-10-06", description: "DEPOSIT FROM CHECKING" } },
    { id: 3, status: "linked", outflowId: 70, inflowId: 203, amountCents: 120000, from: { accountName: "Checking", postedDate: "2026-09-28", description: "CARD PAYMENT" }, to: { accountName: "Credit card", postedDate: "2026-09-29", description: "PAYMENT RECEIVED" } },
    { id: 4, status: "unlinked", outflowId: 60, inflowId: 204, amountCents: 4000, from: { accountName: "Checking", postedDate: "2026-09-12", description: "CASH APP" }, to: { accountName: "Joint savings", postedDate: "2026-09-12", description: "MOBILE DEPOSIT" } },
    { id: 5, status: "dismissed", outflowId: 70, inflowId: 205, amountCents: 120000, from: { accountName: "Checking", postedDate: "2026-09-28", description: "CARD PAYMENT" }, to: { accountName: "Joint savings", postedDate: "2026-09-30", description: "TRANSFER IN" } },
  ],
  link_transfer: null,
  link_transfer_rows: null,
  unlink_transfer: null,
  cancel_job: null,
  clear_job_outcome: null,
  start_categorize: categorizing,
  review_groups: reviewGroups,
  unreviewed_count: reviewGroups.reduce((sum, group) => sum + group.rows.length, 0),
  mark_reviewed: null,
  list_builds: [
    { id: 2, name: "zeni-2", baseModel: "phi4-mini", createdAt: "2026-11-10 19:22:04", exampleCount: 41, active: true, outOfDate: true },
    { id: 1, name: "zeni-1", baseModel: "phi4-mini", createdAt: "2026-11-03 08:15:47", exampleCount: 27, active: false, outOfDate: true },
  ],
  build_preview: { windowTokens: 4096, fit: 110, total: 110 },
  start_build: { running: { kind: "build", label: "Build zeni-3", done: 0, total: 0 }, last: null },
  activate_build: null,
  delete_build: null,
  spending_summary: {
    categories: [
      { categoryId: 1, name: "Housing", kind: "spending", count: 1, spendingCents: 185000, incomeCents: 0 },
      { categoryId: 4, name: "Groceries", kind: "spending", count: 2, spendingCents: 14272, incomeCents: 0 },
      { categoryId: 19, name: "Paycheck", kind: "income", count: 1, spendingCents: 0, incomeCents: 245000 },
      { categoryId: 21, name: "Savings transfer", kind: "transfer", count: 1, spendingCents: 0, incomeCents: 0 },
    ],
    uncategorizedCount: 1,
    uncategorizedCents: 312,
  },
});

export const variants: Record<string, Record<string, Record<string, unknown>>> = {
  categories: { empty: { list_categories: [] } },
  budget: {
    empty: { budget_bills: {} },
    goneOwner: {
      budget_bills: {
        "2026-10": [
          { id: 1, name: "Rent", billType: "need", owner: "Sam Rivera", amountCents: 185000, categoryId: 1 },
          { id: 2, name: "Gym", billType: "want", owner: "Jordan Rivera", amountCents: 3000, categoryId: 10 },
        ],
      },
    },
    needsLong: {
      list_categories: categories.map((category) =>
        category.id === 7 ? { ...category, name: "Transportation, parking, tolls, transit passes and every other way of getting around town" } : category,
      ),
      budget_bills: { "2026-10": [{ id: 1, name: "Rent", billType: "need", owner: "Sam Rivera", amountCents: 185000, categoryId: 1 }] },
      budget_spending: {
        "2026-10": [
          { categoryId: 1, cents: 185000 },
          ...Array.from({ length: 17 }, (_, index) => ({ categoryId: index + 2, cents: index === 5 ? 123456789 : 45000 - index * 1999 })),
          { categoryId: 22, cents: 27500 },
          { categoryId: null, cents: 98765, count: 128 },
        ],
      },
    },
    noOwner: {
      list_accounts: [
        { id: 1, name: "Checking", kind: "checking", owner: "", bankName: "Example Community Bank" },
        { id: 2, name: "Joint savings", kind: "savings", owner: "Sam and Alex Rivera", bankName: "Sample Credit Union" },
      ],
    },
    long: {
      budget_bills: {
        "2026-10": Array.from({ length: 24 }, (_, index) => ({
          id: index + 1,
          name: index % 5 ? `Bill number ${index + 1}` : `A bill with a very long name that wraps over several lines, number ${index + 1}`,
          billType: index % 2 ? "want" : "need",
          owner: index % 3 ? "Sam Rivera" : "An owner with a remarkably long name, on no account any more",
          amountCents: index % 4 ? 1234567 : 100000000000,
          categoryId: 1 + Math.floor(index / 3),
        })),
      },
    },
    overPlan: {
      budget_plans: {
        "2026-10": [
          { owner: "Sam Rivera", kind: "savings", amountCents: 90000 },
          { owner: "Sam and Alex Rivera", kind: "savings", amountCents: 40000 },
          { owner: "Jordan Rivera", kind: "savings", amountCents: 20000 },
          { owner: "Sam Rivera", kind: "income", amountCents: 150000 },
          { owner: "Sam and Alex Rivera", kind: "income", amountCents: 50000 },
        ],
      },
      budget_real: {
        "2026-10": [
          { owner: "Sam Rivera", savedCents: 0, receivedCents: 162500 },
          { owner: "Sam and Alex Rivera", savedCents: -125000, receivedCents: -2500 },
        ],
      },
    },
  },
  review: { empty: { review_groups: [], unreviewed_count: 0 } },
  builds: { empty: { list_builds: [] } },
  preview: {
    trimmed: { build_preview: { windowTokens: 4096, fit: 29, total: 110 } },
    override: {
      build_preview: { windowTokens: 4096, fit: 29, total: 110 },
      ollama_settings: { ...ollamaSettings, allowOverWindow: true },
      set_allow_over_window: { ...ollamaSettings, allowOverWindow: true },
    },
  },
  job: {
    categorizing: { job_status: categorizing },
    recategorizing: { job_status: { running: { kind: "recategorizeAll", label: "Recategorize all", done: 120, total: 310 }, last: null } },
    afterImport: { job_status: { running: { kind: "afterImport", label: "Categorizing new rows", done: 4, total: 25 }, last: null } },
    download: { job_status: fixtures.start_model_download },
    downloadHalf: { job_status: { running: { kind: "download", label: "Download qwen2.5:3b", done: 812000000, total: 1929912432 }, last: null } },
    build: { job_status: fixtures.start_build },
    summary: {
      job_status: { running: null, last: { kind: "categorizeNow", label: "Categorize now", cancelled: false, error: null, summary: { categorized: 38, couldntCategorize: 3, notReached: 0 } } },
    },
    cancelled: {
      job_status: { running: null, last: { kind: "recategorizeAll", label: "Recategorize all", cancelled: true, error: null, summary: { categorized: 120, couldntCategorize: 2, notReached: 188 } } },
    },
    failed: {
      job_status: {
        running: null,
        last: { kind: "categorizeNow", label: "Categorize now", cancelled: false, error: "Ollama isn't running on port 11434. Start it with `ollama serve`.", summary: { categorized: 12, couldntCategorize: 0, notReached: 30 } },
      },
    },
    timedOut: {
      job_status: {
        running: null,
        last: { kind: "categorizeNow", label: "Categorize now", cancelled: false, error: "Ollama didn't answer within 2 minutes. Restart Ollama and try again.", summary: { categorized: 12, couldntCategorize: 0, notReached: 30 } },
      },
    },
    downloaded: { job_status: { running: null, last: { kind: "download", label: "Download qwen2.5:3b", cancelled: false, error: null, summary: null } } },
  },
  ollama: {
    unreachable: { ollama_status: { reachable: false, version: null, installed: [], recommended: recommended.map((model) => ({ ...model, installed: false })), receiptRecommended: receiptRecommended.map((model) => ({ ...model, installed: false })) } },
    noModel: { ollama_settings: { ...ollamaSettings, baseModel: null } },
    autoOff: { ollama_settings: { ...ollamaSettings, autoCategorize: false } },
  },
  startup: {
    backupFailed: { startup_status: { state: "backupFailed", reason: "The backup folder /media/usb/zeni-backups doesn't exist." } },
    newerData: { startup_status: { state: "newerData", version: "7.1.0" } },
    newerUnknown: { startup_status: { state: "newerData", version: null } },
  },
  update: {
    newer: { update_status: { ...upToDate, last: { date: "2026-11-15", result: { state: "newer", ...newer } }, banner: newer } },
    failed: { update_status: { ...upToDate, last: { date: "2026-11-15", result: { state: "failed", reason: "Couldn't reach GitHub: connection timed out" } } } },
    never: { update_status: { ...upToDate, last: null } },
    checking: { update_status: { ...upToDate, checking: true } },
    off: { update_status: { ...upToDate, checksEnabled: false } },
  },
  notes: { pending: { release_notes: { pending: notes, all: notes } } },
  notice: {
    ollama: { commit_import: { ...csvSummary, categorizeNotice: "Imported. Categorizing didn't start: Ollama isn't running." } },
  },
};

fixtures.update_csv_layout = (fixtures.list_csv_layouts as unknown[])[0];

export function securityStatus(params: URLSearchParams) {
  const keyringSaved = params.get("keyringSaved") !== "false";
  switch (params.get("status")) {
    case "needsSetup":
      return { state: "needsSetup", defaultOwner: "sam" };
    case "locked":
      return { state: "locked", reason: params.get("reason") ?? "keyringLocked", canUndoRestore: params.get("undo") === "1" };
    default:
      return { state: "unlocked", keyringSaved, recoveryCodesLeft: Number(params.get("codesLeft") ?? 8) };
  }
}

export const errorMessages: Record<string, string> = {
  WrongPassword: "That master password is incorrect.",
  InvalidRecoveryCode: "That recovery code isn't valid or was already used.",
  Locked: "Unlock Zeni first.",
  NotFound: "No account with that id.",
  Crypto: "A stored value failed to decrypt.",
  Validation: "Choose a different column for each role.",
  Backup: "Couldn't open the restored backup: Permission denied (os error 13). Putting your data back failed too, so your data is in the safety copy zeni-20261102-101500-safety.db in the backup folder.",
  "undo_restore:Backup": "That file is damaged, so it can't be restored. The restored data is still in place.",
  "backup_settings:Database": "error returned from database: (code: 5) database is locked",
  Import: "Zeni only imports US dollar statements; this file is in EUR.",
  Busy: "Categorize now is running. Wait for it to finish or cancel it.",
  "update_category:Busy": "Wait for categorizing to finish.",
  Ollama: "Ollama isn't running on port 11434. Start it with `ollama serve`.",
  "start_categorize:Ollama": "Pick a model in Settings first.",
  "add_category:Validation": "Enter a category name.",
  "set_transaction_category:NotFound": "That category no longer exists.",
  "update_nickname:NotFound": "That category no longer exists.",
  "save_nickname_rule:NotFound": "That category no longer exists.",
};
