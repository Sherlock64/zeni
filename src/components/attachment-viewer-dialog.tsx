import { useEffect, useState } from "react";
import { CircleAlertIcon } from "lucide-react";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useAttachmentUrl } from "@/hooks/use-attachment-url";
import { openAttachment, readAttachment } from "@/lib/commands";
import { renderPdf } from "@/lib/pdf";
import type { CommandError } from "@/types/command";
import type { AttachmentViewerDialogProps, LoadedAttachment } from "@/types/ui";

export function AttachmentViewerDialog({ attachment, onClose }: AttachmentViewerDialogProps) {
  const id = attachment?.id ?? 0;
  const isPdf = attachment?.kind === "pdf";
  const [loaded, setLoaded] = useState<LoadedAttachment | null>(null);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<unknown>(null);
  const current = loaded?.id === id && attachment ? loaded : null;
  const imageUrl = useAttachmentUrl(isPdf ? undefined : current?.bytes);

  useEffect(() => {
    if (!attachment) return;
    let live = true;
    setOpenError(null);
    readAttachment({ attachmentId: attachment.id }).then(
      (bytes) => {
        if (!live) return;
        setLoaded({ id: attachment.id, bytes });
        if (attachment.kind === "pdf") {
          renderPdf(bytes).then(
            (pages) => live && setLoaded({ id: attachment.id, bytes, pages }),
            () => live && setLoaded({ id: attachment.id, bytes, pdfFailed: true }),
          );
        }
      },
      (error) => live && setLoaded({ id: attachment.id, error }),
    );
    return () => {
      live = false;
      setLoaded(null);
    };
  }, [attachment]);

  async function openExternally() {
    if (opening) return;
    setOpening(true);
    setOpenError(null);
    try {
      await openAttachment({ attachmentId: id });
    } catch (error) {
      setOpenError(error);
    } finally {
      setOpening(false);
    }
  }

  return (
    <Dialog open={attachment !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="break-words">{attachment?.name}</DialogTitle>
          <DialogDescription className="sr-only">Preview of the attached file.</DialogDescription>
        </DialogHeader>
        {current?.error !== undefined && <CommandErrorAlert title="Couldn't read the file" error={current.error as CommandError} />}
        {current?.pdfFailed && (
          <Alert variant="destructive">
            <CircleAlertIcon aria-hidden="true" />
            <AlertDescription>This PDF can't be shown here. Open it in the system viewer instead.</AlertDescription>
          </Alert>
        )}
        {attachment && !current?.error && !current?.pdfFailed && !imageUrl && !current?.pages && <Skeleton aria-hidden="true" className="h-64 w-full" />}
        {imageUrl && attachment && <img src={imageUrl} alt={attachment.name} className="max-h-[70vh] w-full object-contain" />}
        {current?.pages?.map((src, index, all) => (
          <img key={index} src={src} alt={`Page ${index + 1} of ${all.length}`} className="w-full" />
        ))}
        {openError !== null && <CommandErrorAlert title="Couldn't open the file" error={openError as CommandError} />}
        <Button variant="outline" className="self-start" aria-disabled={opening} onClick={openExternally}>
          Open in system viewer
        </Button>
      </DialogContent>
    </Dialog>
  );
}
