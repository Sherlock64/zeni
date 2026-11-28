---
name: gortex-components-7-dirs-ollamacard
description: "Work in the components +7 dirs · OllamaCard area — 592 symbols across 62 files (86% cohesion)"
---

# components +7 dirs · OllamaCard

592 symbols | 62 files | 86% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `src/components/about-card.test.tsx`
- `src/components/about-card.tsx`
- `src/components/auto-categorize-switch.test.tsx`
- `src/components/auto-categorize-switch.tsx`
- `src/components/build-issues-dialog.tsx`
- `src/components/categorize-actions.tsx`
- `src/components/categorize-banner.test.tsx`
- `src/components/categorize-banner.tsx`
- `src/components/categorize-dialog.test.tsx`
- `src/components/categorize-dialog.tsx`
- `src/components/category-delete-dialog.tsx`
- `src/components/command-error-alert.tsx`
- `src/components/csv-layouts-card.tsx`
- `src/components/csv-mapping-dialog.tsx`
- `src/components/csv-mapping-form.tsx`
- `src/components/import-controls.tsx`
- `src/components/model-builds-section.test.tsx`
- `src/components/model-builds-section.tsx`
- `src/components/nickname-rule-fields.tsx`
- `src/components/ollama-card.test.tsx`
- `src/components/ollama-card.tsx`
- `src/components/release-notes-dialog.tsx`
- `src/components/rename-dialog.tsx`
- `src/components/ui/alert-dialog.tsx`
- `src/components/ui/badge.tsx`
- `src/components/ui/button.tsx`
- `src/components/ui/collapsible.tsx`
- `src/components/ui/context-menu.tsx`
- `src/components/ui/dialog.tsx`
- `src/components/ui/field.tsx`
- `src/components/ui/label.tsx`
- `src/components/ui/progress.tsx`
- `src/components/ui/radio-group.tsx`
- `src/components/ui/select.tsx`
- `src/components/ui/sheet.tsx`
- `src/components/ui/sidebar.tsx`
- `src/components/ui/switch.tsx`
- `src/components/ui/textarea.tsx`
- `src/components/update-banner.test.tsx`
- `src/components/update-banner.tsx`
- `src/hooks/use-job-status.test.tsx`
- `src/hooks/use-job-status.ts`
- `src/hooks/use-oversized-build.ts`
- `src/hooks/use-startup-status.ts`
- `src/hooks/use-update-status.ts`
- `src/lib/focus.ts`
- `src/lib/job-label.ts`
- `src/lib/nickname-errors.ts`
- `src/lib/snapshot-fixtures.ts`
- `src/pages/categories.tsx`
- `src/pages/nicknames.tsx`
- `src/pages/settings.tsx`
- `src/pages/startup-problem.tsx`
- `src/pages/unlock.tsx`
- `src/types/bindings/BuildPreview.ts`
- `src/types/bindings/InstalledModel.ts`
- `src/types/bindings/ModelBuild.ts`
- `src/types/bindings/OllamaStatus.ts`
- `src/types/bindings/RecommendedModel.ts`
- `src/types/bindings/RecoveryCodes.ts`
- `src/types/ui.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | toLowerCase, replace, isInteger, push, find, ... |
| `src/components/about-card.test.tsx` | client, renderPage |
| `src/components/about-card.tsx` | infoError, info, queryClient, text, retriedUpdateError, ... |
| `src/components/auto-categorize-switch.test.tsx` | renderSwitch, client |
| `src/components/auto-categorize-switch.tsx` | AutoCategorizeSwitch, queryClient, save, checked, id, ... |
| `src/components/build-issues-dialog.tsx` | issues, allowOverWindow, allowOverWindow, tooLarge, build, ... |
| `src/components/categorize-actions.tsx` | statusError, retriedStatusError, blocked, queryClient, unreachable, ... |
| `src/components/categorize-banner.test.tsx` | total, renderBanner, client, done, running |
| `src/components/categorize-banner.tsx` | visible, notReached, running, CategorizeBanner, labelId, ... |
| `src/components/categorize-dialog.test.tsx` | onOpenChange, renderDialog, transaction, client |
| `src/components/categorize-dialog.tsx` | CategorizeDialog, submit, id, setCategoryId, noteError, ... |
| `src/components/category-delete-dialog.tsx` | one, remove, setReplacementId, n, CategoryDeleteDialog, ... |
| `src/components/command-error-alert.tsx` | error, defaultNextStep, CommandErrorAlert |
| `src/components/csv-layouts-card.tsx` | attempts, attempted, setAttempts, layout, event, ... |
| `src/components/csv-mapping-dialog.tsx` | event, submit |
| `src/components/csv-mapping-form.tsx` | draftFromMapping |
| `src/components/import-controls.tsx` | importedDate, ImportHistory, title, imports, status, ... |
| `src/components/model-builds-section.test.tsx` | pending, renderSection, client |
| `src/components/model-builds-section.tsx` | event, examplesError, remove, saveExamples, rebuild, ... |
| `src/components/nickname-rule-fields.tsx` | blank, useRuleCount, countText, id, regexError, ... |
| `src/components/ollama-card.test.tsx` | renderCard, client |
| `src/components/ollama-card.tsx` | needsHelp, setPortRangeError, pullCommand, baseModel, confirmDownload, ... |
| `src/components/release-notes-dialog.tsx` | notes, closed, ReleaseNotesButton, close, setClosed, ... |
| `src/components/rename-dialog.tsx` | named, error, rule, target, save.onError, ... |
| `src/components/ui/alert-dialog.tsx` | AlertDialogOverlay, AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogTitle, ... |
| `src/components/ui/badge.tsx` | Comp, Badge, badgeVariants |
| `src/components/ui/button.tsx` | buttonVariants, Button, Comp |
| `src/components/ui/collapsible.tsx` | Collapsible |
| `src/components/ui/context-menu.tsx` | ContextMenuRadioGroup, ContextMenuLabel |
| `src/components/ui/dialog.tsx` | DialogTrigger, DialogHeader, DialogFooter, Dialog, DialogOverlay, ... |
| `src/components/ui/field.tsx` | FieldLabel, FieldLegend |
| `src/components/ui/label.tsx` | Label |
| `src/components/ui/progress.tsx` | Progress |
| `src/components/ui/radio-group.tsx` | RadioGroupItem, RadioGroup |
| `src/components/ui/select.tsx` | SelectLabel |
| `src/components/ui/sheet.tsx` | SheetTitle, SheetDescription, SheetContent, Sheet, SheetOverlay, ... |
| `src/components/ui/sidebar.tsx` | isMobile, state, Sidebar, openMobile, setOpenMobile |
| `src/components/ui/switch.tsx` | Switch |
| `src/components/ui/textarea.tsx` | Textarea |
| `src/components/update-banner.test.tsx` | renderBanner, client |
| `src/components/update-banner.tsx` | dismiss, banner, queryClient, UpdateBanner |
| `src/hooks/use-job-status.test.tsx` | renderProbe, status, Probe, client |
| `src/hooks/use-job-status.ts` | useJobStatus |
| `src/hooks/use-oversized-build.ts` | settings, baseModel, enabled, active, builds, ... |
| `src/hooks/use-startup-status.ts` | useStartupStatus |
| `src/hooks/use-update-status.ts` | useUpdateStatus |
| `src/lib/focus.ts` | container, focusFirstInvalid |
| `src/lib/job-label.ts` | runningJobLabel, finishedJobName |
| `src/lib/nickname-errors.ts` | errorField, error |
| `src/lib/snapshot-fixtures.ts` | row, id |
| `src/pages/categories.tsx` | attributes, isDragging, setNodeRef, transition, setActivatorNodeRef, ... |
| `src/pages/nicknames.tsx` | NicknamesPage, remove, deleting, setFormKey, nickname, ... |
| `src/pages/settings.tsx` | submit, setPassword, password, RegenerateCodesDialog, codesTitle, ... |
| `src/pages/startup-problem.tsx` | run, withoutBackup, queryClient, status, reason, ... |
| `src/pages/unlock.tsx` | ResetDialog, code, onSuccess, mutation, validate, ... |
| `src/types/bindings/BuildPreview.ts` | BuildPreview |
| `src/types/bindings/InstalledModel.ts` | InstalledModel |
| `src/types/bindings/ModelBuild.ts` | ModelBuild |
| `src/types/bindings/OllamaStatus.ts` | OllamaStatus |
| `src/types/bindings/RecommendedModel.ts` | RecommendedModel |
| `src/types/bindings/RecoveryCodes.ts` | RecoveryCodes |
| `src/types/ui.ts` | BuildIssuesDialogProps, BuildIssue |

## Connected Communities

- **components +7 dirs · BackupCard** (18 cross-edges)
- **pages +3 dirs · focus** (6 cross-edges)
- **components +5 dirs** (4 cross-edges)
- **components · ImportSummaryAlert** (2 cross-edges)
- **pages · PasswordForm** (1 cross-edges)
- **types/bindings +3 dirs** (1 cross-edges)
- **. +3 dirs** (1 cross-edges)
- **components +2 dirs** (1 cross-edges)
- **pages · openForm** (1 cross-edges)
- **components · AppLayout** (1 cross-edges)
- **components +1 dirs · writeText** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-111")
explore(operation:"context", task:"understand components +7 dirs · OllamaCard", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
