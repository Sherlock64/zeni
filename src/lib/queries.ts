import { queryOptions } from "@tanstack/react-query";
import { buildPreview, listAccounts, listBuilds, listCategories, listNicknames, ollamaSettings, ollamaStatus, releaseNotes } from "@/lib/commands";
import {
  ACCOUNTS_KEY,
  BUILD_PREVIEW_KEY,
  BUILDS_KEY,
  CATEGORIES_KEY,
  NICKNAMES_KEY,
  OLLAMA_SETTINGS_KEY,
  OLLAMA_STATUS_KEY,
  RELEASE_NOTES_KEY,
} from "@/lib/query-keys";

// Queries read in more than one component: every reader uses the same options.
export const accountsQuery = queryOptions({ queryKey: ACCOUNTS_KEY, queryFn: listAccounts });
export const categoriesQuery = queryOptions({ queryKey: CATEGORIES_KEY, queryFn: listCategories });
export const nicknamesQuery = queryOptions({ queryKey: NICKNAMES_KEY, queryFn: listNicknames });
export const ollamaSettingsQuery = queryOptions({ queryKey: OLLAMA_SETTINGS_KEY, queryFn: ollamaSettings });
export const ollamaStatusQuery = queryOptions({ queryKey: OLLAMA_STATUS_KEY, queryFn: ollamaStatus });
export const buildsQuery = queryOptions({ queryKey: BUILDS_KEY, queryFn: listBuilds });
export const releaseNotesQuery = queryOptions({ queryKey: RELEASE_NOTES_KEY, queryFn: releaseNotes });
// The preview depends on the base model, so each model has its own entry.
export const buildPreviewQuery = (baseModel: string | null | undefined) =>
  queryOptions({ queryKey: [...BUILD_PREVIEW_KEY, baseModel], queryFn: buildPreview, enabled: Boolean(baseModel) });
