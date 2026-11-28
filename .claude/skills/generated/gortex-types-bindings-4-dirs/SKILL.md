---
name: gortex-types-bindings-4-dirs
description: "Work in the types/bindings +4 dirs area — 166 symbols across 44 files (95% cohesion)"
---

# types/bindings +4 dirs

166 symbols | 44 files | 95% cohesion

## When to Use

Use this skill when working on files in:
- `src/components/category-delete-dialog.tsx`
- `src/components/csv-mapping-dialog.tsx`
- `src/components/model-builds-section.test.tsx`
- `src/components/nickname-rule-fields.tsx`
- `src/components/rename-dialog.tsx`
- `src/lib/commands.ts`
- `src/pages/categories.tsx`
- `src/pages/nicknames.test.tsx`
- `src/pages/nicknames.tsx`
- `src/pages/review.tsx`
- `src/pages/transactions.tsx`
- `src/types/bindings/BuildRequest.ts`
- `src/types/bindings/CategorizeScope.ts`
- `src/types/bindings/CommitImportRequest.ts`
- `src/types/bindings/ContinueStartupRequest.ts`
- `src/types/bindings/DeleteCategoryRequest.ts`
- `src/types/bindings/DeleteCsvLayoutRequest.ts`
- `src/types/bindings/MarkReviewedRequest.ts`
- `src/types/bindings/MatchField.ts`
- `src/types/bindings/MatchMode.ts`
- `src/types/bindings/NewAccount.ts`
- `src/types/bindings/NicknameSettings.ts`
- `src/types/bindings/RecoverRequest.ts`
- `src/types/bindings/ReorderCategoriesRequest.ts`
- `src/types/bindings/RevealAccountNumbersRequest.ts`
- `src/types/bindings/RevertImportRequest.ts`
- `src/types/bindings/RuleInput.ts`
- `src/types/bindings/SaveNicknameRuleRequest.ts`
- `src/types/bindings/SetAllowOverWindowRequest.ts`
- `src/types/bindings/SetAutoCategorizeRequest.ts`
- `src/types/bindings/SetBackupRetentionRequest.ts`
- `src/types/bindings/SetBaseModelRequest.ts`
- `src/types/bindings/SetExamplesPerCategoryRequest.ts`
- `src/types/bindings/SetOllamaPortRequest.ts`
- `src/types/bindings/SetTransactionsCategoryRequest.ts`
- `src/types/bindings/SetUpdateChecksRequest.ts`
- `src/types/bindings/SetupRequest.ts`
- `src/types/bindings/SpendingQuery.ts`
- `src/types/bindings/StartCategorizeRequest.ts`
- `src/types/bindings/StartModelDownloadRequest.ts`
- `src/types/bindings/UnlockRequest.ts`
- `src/types/bindings/UpdateNicknameRequest.ts`
- `src/types/bindings/UpdateNicknameRuleRequest.ts`
- `src/types/ui.ts`

## Key Files

| File | Symbols |
|------|---------|
| `src/components/category-delete-dialog.tsx` | id, remove.mutationFn |
| `src/components/csv-mapping-dialog.tsx` | preview.queryFn |
| `src/components/model-builds-section.test.tsx` | reject |
| `src/components/nickname-rule-fields.tsx` | count.queryFn |
| `src/components/rename-dialog.tsx` | submit, staleExempt, id, enabled, event, ... |
| `src/lib/commands.ts` | backUpNow, continueStartup, request, cancelImport, request, ... |
| `src/pages/categories.tsx` | reorder.mutationFn, ids |
| `src/pages/nicknames.test.tsx` | matchCount, pattern, id, nicknameId, lastMatched, ... |
| `src/pages/nicknames.tsx` | save.mutationFn, updateRequest |
| `src/pages/review.tsx` | bulk.mutationFn, looksGood.mutationFn |
| `src/pages/transactions.tsx` | transactions.queryFn |
| `src/types/bindings/BuildRequest.ts` | BuildRequest |
| `src/types/bindings/CategorizeScope.ts` | CategorizeScope |
| `src/types/bindings/CommitImportRequest.ts` | CommitImportRequest |
| `src/types/bindings/ContinueStartupRequest.ts` | ContinueStartupRequest |
| `src/types/bindings/DeleteCategoryRequest.ts` | DeleteCategoryRequest |
| `src/types/bindings/DeleteCsvLayoutRequest.ts` | DeleteCsvLayoutRequest |
| `src/types/bindings/MarkReviewedRequest.ts` | MarkReviewedRequest |
| `src/types/bindings/MatchField.ts` | MatchField |
| `src/types/bindings/MatchMode.ts` | MatchMode |
| `src/types/bindings/NewAccount.ts` | NewAccount |
| `src/types/bindings/NicknameSettings.ts` | NicknameSettings |
| `src/types/bindings/RecoverRequest.ts` | RecoverRequest |
| `src/types/bindings/ReorderCategoriesRequest.ts` | ReorderCategoriesRequest |
| `src/types/bindings/RevealAccountNumbersRequest.ts` | RevealAccountNumbersRequest |
| `src/types/bindings/RevertImportRequest.ts` | RevertImportRequest |
| `src/types/bindings/RuleInput.ts` | RuleInput |
| `src/types/bindings/SaveNicknameRuleRequest.ts` | SaveNicknameRuleRequest |
| `src/types/bindings/SetAllowOverWindowRequest.ts` | SetAllowOverWindowRequest |
| `src/types/bindings/SetAutoCategorizeRequest.ts` | SetAutoCategorizeRequest |
| `src/types/bindings/SetBackupRetentionRequest.ts` | SetBackupRetentionRequest |
| `src/types/bindings/SetBaseModelRequest.ts` | SetBaseModelRequest |
| `src/types/bindings/SetExamplesPerCategoryRequest.ts` | SetExamplesPerCategoryRequest |
| `src/types/bindings/SetOllamaPortRequest.ts` | SetOllamaPortRequest |
| `src/types/bindings/SetTransactionsCategoryRequest.ts` | SetTransactionsCategoryRequest |
| `src/types/bindings/SetUpdateChecksRequest.ts` | SetUpdateChecksRequest |
| `src/types/bindings/SetupRequest.ts` | SetupRequest |
| `src/types/bindings/SpendingQuery.ts` | SpendingQuery |
| `src/types/bindings/StartCategorizeRequest.ts` | StartCategorizeRequest |
| `src/types/bindings/StartModelDownloadRequest.ts` | StartModelDownloadRequest |
| `src/types/bindings/UnlockRequest.ts` | UnlockRequest |
| `src/types/bindings/UpdateNicknameRequest.ts` | UpdateNicknameRequest |
| `src/types/bindings/UpdateNicknameRuleRequest.ts` | UpdateNicknameRuleRequest |
| `src/types/ui.ts` | RuleMatchCountProps, NicknameRuleFieldsProps |

## Connected Communities

- **types +3 dirs** (1 cross-edges)
- **components +7 dirs · OllamaCard** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-125")
explore(operation:"context", task:"understand types/bindings +4 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
