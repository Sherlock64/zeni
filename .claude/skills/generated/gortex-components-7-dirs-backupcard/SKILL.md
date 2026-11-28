---
name: gortex-components-7-dirs-backupcard
description: "Work in the components +7 dirs · BackupCard area — 325 symbols across 51 files (82% cohesion)"
---

# components +7 dirs · BackupCard

325 symbols | 51 files | 82% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `scripts/verify/run.ts`
- `src/components/backup-card.test.tsx`
- `src/components/backup-card.tsx`
- `src/components/csv-mapping-dialog.tsx`
- `src/components/csv-mapping-form.tsx`
- `src/components/duplicate-review-dialog.tsx`
- `src/components/import-controls.test.tsx`
- `src/components/import-controls.tsx`
- `src/components/recovery-codes.tsx`
- `src/components/release-notes-dialog.tsx`
- `src/components/rename-dialog.test.tsx`
- `src/components/rename-dialog.tsx`
- `src/components/review-group-section.tsx`
- `src/components/review-row.tsx`
- `src/components/ui/alert.tsx`
- `src/components/ui/checkbox.tsx`
- `src/components/ui/collapsible.tsx`
- `src/components/ui/context-menu.tsx`
- `src/components/ui/dropdown-menu.tsx`
- `src/components/ui/empty.tsx`
- `src/components/ui/field.tsx`
- `src/components/ui/skeleton.tsx`
- `src/components/ui/table.tsx`
- `src/components/ui/tooltip.tsx`
- `src/lib/backup-format.ts`
- `src/lib/dates.ts`
- `src/lib/money.ts`
- `src/pages/accounts.test.tsx`
- `src/pages/accounts.tsx`
- `src/pages/categories.test.tsx`
- `src/pages/categories.tsx`
- `src/pages/nicknames.tsx`
- `src/pages/review.test.tsx`
- `src/pages/review.tsx`
- `src/pages/startup-problem.test.tsx`
- `src/pages/transactions.test.tsx`
- `src/pages/transactions.tsx`
- `src/types/bindings/BackupFile.ts`
- `src/types/bindings/BackupKind.ts`
- `src/types/bindings/Nickname.ts`
- `src/types/bindings/NicknameRule.ts`
- `src/types/bindings/ReleaseNote.ts`
- `src/types/bindings/ReleaseNotes.ts`
- `src/types/bindings/RestoreBackupRequest.ts`
- `src/types/bindings/RestoreSource.ts`
- `src/types/bindings/ReviewGroup.ts`
- `src/types/bindings/SetBy.ts`
- `src/types/bindings/Transaction.ts`
- `src/types/bindings/TransactionPage.ts`
- `src/types/ui.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | map, search, slice, some, indexOf, ... |
| `scripts/verify/run.ts` | statusText |
| `src/components/backup-card.test.tsx` | kind, minute, at |
| `src/components/backup-card.tsx` | file, pickFile, retrySettings, settings, backUp, ... |
| `src/components/csv-mapping-dialog.tsx` | cents, setMapping, formRef, name, busy, ... |
| `src/components/csv-mapping-form.tsx` | normalised, role, guessDraft, headers, draft, ... |
| `src/components/duplicate-review-dialog.tsx` | attempts, setAnswers, commit, attempted, listRef, ... |
| `src/components/import-controls.test.tsx` | invalidatedKeys, invalidate |
| `src/components/import-controls.tsx` | ImportCancelled |
| `src/components/recovery-codes.tsx` | continueClicked, copyStatus, setSaved, checkboxId, setCopyStatus, ... |
| `src/components/release-notes-dialog.tsx` | notes, sections |
| `src/components/rename-dialog.test.tsx` | client, invalidate, renderDialog, transaction, onOpenChange |
| `src/components/rename-dialog.tsx` | send, save.mutationFn |
| `src/components/review-group-section.tsx` | selectAll, picked, ids, title, ReviewGroupSection |
| `src/components/review-row.tsx` | ReviewRow, label, row, rowLabel |
| `src/components/ui/alert.tsx` | Alert, AlertTitle, AlertDescription, alertVariants |
| `src/components/ui/checkbox.tsx` | Checkbox |
| `src/components/ui/collapsible.tsx` | CollapsibleTrigger, CollapsibleContent |
| `src/components/ui/context-menu.tsx` | ContextMenu, ContextMenuItem, ContextMenuContent, ContextMenuTrigger |
| `src/components/ui/dropdown-menu.tsx` | DropdownMenuTrigger, DropdownMenuContent, DropdownMenu, DropdownMenuItem |
| `src/components/ui/empty.tsx` | emptyMediaVariants, Empty, EmptyDescription, EmptyMedia, EmptyHeader, ... |
| `src/components/ui/field.tsx` | FieldError, content |
| `src/components/ui/skeleton.tsx` | Skeleton |
| `src/components/ui/table.tsx` | TableHeader, TableBody, Table, TableRow, TableCell, ... |
| `src/components/ui/tooltip.tsx` | TooltipProvider, TooltipTrigger, TooltipContent, Tooltip |
| `src/lib/backup-format.ts` | createdAt, units, bytes, formatSize, unit, ... |
| `src/lib/dates.ts` | formatDate, date |
| `src/lib/money.ts` | formatCents, cents |
| `src/pages/accounts.test.tsx` | renderPage, client, view |
| `src/pages/accounts.tsx` | retriedError, error, AccountsPage, setRetriedError, status, ... |
| `src/pages/categories.test.tsx` | rows |
| `src/pages/categories.tsx` | startEdit, reorder.onMutate, from, previous, dragEnd, ... |
| `src/pages/nicknames.tsx` | previous, NicknameRowMenu, change, shown, status, ... |
| `src/pages/review.test.tsx` | invalidate, expectRefreshed, groupSkeletons |
| `src/pages/review.tsx` | reset, id, gone, liveIds, ids, ... |
| `src/pages/startup-problem.test.tsx` | requests |
| `src/pages/transactions.test.tsx` | CategorizeActions, ImportControls, renderPage, client |
| `src/pages/transactions.tsx` | row, tooltipRow, change, query, setRenaming, ... |
| `src/types/bindings/BackupFile.ts` | BackupFile |
| `src/types/bindings/BackupKind.ts` | BackupKind |
| `src/types/bindings/Nickname.ts` | Nickname |
| `src/types/bindings/NicknameRule.ts` | NicknameRule |
| `src/types/bindings/ReleaseNote.ts` | ReleaseNote |
| `src/types/bindings/ReleaseNotes.ts` | ReleaseNotes |
| `src/types/bindings/RestoreBackupRequest.ts` | RestoreBackupRequest |
| `src/types/bindings/RestoreSource.ts` | RestoreSource |
| `src/types/bindings/ReviewGroup.ts` | ReviewGroup |
| `src/types/bindings/SetBy.ts` | SetBy |
| `src/types/bindings/Transaction.ts` | Transaction |
| `src/types/bindings/TransactionPage.ts` | TransactionPage |
| `src/types/ui.ts` | NicknameFormDialogProps, ReviewRowProps, ReviewChangeVariables, NicknameDeleteTarget, RenameDialogProps, ... |

## Connected Communities

- **components +7 dirs · OllamaCard** (13 cross-edges)
- **components +5 dirs** (2 cross-edges)
- **pages +5 dirs** (2 cross-edges)
- **pages +1 dirs · bulk.onSuccess** (2 cross-edges)
- **pages · openForm** (1 cross-edges)
- **types/bindings +3 dirs** (1 cross-edges)
- **pages +3 dirs · focus** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-107")
explore(operation:"context", task:"understand components +7 dirs · BackupCard", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
