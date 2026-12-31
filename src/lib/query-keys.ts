import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { SecurityStatus } from "@/types/bindings/SecurityStatus";
import type { QueryChange } from "@/types/ui";

export const LEDGER_KEY = ["ledger"] as const;
export const TRANSACTIONS_KEY = [...LEDGER_KEY, "list_transactions"] as const;
export const CATEGORIES_KEY = [...LEDGER_KEY, "list_categories"] as const;
export const NICKNAMES_KEY = [...LEDGER_KEY, "list_nicknames"] as const;
export const REVIEW_GROUPS_KEY = [...LEDGER_KEY, "review_groups"] as const;
export const UNREVIEWED_COUNT_KEY = [...LEDGER_KEY, "unreviewed_count"] as const;
export const BUDGET_KEY = [...LEDGER_KEY, "budget_month"] as const;
export const BILL_CHANGE_KEY = ["update_bill"] as const;
export const RULE_MATCHES_KEY = [...LEDGER_KEY, "count_rule_matches"] as const;

export const OLLAMA_KEY = ["ollama"] as const;
export const OLLAMA_STATUS_KEY = [...OLLAMA_KEY, "ollama_status"] as const;
export const BUILDS_KEY = [...OLLAMA_KEY, "list_builds"] as const;
export const BUILD_PREVIEW_KEY = [...OLLAMA_KEY, "build_preview"] as const;

export const SECURITY_STATUS_KEY = ["security_status"] as const;
export const APP_INFO_KEY = ["app_info"] as const;
export const ACCOUNTS_KEY = ["list_accounts"] as const;
export const IMPORTS_KEY = ["list_imports"] as const;
export const CSV_LAYOUTS_KEY = ["list_csv_layouts"] as const;
export const CSV_PREVIEW_KEY = ["preview_csv_mapping"] as const;
export const NICKNAME_SETTINGS_KEY = ["nickname_settings"] as const;
export const BACKUP_SETTINGS_KEY = ["backup_settings"] as const;
export const BACKUPS_KEY = ["list_backups"] as const;
export const TRANSFER_SETTINGS_KEY = ["transfer_settings"] as const;
export const OLLAMA_SETTINGS_KEY = ["ollama_settings"] as const;
export const JOB_STATUS_KEY = ["job_status"] as const;
export const STARTUP_STATUS_KEY = ["startup_status"] as const;
export const UPDATE_STATUS_KEY = ["update_status"] as const;
export const RELEASE_NOTES_KEY = ["release_notes"] as const;

const STALE: Record<QueryChange, readonly QueryKey[] | null> = {
  accounts: [ACCOUNTS_KEY, BUDGET_KEY],
  accountDelete: [ACCOUNTS_KEY, LEDGER_KEY, IMPORTS_KEY, BACKUPS_KEY],
  budget: [BUDGET_KEY, CATEGORIES_KEY],
  category: [LEDGER_KEY],
  nickname: [LEDGER_KEY],
  attachment: [LEDGER_KEY],
  import: [LEDGER_KEY, IMPORTS_KEY],
  review: [UNREVIEWED_COUNT_KEY, TRANSACTIONS_KEY],
  restore: null,
  security: [SECURITY_STATUS_KEY],
  csvLayouts: [CSV_LAYOUTS_KEY],
  backups: [BACKUPS_KEY],
  ollama: [OLLAMA_KEY],
  download: [OLLAMA_KEY, OLLAMA_SETTINGS_KEY],
  job: [JOB_STATUS_KEY],
};

export async function invalidate(client: QueryClient, change: QueryChange): Promise<void> {
  const keys = STALE[change];
  if (keys === null) {
    await client.invalidateQueries({ queryKey: SECURITY_STATUS_KEY });
    const locked = client.getQueryData<SecurityStatus>(SECURITY_STATUS_KEY)?.state === "locked";
    return client.invalidateQueries({
      predicate: ({ queryKey }) => queryKey[0] !== SECURITY_STATUS_KEY[0],
      refetchType: locked ? "none" : "active",
    });
  }
  await Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}
