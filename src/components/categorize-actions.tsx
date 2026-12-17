import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { SparklesIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { CommandErrorAlert } from "@/components/command-error-alert";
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
import { useJobStatus } from "@/hooks/use-job-status";
import { usePaletteAction } from "@/hooks/use-palette-action";
import { startCategorize } from "@/lib/commands";
import { runningJobLabel } from "@/lib/job-label";
import { ollamaSettingsQuery, ollamaStatusQuery } from "@/lib/queries";
import { JOB_STATUS_KEY } from "@/lib/query-keys";
import type { CommandError } from "@/types/command";
import type { CategorizeActionsProps } from "@/types/ui";

const settingsLink = "underline underline-offset-4 hover:text-foreground";

export function CategorizeActions({ ledgerLoaded = true }: CategorizeActionsProps) {
  const queryClient = useQueryClient();
  const status = useQuery(ollamaStatusQuery);
  const settings = useQuery(ollamaSettingsQuery);
  const job = useJobStatus();
  const reasonId = useId();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const recategorizeButton = useRef<HTMLButtonElement>(null);
  const categorizeButton = useRef<HTMLButtonElement>(null);
  const [retriedStatusError, setRetriedStatusError] = useState<CommandError | null>(null);
  const statusError = status.error ?? retriedStatusError;

  const start = useMutation({
    mutationFn: startCategorize,
    onSuccess: (started) => queryClient.setQueryData(JOB_STATUS_KEY, started),
  });

  const running = job.data?.running;
  const unreachable = status.data?.reachable === false;
  const reason = unreachable
    ? "Start Ollama to categorize."
    : settings.data && !settings.data.baseModel
      ? (
          <>
            Pick a model in{" "}
            <Link to="/settings" search={{ tab: "ai", setting: "ollama" }} className={settingsLink}>
              Settings
            </Link>{" "}
            to categorize.
          </>
        )
      : running
        ? runningJobLabel(running)
        : null;
  const blocked = Boolean(reason) || !status.data || !settings.data || !job.data || start.isPending;

  async function retryStatus() {
    if (status.isFetching || !status.error) return;
    setRetriedStatusError(status.error);
    const result = await status.refetch();
    setRetriedStatusError(null);
    if (result.isSuccess) categorizeButton.current?.focus();
  }

  function categorizeNow() {
    if (blocked) return;
    start.mutate({ scope: "uncategorized" });
  }

  function askRecategorize() {
    if (blocked) return;
    setConfirmOpen(true);
  }

  function recategorize() {
    if (blocked) return;
    setConfirmOpen(false);
    start.mutate({ scope: "notUserSet" });
  }

  const ready = ledgerLoaded && !status.isPending && !settings.isPending && !job.isPending;
  usePaletteAction("categorize", categorizeNow, ready);
  usePaletteAction("recategorize", askRecategorize, ready);

  if (status.isPending && !statusError) return null;

  return (
    <>
      {reason && (
        <p className="basis-full order-last text-sm text-muted-foreground">
          <span id={reasonId}>{reason}</span>
          {unreachable && (
            <>
              {" "}
              <Link to="/settings" search={{ tab: "ai", setting: "ollama" }} className={settingsLink}>
                Set it up in Settings.
              </Link>
            </>
          )}
        </p>
      )}
      <Button
        ref={categorizeButton}
        variant="outline"
        aria-disabled={blocked}
        aria-describedby={reason ? reasonId : undefined}
        onClick={categorizeNow}
      >
        <SparklesIcon aria-hidden="true" />
        Categorize now
      </Button>
      <Button
        ref={recategorizeButton}
        variant="outline"
        aria-disabled={blocked}
        aria-describedby={reason ? reasonId : undefined}
        onClick={askRecategorize}
      >
        Recategorize all
      </Button>
      {(statusError || settings.isError || job.isError || start.isError) && (
        <div className="flex basis-full order-last flex-col items-start gap-3">
          {statusError && (
            <div className="flex flex-col items-start gap-3">
              <CommandErrorAlert key={status.errorUpdatedAt} title="Couldn't check Ollama" error={statusError} />
              <Button variant="outline" aria-disabled={status.isFetching} onClick={retryStatus}>
                {status.isFetching ? "Trying again…" : "Try again"}
              </Button>
            </div>
          )}
          {settings.isError && <CommandErrorAlert title="Couldn't load Ollama settings" error={settings.error} />}
          {job.isError && <CommandErrorAlert title="Couldn't check for a running job" error={job.error} />}
          {start.isError && <CommandErrorAlert title="Couldn't start categorizing" error={start.error} />}
        </div>
      )}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            recategorizeButton.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Recategorize all?</AlertDialogTitle>
            <AlertDialogDescription>
              Rows you set yourself or that a nickname sets stay as they are. Model answers you already reviewed are replaced and
              need reviewing again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button onClick={recategorize}>Recategorize all</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
