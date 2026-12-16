import { useState } from "react";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { TransactionAttachments } from "@/components/transaction-attachments";
import { TransactionLines } from "@/components/transaction-lines";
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
import { useReceiptFill } from "@/hooks/use-receipt-fill";
import type { TransactionDetailsProps } from "@/types/ui";

export function TransactionDetails({ row, startSplit }: TransactionDetailsProps) {
  const [lineCount, setLineCount] = useState(0);
  const fill = useReceiptFill(row, lineCount);
  return (
    <>
      <TransactionLines key={String(startSplit)} row={row} startSplit={startSplit} fills={fill.fills} onLineCount={setLineCount} />
      {fill.reading && (
        <div className="flex items-center gap-3">
          <span role="status">Reading {fill.reading.name}…</span>
          <Button variant="outline" size="sm" onClick={fill.stop}>
            Stop
          </Button>
        </div>
      )}
      {fill.error && <CommandErrorAlert title="Couldn't read the receipt" error={fill.error} />}
      <TransactionAttachments row={row} fill={{ reading: fill.reading?.name ?? null, hint: fill.noModel, onFill: fill.request }} />
      <AlertDialog open={fill.confirming !== null} onOpenChange={(open) => !open && fill.dismiss()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace the lines?</AlertDialogTitle>
            <AlertDialogDescription>
              AI fill replaces the lines now in the editor with what it reads. Nothing is stored until you save.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button onClick={fill.confirm}>Replace lines</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
