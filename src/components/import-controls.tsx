import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheckIcon, CircleDotIcon, CircleMinusIcon, FileCheckIcon, HistoryIcon, TriangleAlertIcon, UploadIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";
import { AccountDialog } from "@/components/account-dialog";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { CsvMappingDialog } from "@/components/csv-mapping-dialog";
import { DuplicateReviewDialog } from "@/components/duplicate-review-dialog";
import { ImportDialog } from "@/components/import-dialog";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { cancelImport, chooseImportAccount, importFile, listImports, revertImport } from "@/lib/commands";
import { formatCents } from "@/lib/money";
import { accountsQuery } from "@/lib/queries";
import { IMPORTS_KEY, invalidate } from "@/lib/query-keys";
import type { ImportRecord } from "@/types/bindings/ImportRecord";
import type { ImportStep } from "@/types/bindings/ImportStep";
import type { ImportSummary } from "@/types/bindings/ImportSummary";
import type { BalanceFlagProps, ImportCancelledProps, ImportListProps, ImportSummaryAlertProps, PendingImportStep } from "@/types/ui";

const money = (cents: number | null) => (cents === null ? "an unknown amount" : formatCents(cents));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
// imported_at is SQLite CURRENT_TIMESTAMP: UTC "YYYY-MM-DD HH:MM:SS".
const importedDate = (importedAt: string) => dateTime.format(new Date(`${importedAt.replace(" ", "T")}Z`));

export function ImportControls() {
  const queryClient = useQueryClient();
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [pending, setPending] = useState<PendingImportStep | null>(null);
  // The file name of the import the user just cancelled, for the notice.
  const [cancelled, setCancelled] = useState<string | null>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  // Whether the import dialog is up, and the account picked in it.
  const [choosing, setChoosing] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  // The account chosen in the dialog; becomes `picked` only once the import result is known.
  const choice = useRef<number | null>(null);
  const accounts = useQuery(accountsQuery);
  const needed = pending?.step === "needsAccount" ? pending.data : null;
  // The file's own account won over the picked one.
  const movedTo =
    summary && picked !== null && summary.accountId !== picked ? accounts.data?.find((a) => a.id === summary.accountId)?.name : undefined;

  function handleStep(step: ImportStep) {
    if (step.step === "imported") {
      setPending(null);
      setSummary(step.data);
      invalidate(queryClient, "import");
      // The commit may have started the after-import run; polling only starts once the status says so.
      invalidate(queryClient, "job");
    } else setPending(step);
  }

  // Choosing the file, or the account for one already chosen.
  const mutation = useMutation({
    mutationFn: (run: () => Promise<ImportStep | null>) => run(),
    // Carries the plaintext account number of an unmatched file, so it keeps no copy once done.
    gcTime: 0,
    onMutate: () => setCancelled(null),
    onSuccess: (result) => {
      // null means the picker was cancelled: leave everything as it was.
      if (!result) return;
      setPicked(choice.current);
      setChoosing(false);
      handleStep(result);
    },
    onError: () => {
      setChoosing(false);
      setPending(null);
      // A stale summary would reappear once this error is dismissed.
      setSummary(null);
    },
  });
  const chooseAccount = (accountId: number) => !mutation.isPending && mutation.mutate(() => chooseImportAccount({ accountId }));
  const cancel = useMutation({
    mutationFn: cancelImport,
    onSuccess: () => {
      setSummary(null);
      setCancelled(pending?.data.fileName ?? null);
      setPending(null);
    },
    // The dialog can't help with this; the next import replaces the waiting one anyway.
    onError: () => setPending(null),
  });

  function dismiss() {
    setSummary(null);
    setCancelled(null);
    importButton.current?.focus();
  }

  function closeImportDialog() {
    if (needed) cancel.mutate();
    else setChoosing(false);
  }

  function returnFocus(event: Event) {
    event.preventDefault();
    importButton.current?.focus();
  }

  function dismissError() {
    mutation.reset();
    cancel.reset();
    importButton.current?.focus();
  }

  // A reverted import's summary would claim the file is still imported.
  const reverted = (importId: number) => setSummary((current) => (current?.importId === importId ? null : current));

  return (
    <div className="flex flex-col items-end gap-3">
      <div className="flex flex-wrap gap-2">
        <ImportHistory onReverted={reverted} />
        <Button
          ref={importButton}
          onClick={() => {
            if (mutation.isPending) return;
            mutation.reset();
            setChoosing(true);
          }}
          aria-disabled={mutation.isPending}
        >
          <UploadIcon aria-hidden="true" />
          {mutation.isPending ? "Importing…" : "Import file"}
        </Button>
      </div>
      {/* Always mounted, so screen readers announce the summary when it appears. */}
      <div role="status" className="w-full empty:hidden">
        {summary && <ImportSummaryAlert summary={summary} movedTo={movedTo} onDismiss={dismiss} />}
        {cancelled && <ImportCancelled fileName={cancelled} onDismiss={dismiss} />}
      </div>
      {mutation.isError && <CommandErrorAlert title="Couldn't import the file" error={mutation.error} onDismiss={dismissError} />}
      {cancel.isError && <CommandErrorAlert title="Couldn't cancel the import" error={cancel.error} onDismiss={dismissError} />}
      {(choosing || needed?.accountNumber === null) && (
        <ImportDialog
          needed={needed}
          busy={mutation.isPending}
          cancelling={cancel.isPending}
          onChoose={(accountId) => {
            choice.current = accountId;
            mutation.mutate(() => importFile({ accountId }));
          }}
          onContinue={chooseAccount}
          onClose={closeImportDialog}
          onCloseAutoFocus={returnFocus}
        />
      )}
      {/* The file's account number matched no account. */}
      {needed && needed.accountNumber !== null && (
        <AccountDialog
          editing={null}
          open
          initial={{ accountNumber: needed.accountNumber }}
          onOpenChange={(open) => !open && !mutation.isPending && !cancel.isPending && cancel.mutate()}
          onSaved={(account) => chooseAccount(account.id)}
          onCloseAutoFocus={returnFocus}
        />
      )}
      {pending?.step === "needsMapping" && (
        <CsvMappingDialog
          needed={pending.data}
          onStep={handleStep}
          onCancel={() => cancel.mutate()}
          cancelling={cancel.isPending}
          onCloseAutoFocus={returnFocus}
        />
      )}
      {pending?.step === "review" && (
        <DuplicateReviewDialog
          review={pending.data}
          onStep={handleStep}
          onCancel={() => cancel.mutate()}
          cancelling={cancel.isPending}
          onCloseAutoFocus={returnFocus}
        />
      )}
    </div>
  );
}

function ImportCancelled({ fileName, onDismiss }: ImportCancelledProps) {
  return (
    <Alert role={undefined}>
      <CircleMinusIcon aria-hidden="true" />
      <AlertTitle className="break-all">Cancelled importing {fileName}</AlertTitle>
      <AlertDescription>Nothing was stored.</AlertDescription>
      <AlertAction>
        <Button variant="ghost" size="icon-sm" onClick={onDismiss} aria-label="Dismiss notice">
          <XIcon aria-hidden="true" />
        </Button>
      </AlertAction>
    </Alert>
  );
}

function ImportSummaryAlert({ summary, movedTo, onDismiss }: ImportSummaryAlertProps) {
  const ledger = money(summary.ledgerBalanceCents);
  const balance = {
    passed: ["Balance check passed.", `The bank's balance of ${ledger} matches your previous import.`],
    mismatch: [
      "Balance doesn't match.",
      `Your previous import says it should be ${money(summary.expectedBalanceCents)}, but the bank reports ${ledger}. Some transactions may be missing.`,
    ],
    baseline: ["First balance recorded.", `The bank reports ${ledger}. Later imports are checked against it.`],
    notChecked: ["Balance not checked.", "This file has no balance to check against."],
  }[summary.balanceCheck];
  const fileBalance = {
    passed: ["Running balance check passed.", "Every row's balance in the file adds up."],
    mismatch: [
      "Running balances don't add up.",
      "A row's balance in the file doesn't equal the previous balance plus its amount. Some rows may be missing or changed.",
    ],
    notChecked: null,
  }[summary.fileBalanceCheck];
  const fileMismatch = summary.fileBalanceCheck === "mismatch";
  const mismatch = summary.balanceCheck === "mismatch" || fileMismatch;

  return (
    // role="status" on the wrapper announces it politely; drop the Alert's assertive role.
    <Alert role={undefined} className={mismatch ? "*:[svg]:text-destructive" : undefined}>
      {mismatch ? <TriangleAlertIcon aria-hidden="true" className="text-destructive" /> : <FileCheckIcon aria-hidden="true" />}
      <AlertTitle className="break-all">Imported {summary.fileName}</AlertTitle>
      <AlertDescription className="flex flex-col gap-1">
        <div>
          {plural(summary.added, "transaction", "transactions")} added, {plural(summary.duplicates, "duplicate", "duplicates")}{" "}
          skipped.
        </div>
        {movedTo && <div className="break-words">This file belongs to {movedTo}, so it was imported there.</div>}
        {summary.notPosted > 0 && <div>{plural(summary.notPosted, "row", "rows")} not posted, skipped.</div>}
        {summary.reviewSkipped > 0 && (
          <div>{plural(summary.reviewSkipped, "possible duplicate", "possible duplicates")} skipped in review.</div>
        )}
        {fileBalance && (
          <div className={fileMismatch ? "text-destructive" : undefined}>
            <strong className="font-medium">{fileBalance[0]}</strong> {fileBalance[1]}
          </div>
        )}
        <div className={summary.balanceCheck === "mismatch" ? "text-destructive" : undefined}>
          <strong className="font-medium">{balance[0]}</strong> {balance[1]}
        </div>
        {summary.categorizeNotice && <div>{summary.categorizeNotice}</div>}
      </AlertDescription>
      <AlertAction>
        <Button variant="ghost" size="icon-sm" onClick={onDismiss} aria-label="Dismiss import summary">
          <XIcon aria-hidden="true" />
        </Button>
      </AlertAction>
    </Alert>
  );
}

function ImportHistory({ onReverted }: ImportListProps) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline">
          <HistoryIcon aria-hidden="true" />
          Import history
        </Button>
      </SheetTrigger>
      <SheetContent className="gap-0">
        {/* Mounted only while the sheet is open, so the list is fetched when it's needed. */}
        <ImportList onReverted={onReverted} />
      </SheetContent>
    </Sheet>
  );
}

function ImportList({ onReverted }: ImportListProps) {
  const queryClient = useQueryClient();
  const imports = useQuery({ queryKey: IMPORTS_KEY, queryFn: listImports });
  const accounts = useQuery(accountsQuery);
  const [target, setTarget] = useState<ImportRecord | null>(null);
  const [open, setOpen] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const revert = useMutation({
    mutationFn: revertImport,
    onSuccess: (_, { importId }) => {
      setOpen(false);
      onReverted(importId);
      invalidate(queryClient, "import");
    },
  });

  function confirm(record: ImportRecord) {
    revert.reset();
    setTarget(record);
    setOpen(true);
  }

  function openChange(next: boolean) {
    if (!revert.isPending) setOpen(next);
  }

  function status() {
    if (imports.isPending) return "Loading import history…";
    if (revert.isSuccess && target) return `Reverted ${target.fileName}.`;
    return "";
  }

  return (
    <>
      <SheetHeader>
        {/* Focus target after a revert, since the reverted row's button is gone. */}
        <SheetTitle ref={title} tabIndex={-1}>
          Import history
        </SheetTitle>
        <SheetDescription>Files you imported, newest first. Revert an import to delete its transactions.</SheetDescription>
      </SheetHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4">
        {/* Always mounted, so screen readers announce each change to its text. */}
        <p role="status" className="sr-only">
          {status()}
        </p>
        {imports.isError ? (
          <div className="flex flex-col items-start gap-3">
            <CommandErrorAlert title="Couldn't load import history" error={imports.error} />
            <Button variant="outline" onClick={() => !imports.isFetching && imports.refetch()} aria-disabled={imports.isFetching}>
              Try again
            </Button>
          </div>
        ) : imports.isPending ? (
          <div aria-hidden="true" className="flex flex-col gap-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : imports.data.length === 0 ? (
          <Empty className="flex-none border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <HistoryIcon aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>
                <h3>No imports yet</h3>
              </EmptyTitle>
              <EmptyDescription>Files you import show up here, so you can check or revert them.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col divide-y rounded-lg border">
            {imports.data.map((record) => (
              <li key={record.id} className="flex items-start justify-between gap-3 p-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="font-medium break-all">{record.fileName}</span>
                  <span className="text-xs break-words text-muted-foreground">
                    {accounts.data?.find((a) => a.id === record.accountId)?.name}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {record.format.toUpperCase()} · <time dateTime={record.importedAt}>{importedDate(record.importedAt)}</time> ·{" "}
                    {plural(record.rowCount, "transaction", "transactions")}
                  </span>
                  <BalanceFlag record={record} />
                  {record.fileBalanceCheck === "mismatch" && (
                    <span className="flex items-start gap-1.5 text-xs text-destructive">
                      <TriangleAlertIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
                      <strong className="font-medium">Running balances in this file don't add up</strong>
                    </span>
                  )}
                </div>
                <Button variant="outline" size="sm" onClick={() => confirm(record)} aria-label={`Revert ${record.fileName}`}>
                  Revert
                </Button>
              </li>
            ))}
          </ul>
        )}

        <AlertDialog open={open} onOpenChange={openChange}>
          <AlertDialogContent
            onCloseAutoFocus={(event) => {
              if (!revert.isSuccess) return;
              event.preventDefault();
              title.current?.focus();
            }}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>Revert this import?</AlertDialogTitle>
              <AlertDialogDescription className="break-words">
                Zeni permanently deletes {target?.fileName} and its{" "}
                {plural(target?.rowCount ?? 0, "transaction", "transactions")}. This can't be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {revert.isError && <CommandErrorAlert title="Couldn't revert the import" error={revert.error} />}
            <AlertDialogFooter>
              <AlertDialogCancel aria-disabled={revert.isPending}>Cancel</AlertDialogCancel>
              <Button
                variant="destructive"
                onClick={() => target && !revert.isPending && revert.mutate({ importId: target.id })}
                aria-disabled={revert.isPending}
              >
                {revert.isPending ? "Reverting…" : "Revert import"}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </>
  );
}

function BalanceFlag({ record }: BalanceFlagProps) {
  if (record.balanceCheck === "mismatch")
    return (
      <span className="flex items-start gap-1.5 text-xs text-destructive">
        <TriangleAlertIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
        <span>
          <strong className="font-medium">Balance doesn't match:</strong> expected {money(record.expectedBalanceCents)}, bank
          reports {money(record.ledgerBalanceCents)}
        </span>
      </span>
    );
  const [Icon, text] = (
    {
      passed: [CircleCheckIcon, "Balance check passed"],
      baseline: [CircleDotIcon, "First balance recorded"],
      notChecked: [CircleMinusIcon, "Balance not checked"],
    } as const
  )[record.balanceCheck];
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {text}
    </span>
  );
}
