import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { CategorySelect } from "@/components/category-select";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { listTransactionLines, saveTransactionLines } from "@/lib/commands";
import { formatCents } from "@/lib/money";
import { invalidate, LEDGER_KEY } from "@/lib/query-keys";
import { categoriesQuery } from "@/lib/queries";
import { lineAmountError } from "@/lib/validation";
import type { LineDraft, TransactionLinesProps } from "@/types/ui";

const amountCents = (text: string) => {
  if (lineAmountError(text)) return 0;
  const match = /^(-?)\$?(\d+)(?:\.(\d*))?$/.exec(text.startsWith("$-") ? `-${text.slice(2)}` : text);
  if (!match) return 0;
  const cents = Number(match[2]) * 100 + Number((match[3] ?? "").slice(0, 2).padEnd(2, "0"));
  return match[1] ? -cents : cents;
};

const plain = (cents: number) => `${cents < 0 ? "-" : ""}${Math.trunc(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, "0")}`;

const nameError = (name: string) => (!name.trim() ? "Enter a name." : [...name.trim()].length > 100 ? "Use at most 100 characters." : undefined);

export function TransactionLines({ row, startSplit }: TransactionLinesProps) {
  const queryClient = useQueryClient();
  const base = useId();
  const nextKey = useRef(0);
  const [draft, setDraft] = useState<LineDraft[] | null>(() => (startSplit ? [{ key: nextKey.current++, name: "", amount: "", categoryId: row.categoryId }] : null));
  const [submitted, setSubmitted] = useState(false);
  const stored = useQuery({
    queryKey: [...LEDGER_KEY, "list_transaction_lines", row.id],
    queryFn: () => listTransactionLines({ transactionId: row.id }),
  });
  const categories = useQuery(categoriesQuery);
  const save = useMutation({
    mutationFn: (lines: LineDraft[]) =>
      saveTransactionLines({ transactionId: row.id, lines: lines.map(({ name, amount, categoryId }) => ({ name, amount, categoryId })) }),
    onSuccess: async () => {
      await invalidate(queryClient, "category");
      setDraft(null);
      setSubmitted(false);
    },
  });

  if (stored.isPending || (stored.data?.length && categories.isPending)) return <Skeleton aria-hidden="true" className="h-24 w-full" />;
  if (stored.isError) {
    return (
      <div className="flex flex-col gap-3">
        <CommandErrorAlert title="Couldn't load lines" error={stored.error} />
        <Button variant="outline" className="self-start" onClick={() => stored.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const blank = (): LineDraft => ({ key: nextKey.current++, name: "", amount: "", categoryId: row.categoryId });
  const lines: LineDraft[] | null =
    draft ?? (stored.data.length ? stored.data.map((l, i) => ({ key: -1 - i, name: l.name, amount: plain(l.amountCents), categoryId: l.categoryId })) : null);

  if (!lines) {
    return (
      <div className="flex items-center gap-3">
        <span className="text-muted-foreground">Not split</span>
        <Button variant="outline" onClick={() => setDraft([blank()])}>
          Split into lines
        </Button>
      </div>
    );
  }

  const change = (key: number, patch: Partial<LineDraft>) => setDraft(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const discrepancy = Math.abs(row.amountCents) - lines.reduce((sum, l) => sum + amountCents(l.amount), 0);
  const invalid = lines.some((l) => nameError(l.name) || lineAmountError(l.amount));

  function submit(current: LineDraft[]) {
    if (save.isPending) return;
    setSubmitted(true);
    if (!invalid) save.mutate(current);
  }

  return (
    <div className="flex flex-col gap-3">
      {lines.map((line, index) => {
        const n = index + 1;
        const nameMessage = submitted ? nameError(line.name) : undefined;
        const amountMessage = submitted ? lineAmountError(line.amount) : undefined;
        const nameId = `${base}-${line.key}-name`;
        const amountId = `${base}-${line.key}-amount`;
        return (
          <div key={line.key} className="flex flex-wrap items-start gap-2">
            <div className="flex min-w-48 flex-1 flex-col gap-1">
              <Input
                aria-label={`Line ${n} name`}
                value={line.name}
                aria-invalid={nameMessage ? true : undefined}
                aria-describedby={nameMessage ? nameId : undefined}
                onChange={(event) => change(line.key, { name: event.target.value })}
              />
              {nameMessage && (
                <p id={nameId} className="text-sm text-destructive">
                  {nameMessage}
                </p>
              )}
            </div>
            <div className="flex w-32 flex-col gap-1">
              <Input
                aria-label={`Line ${n} amount`}
                inputMode="decimal"
                className="text-right tabular-nums"
                value={line.amount}
                aria-invalid={amountMessage ? true : undefined}
                aria-describedby={amountMessage ? amountId : undefined}
                onChange={(event) => change(line.key, { amount: event.target.value })}
              />
              {amountMessage && (
                <p id={amountId} className="text-sm text-destructive">
                  {amountMessage}
                </p>
              )}
            </div>
            <div className="w-48">
              <CategorySelect
                aria-label={`Line ${n} category`}
                value={line.categoryId}
                uncategorizedLabel="Uncategorized"
                onChange={(categoryId) => change(line.key, { categoryId })}
              />
            </div>
            <Button variant="ghost" size="icon" aria-label={`Remove line ${n}`} onClick={() => setDraft(lines.filter((l) => l.key !== line.key))}>
              <XIcon aria-hidden="true" />
            </Button>
          </div>
        );
      })}
      {discrepancy !== 0 && (
        <>
          <div role="group" aria-label="Discrepancy" className="flex items-center gap-2 text-warning">
            <TriangleAlertIcon aria-hidden="true" className="size-4" />
            <span>Discrepancy</span>
            <span className="tabular-nums">{formatCents(discrepancy)}</span>
            <span className="text-muted-foreground">{row.category ?? "Uncategorized"}</span>
          </div>
          <p className="text-sm text-warning">The lines don't add up to the bank amount. You can still save.</p>
        </>
      )}
      {save.isError && <CommandErrorAlert title="Couldn't save lines" error={save.error} />}
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => setDraft([...lines, blank()])}>
          <PlusIcon aria-hidden="true" />
          Add line
        </Button>
        <Button aria-disabled={save.isPending} onClick={() => submit(lines)}>
          Save
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setDraft(null);
            setSubmitted(false);
            save.reset();
          }}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
