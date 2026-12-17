import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArchiveIcon, CircleCheckIcon, TriangleAlertIcon } from "lucide-react";
import { type FormEvent, type MouseEvent, useRef, useState } from "react";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { InfoHint } from "@/components/info-hint";
import { TextField } from "@/components/text-field";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePaletteAction } from "@/hooks/use-palette-action";
import {
  backupSettings,
  backUpNow,
  chooseBackupFolder,
  listBackups,
  pickRestoreFile,
  restoreBackup,
  setBackupRetention,
} from "@/lib/commands";
import { formatBackupDate, formatSize } from "@/lib/backup-format";
import type { BackupFile } from "@/types/bindings/BackupFile";
import type { BackupKind } from "@/types/bindings/BackupKind";
import type { BackupSettings } from "@/types/bindings/BackupSettings";
import type { CommandError } from "@/types/command";
import type { RestoreTarget } from "@/types/ui";
import { BACKUP_SETTINGS_KEY, BACKUPS_KEY, invalidate } from "@/lib/query-keys";

const kindLabels: Record<BackupKind, string> = {
  manual: "Manual",
  daily: "Daily",
  preRevert: "Before revert",
  preDelete: "Before account delete",
  preUpdate: "Before update",
  safety: "Safety copy",
  other: "Other file",
};

const kindNouns: Record<BackupKind, string> = {
  manual: "manual backup",
  daily: "daily backup",
  preRevert: "before-revert backup",
  preDelete: "before-account-delete backup",
  preUpdate: "before-update backup",
  safety: "safety copy",
  other: "backup",
};

export function BackupCard() {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: BACKUP_SETTINGS_KEY, queryFn: backupSettings });
  const backups = useQuery({ queryKey: BACKUPS_KEY, queryFn: listBackups });
  const heading = useRef<HTMLHeadingElement>(null);
  const [retriedSettingsError, setRetriedSettingsError] = useState<CommandError | null>(null);
  const settingsError = settings.error ?? retriedSettingsError;
  const [retriedListError, setRetriedListError] = useState<CommandError | null>(null);
  const listError = backups.error ?? retriedListError;
  const [keep, setKeep] = useState<string | null>(null);
  const [target, setTarget] = useState<RestoreTarget | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);

  const settled = (data: BackupSettings) => {
    queryClient.setQueryData(BACKUP_SETTINGS_KEY, data);
    invalidate(queryClient, "backups");
  };
  const folder = useMutation({ mutationFn: chooseBackupFolder, onSuccess: (data) => data && settled(data) });
  const retention = useMutation({
    mutationFn: setBackupRetention,
    onSuccess: (data) => {
      settled(data);
      setKeep(null);
    },
  });
  const backUp = useMutation({
    mutationFn: backUpNow,
    onSuccess: () => invalidate(queryClient, "backups"),
  });
  const pick = useMutation({
    mutationFn: pickRestoreFile,
    onSuccess: (file) => file && openConfirm({ source: { kind: "pickedFile" }, file }),
  });
  const restore = useMutation({
    mutationFn: restoreBackup,
    onSuccess: async () => {
      setConfirmOpen(false);
      await invalidate(queryClient, "restore");
    },
  });

  async function retrySettings() {
    if (settings.isFetching || !settings.error) return;
    setRetriedSettingsError(settings.error);
    const result = await settings.refetch();
    setRetriedSettingsError(null);
    if (result.isSuccess) heading.current?.focus();
  }

  async function retryList() {
    if (backups.isFetching || !backups.error) return;
    setRetriedListError(backups.error);
    const result = await backups.refetch();
    setRetriedListError(null);
    if (result.isSuccess) heading.current?.focus();
  }

  function clearStatus() {
    for (const mutation of [folder, retention, backUp, restore]) if (mutation.isSuccess) mutation.reset();
  }

  function openConfirm(next: RestoreTarget) {
    clearStatus();
    restore.reset();
    setTarget(next);
    setConfirmOpen(true);
  }

  function restoreRow(file: BackupFile, event: MouseEvent<HTMLButtonElement>) {
    opener.current = event.currentTarget;
    openConfirm({ source: { kind: "backup", fileName: file.fileName }, file });
  }

  function pickFile(event: MouseEvent<HTMLButtonElement>) {
    if (pick.isPending) return;
    clearStatus();
    opener.current = event.currentTarget;
    pick.mutate();
  }

  function backUpNowClicked() {
    if (backUp.isPending) return;
    clearStatus();
    backUp.mutate();
  }
  usePaletteAction("backup", backUpNowClicked);

  function saveKeep(event: FormEvent) {
    event.preventDefault();
    if (retention.isPending || keep === null) return;
    clearStatus();
    retention.mutate({ keepAutomatic: Number(keep) });
  }

  const keepError = retention.error?.kind === "Validation" ? retention.error.message : undefined;

  const restoredLine =
    restore.isSuccess && target
      ? `Restored the backup from ${formatBackupDate(target.file.createdAt)}. Your previous data is in the newest safety copy below; restore it to undo.`
      : "";

  function status() {
    if (retriedSettingsError || retriedListError) return "Retrying…";
    if (backups.isPending) return "Loading backups…";
    if (restoredLine) return restoredLine;
    if (folder.data) return "Backup folder changed.";
    return "";
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <h2 ref={heading} id="setting-backups" tabIndex={-1}>
            Backups
          </h2>
          <InfoHint label="Backups" id="backups-explainer">
            Copies of your Zeni data. Zeni backs up on the first start of each day, before every import revert or account delete, and before an update changes your data. Older daily, before-revert and before-account-delete backups are deleted; manual and before-update backups and safety copies are always kept.
          </InfoHint>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <p role="status" className="sr-only">
          {status()}
        </p>

        {settings.data?.dailyWarning && (
          <Alert>
            <TriangleAlertIcon aria-hidden="true" />
            <AlertTitle>Today's automatic backup didn't work</AlertTitle>
            <AlertDescription>
              {settings.data.dailyWarning} Zeni tries again the next time it starts, or you can back up now.
            </AlertDescription>
          </Alert>
        )}

        {settingsError ? (
          <div className="flex flex-col items-start gap-3">
            <CommandErrorAlert
              key={settings.errorUpdatedAt}
              title="Couldn't load backup settings"
              error={settingsError}
              nextStep="Zeni couldn't read its settings just now. Try again; if it keeps failing, restart Zeni."
            />
            <Button variant="outline" onClick={retrySettings} aria-disabled={settings.isFetching}>
              {settings.isFetching ? "Trying again…" : "Try again"}
            </Button>
          </div>
        ) : !settings.data ? (
          <div aria-hidden="true" className="flex flex-col gap-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-16 w-48" />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <dl className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
              <dt className="text-muted-foreground">Folder</dt>
              <dd className="min-w-0">
                <span className="font-mono text-xs break-all">{settings.data.folder}</span>
                {settings.data.isDefaultFolder && <span className="text-muted-foreground"> (default)</span>}
              </dd>
            </dl>
            <Button
              variant="outline"
              onClick={() => {
                if (folder.isPending) return;
                clearStatus();
                folder.mutate();
              }}
              aria-disabled={folder.isPending}
            >
              {folder.isPending ? "Choosing…" : "Change folder…"}
            </Button>
            {folder.isError && <CommandErrorAlert title="Couldn't change the backup folder" error={folder.error} />}
          </div>
        )}

        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {settings.data && (
              <form noValidate onSubmit={saveKeep} className="flex min-w-0 flex-wrap items-center gap-3">
                <TextField
                  name="keepAutomatic"
                  label="Automatic backups to keep"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={365}
                  className="w-20"
                  announce
                  hint="1 to 365"
                  value={keep ?? String(settings.data.keepAutomatic)}
                  onChange={(event) => {
                    if (!retention.isPending) retention.reset();
                    setKeep(event.target.value);
                  }}
                  error={keepError}
                  action={
                    <Button type="submit" variant="outline" aria-disabled={retention.isPending}>
                      {retention.isPending ? "Saving…" : "Save"}
                    </Button>
                  }
                />
                <p aria-live="polite" className="text-sm text-muted-foreground empty:sr-only">
                  {retention.isSuccess ? "Saved." : ""}
                </p>
              </form>
            )}
            <Button
              className="ml-auto"
              onClick={backUpNowClicked}
              aria-disabled={backUp.isPending}
            >
              {backUp.isPending ? "Backing up…" : "Back up now"}
            </Button>
          </div>
          {retention.isError && !keepError && (
            <CommandErrorAlert title="Couldn't save the setting" error={retention.error} />
          )}
          <div role="status" className="w-full empty:hidden">
            {backUp.isSuccess && (
              <Alert role={undefined}>
                <CircleCheckIcon aria-hidden="true" />
                <AlertTitle>Backup saved</AlertTitle>
                <AlertDescription>
                  <span className="font-mono text-xs break-all">{backUp.data.path}</span>
                </AlertDescription>
              </Alert>
            )}
          </div>
          {backUp.isError && <CommandErrorAlert title="Couldn't back up" error={backUp.error} />}
        </div>

        <div className="flex flex-col items-start gap-3">
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <h3 className="font-medium">Restore</h3>
            <Button variant="outline" onClick={pickFile} aria-disabled={pick.isPending}>
              {pick.isPending ? "Choosing…" : "Restore from file…"}
            </Button>
          </div>
          {pick.isError && <CommandErrorAlert title="Couldn't open the file" error={pick.error} />}
          {restoredLine && (
            <Alert role={undefined}>
              <CircleCheckIcon aria-hidden="true" />
              <AlertTitle>Backup restored</AlertTitle>
              <AlertDescription>{restoredLine}</AlertDescription>
            </Alert>
          )}
          {listError ? (
            <div className="flex flex-col items-start gap-3">
              <CommandErrorAlert key={backups.errorUpdatedAt} title="Couldn't list backups" error={listError} />
              <Button variant="outline" onClick={retryList} aria-disabled={backups.isFetching}>
                {backups.isFetching ? "Trying again…" : "Try again"}
              </Button>
            </div>
          ) : !backups.data ? (
            <div aria-hidden="true" className="flex w-full flex-col gap-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : backups.data.length === 0 ? (
            <Empty className="w-full border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ArchiveIcon aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>
                  <h4>No backups in this folder yet</h4>
                </EmptyTitle>
                <EmptyDescription>Back up now, or restore a file from somewhere else.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="w-full rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">Date</TableHead>
                    <TableHead scope="col">Kind</TableHead>
                    <TableHead scope="col" className="text-right">Size</TableHead>
                    <TableHead scope="col">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {backups.data.map((file) => (
                    <TableRow key={file.fileName}>
                      <TableCell className="tabular-nums">{formatBackupDate(file.createdAt)}</TableCell>
                      <TableCell>{kindLabels[file.kind]}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatSize(file.sizeBytes)}</TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(event) => restoreRow(file, event)}
                          aria-label={`Restore the ${kindNouns[file.kind]} from ${formatBackupDate(file.createdAt)}`}
                        >
                          Restore
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>

        <AlertDialog open={confirmOpen} onOpenChange={(next) => !restore.isPending && setConfirmOpen(next)}>
          <AlertDialogContent
            className="data-[size=default]:sm:max-w-md"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              opener.current?.focus();
            }}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>
                Restore the backup from {target && formatBackupDate(target.file.createdAt)}?
              </AlertDialogTitle>
              <AlertDialogDescription>
                {target?.source.kind === "pickedFile" && `Zeni will restore ${target.file.fileName}. `}
                Your current data will be replaced. A safety copy is kept first.
              </AlertDialogDescription>
              {target?.source.kind === "pickedFile" && (
                <p className="font-mono text-xs break-all text-muted-foreground">{target.file.path}</p>
              )}
            </AlertDialogHeader>
            {restore.isError && (
              <CommandErrorAlert
                title="Couldn't restore"
                error={restore.error}
                nextStep="Choose another backup, or check the backup folder."
              />
            )}
            <AlertDialogFooter>
              <AlertDialogCancel aria-disabled={restore.isPending}>Cancel</AlertDialogCancel>
              <Button
                variant="destructive"
                aria-disabled={restore.isPending}
                onClick={() => target && !restore.isPending && restore.mutate({ source: target.source })}
              >
                {restore.isPending ? "Restoring…" : "Replace my data"}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}
