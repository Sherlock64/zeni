import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { cancelJob, readAttachment, readReceiptPage } from "@/lib/commands";
import { plainCents } from "@/lib/money";
import { renderPdfPageImages } from "@/lib/pdf";
import { ollamaSettingsQuery } from "@/lib/queries";
import { prepareImage, turnUpsideDown } from "@/lib/receipt-image";
import type { Attachment } from "@/types/bindings/Attachment";
import type { ReceiptPage } from "@/types/bindings/ReceiptPage";
import type { Transaction } from "@/types/bindings/Transaction";
import type { CommandError } from "@/types/command";
import type { LineFill } from "@/types/ui";

export function useReceiptFill(row: Transaction, lineCount: number) {
  const queryClient = useQueryClient();
  const settings = useQuery(ollamaSettingsQuery);
  const [reading, setReading] = useState<Attachment | null>(null);
  const [error, setError] = useState<CommandError | null>(null);
  const [fills, setFills] = useState<LineFill[]>([]);
  const [confirming, setConfirming] = useState<Attachment | null>(null);
  const seq = useRef(0);
  const stopped = useRef(false);
  const active = useRef(false);
  const inFlight = useRef(false);

  const read = useCallback(async (image: string) => {
    if (stopped.current) return null;
    inFlight.current = true;
    try {
      return await readReceiptPage({ image });
    } finally {
      inFlight.current = false;
    }
  }, []);

  const push = useCallback(
    (page: ReceiptPage, replace: boolean) => {
      const lines = page.lines.map((l) => ({ name: l.name, amount: plainCents(l.amountCents), categoryId: l.categoryId ?? row.categoryId }));
      setFills((all) => [...all, { seq: ++seq.current, replace, lines }]);
    },
    [row.categoryId],
  );

  const run = useCallback(
    async (attachment: Attachment) => {
      active.current = true;
      stopped.current = false;
      setError(null);
      setReading(attachment);
      let first = true;
      const add = (page: ReceiptPage) => {
        push(page, first);
        first = false;
      };
      try {
        const bytes = await readAttachment({ attachmentId: attachment.id });
        if (attachment.kind === "pdf") {
          for await (const image of renderPdfPageImages(bytes)) {
            const page = await read(image);
            if (!page || stopped.current) break;
            add(page);
          }
        } else {
          const image = await prepareImage(bytes);
          let page = await read(image);
          if (page && !page.addsUp) {
            const again = await read(await turnUpsideDown(image));
            page = again && again.addsUp ? again : again ? page : null;
          }
          if (page && !stopped.current) add(page);
        }
      } catch (failure) {
        if (!stopped.current) setError(failure as CommandError);
      } finally {
        active.current = false;
        setReading(null);
      }
    },
    [push, read],
  );

  const request = useCallback(
    async (attachment: Attachment) => {
      if (active.current) return;
      const current = await queryClient.fetchQuery(ollamaSettingsQuery);
      if (!current.receiptModel || active.current) return;
      if (lineCount > 0) setConfirming(attachment);
      else run(attachment);
    },
    [queryClient, lineCount, run],
  );

  const stop = useCallback(() => {
    stopped.current = true;
    if (inFlight.current) cancelJob().catch(() => undefined);
  }, []);

  useEffect(
    () => () => {
      if (active.current) stop();
    },
    [stop],
  );

  return {
    reading,
    error,
    fills,
    confirming,
    noModel: settings.data ? !settings.data.receiptModel : false,
    request,
    stop,
    confirm: () => {
      if (confirming) run(confirming);
      setConfirming(null);
    },
    dismiss: () => setConfirming(null),
  };
}
