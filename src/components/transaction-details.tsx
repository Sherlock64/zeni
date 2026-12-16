import { TransactionAttachments } from "@/components/transaction-attachments";
import { TransactionLines } from "@/components/transaction-lines";
import type { TransactionDetailsProps } from "@/types/ui";

export function TransactionDetails({ row, startSplit }: TransactionDetailsProps) {
  return (
    <>
      <TransactionLines key={String(startSplit)} row={row} startSplit={startSplit} />
      <TransactionAttachments row={row} />
    </>
  );
}
