import { useEffect, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, CircleAlertIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useAttachmentUrl } from "@/hooks/use-attachment-url";
import { formatSize } from "@/lib/backup-format";
import { openAttachment, readAttachment } from "@/lib/commands";
import { renderPdf } from "@/lib/pdf";
import type { CommandError } from "@/types/command";
import type { AttachmentViewerDialogProps, LoadedAttachment } from "@/types/ui";

const STEP = 0.25;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;

export function AttachmentViewerDialog({ attachment, onClose }: AttachmentViewerDialogProps) {
  const id = attachment?.id ?? 0;
  const isPdf = attachment?.kind === "pdf";
  const [loaded, setLoaded] = useState<LoadedAttachment | null>(null);
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(0);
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
      setZoom(1);
      setPage(0);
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

  const pages = current?.pages;
  const showing = pages?.[Math.min(page, pages.length - 1)];
  const picture = imageUrl ?? showing;
  const size = { width: `${zoom * 100}%`, maxWidth: "none" };

  return (
    <Dialog open={attachment !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="break-words">{attachment?.name}</DialogTitle>
          <DialogDescription>{attachment && formatSize(attachment.sizeBytes)}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="icon" aria-label="Zoom out" aria-disabled={zoom <= MIN_ZOOM} onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - STEP))}>
            <ZoomOutIcon aria-hidden="true" />
          </Button>
          <Button variant="outline" size="icon" aria-label="Zoom in" aria-disabled={zoom >= MAX_ZOOM} onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + STEP))}>
            <ZoomInIcon aria-hidden="true" />
          </Button>
          {pages && (
            <>
              <Button variant="outline" size="icon" aria-label="Previous page" aria-disabled={page <= 0} onClick={() => setPage((n) => Math.max(0, n - 1))}>
                <ChevronLeftIcon aria-hidden="true" />
              </Button>
              <span>{`Page ${page + 1} of ${pages.length}`}</span>
              <Button variant="outline" size="icon" aria-label="Next page" aria-disabled={page >= pages.length - 1} onClick={() => setPage((n) => Math.min(pages.length - 1, n + 1))}>
                <ChevronRightIcon aria-hidden="true" />
              </Button>
            </>
          )}
          <Button variant="outline" className="ml-auto" aria-disabled={opening} onClick={openExternally}>
            Open in system viewer
          </Button>
        </div>
        {current?.error !== undefined && <CommandErrorAlert title="Couldn't read the file" error={current.error as CommandError} />}
        {current?.pdfFailed && (
          <Alert variant="destructive">
            <CircleAlertIcon aria-hidden="true" />
            <AlertDescription>This PDF can't be shown here. Open it in the system viewer instead.</AlertDescription>
          </Alert>
        )}
        {openError !== null && <CommandErrorAlert title="Couldn't open the file" error={openError as CommandError} />}
        <div className="min-h-0 flex-1 overflow-auto">
          {attachment && !current?.error && !current?.pdfFailed && !picture && <Skeleton aria-hidden="true" className="h-64 w-full" />}
          {picture && attachment && <img src={picture} alt={pages ? `Page ${page + 1} of ${pages.length}` : attachment.name} style={size} className="mx-auto" />}
        </div>
      </DialogContent>
    </Dialog>
  );
}
