import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileTextIcon, PaperclipIcon, SparklesIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { AttachmentViewerDialog } from "@/components/attachment-viewer-dialog";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { Skeleton } from "@/components/ui/skeleton";
import { useAttachmentUrl } from "@/hooks/use-attachment-url";
import { attachFiles, listAttachments, readAttachment, removeAttachment } from "@/lib/commands";
import { formatSize } from "@/lib/backup-format";
import { invalidate } from "@/lib/query-keys";
import type { Attachment } from "@/types/bindings/Attachment";
import type { RefusedAttachment } from "@/types/bindings/RefusedAttachment";
import type { AttachmentThumbnailProps, TransactionAttachmentsProps } from "@/types/ui";

function AttachmentThumbnail({ attachment }: AttachmentThumbnailProps) {
  const [bytes, setBytes] = useState<ArrayBuffer>();
  useEffect(() => {
    let live = true;
    readAttachment({ attachmentId: attachment.id }).then(
      (data) => live && setBytes(data),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [attachment.id]);
  const url = useAttachmentUrl(bytes);
  return url ? <img src={url} alt={attachment.name} aria-hidden="true" className="size-8 rounded object-cover" /> : <span className="size-8 rounded bg-muted" aria-hidden="true" />;
}

export function TransactionAttachments({ row, fill }: TransactionAttachmentsProps) {
  const queryClient = useQueryClient();
  const [viewing, setViewing] = useState<Attachment | null>(null);
  const [removing, setRemoving] = useState<Attachment | null>(null);
  const [refused, setRefused] = useState<RefusedAttachment[]>([]);
  const key = ["list_attachments", row.id];
  const stored = useQuery({
    queryKey: key,
    queryFn: () => listAttachments({ transactionId: row.id }),
  });
  const attach = useMutation({
    mutationFn: () => attachFiles({ transactionId: row.id }),
    onSuccess: async (result) => {
      setRefused(result.refused);
      queryClient.setQueryData<Attachment[]>(key, (old = []) => [...old, ...result.attached]);
      await invalidate(queryClient, "attachment");
    },
  });
  const remove = useMutation({
    mutationFn: (id: number) => removeAttachment({ attachmentId: id }),
    onSuccess: async (_, id) => {
      queryClient.setQueryData<Attachment[]>(key, (old = []) => old.filter((a) => a.id !== id));
      await invalidate(queryClient, "attachment");
    },
    onSettled: () => setRemoving(null),
  });

  let body;
  if (stored.isPending) {
    body = <Skeleton aria-hidden="true" className="h-10 w-full" />;
  } else if (stored.isError) {
    body = (
      <div className="flex flex-col gap-3">
        <CommandErrorAlert title="Couldn't load attachments" error={stored.error} />
        <Button variant="outline" className="self-start" onClick={() => stored.refetch()}>
          Try again
        </Button>
      </div>
    );
  } else if (stored.data.length === 0) {
    body = <span className="text-muted-foreground">No attachments</span>;
  } else {
    body = (
      <ul className="flex flex-wrap gap-2">
        {stored.data.map((file) => (
          <li key={file.id} className="flex items-center rounded-md border">
            <Button variant="ghost" aria-label={`Open ${file.name}`} onClick={() => setViewing(file)}>
              {file.kind === "pdf" ? <FileTextIcon aria-hidden="true" /> : <AttachmentThumbnail attachment={file} />}
              <span className="max-w-48 truncate">{file.name}</span>
              <span className="text-muted-foreground">{formatSize(file.sizeBytes)}</span>
            </Button>
            {fill && (
              <Button
                variant="ghost"
                aria-label={`AI fill ${file.name}`}
                aria-disabled={fill.hint || fill.reading !== null}
                aria-describedby={fill.hint ? `ai-fill-hint-${row.id}` : undefined}
                onClick={() => !fill.hint && fill.reading === null && fill.onFill(file)}
              >
                <SparklesIcon aria-hidden="true" />
                AI fill
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Remove ${file.name}`}
              onClick={() => {
                remove.reset();
                setRemoving(file);
              }}
            >
              <XIcon aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section aria-labelledby={`attachments-${row.id}`} className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <h3 id={`attachments-${row.id}`} className="font-medium">
          Attachments
        </h3>
        <Button
          variant="outline"
          aria-disabled={attach.isPending}
          onClick={() => {
            if (attach.isPending) return;
            setRefused([]);
            attach.mutate();
          }}
        >
          <PaperclipIcon aria-hidden="true" />
          Attach…
        </Button>
      </div>
      {body}
      {fill?.hint && (
        <p id={`ai-fill-hint-${row.id}`} className="text-sm text-muted-foreground">
          Pick a receipt model in Settings → Ollama to use AI fill.
        </p>
      )}
      {remove.isError && <CommandErrorAlert title="Couldn't remove the file" error={remove.error} />}
      {attach.isError && <CommandErrorAlert title="Couldn't attach files" error={attach.error} />}
      {refused.length > 0 && (
        <Alert variant="destructive">
          <AlertDescription>
            <ul>
              {refused.map((file) => (
                <li key={file.name}>
                  {`${file.name}: ${file.reason}`}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      <AttachmentViewerDialog attachment={viewing} onClose={() => setViewing(null)} />
      <AlertDialog open={removing !== null} onOpenChange={(next) => !next && !remove.isPending && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">Remove {removing?.name}?</AlertDialogTitle>
            <AlertDialogDescription>Zeni deletes its copy of the file. The original stays where it is. Earlier backups keep their copy.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel aria-disabled={remove.isPending}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              aria-disabled={remove.isPending}
              onClick={() => removing && !remove.isPending && remove.mutate(removing.id)}
            >
              Remove
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
