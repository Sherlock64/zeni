import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CategorySelect } from "@/components/category-select";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/text-field";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { listTransactionLines, saveTransactionLines } from "@/lib/commands";
import { formatCents, plainCents } from "@/lib/money";
import { invalidate, LEDGER_KEY } from "@/lib/query-keys";
import { categoriesQuery } from "@/lib/queries";
import { lineAmountCents, lineAmountError } from "@/lib/validation";
import type { LineDraft, TransactionLinesProps } from "@/types/ui";

const nameError = (name: string) => (!name.trim() ? "Enter a name." : [...name.trim()].length > 100 ? "Use at most 100 characters." : undefined);

export function TransactionLines({ row, startSplit, fills, onLineCount }: TransactionLinesProps) {
  const queryClient = useQueryClient();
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

  const [applied, setApplied] = useState(() => Math.max(0, ...(fills ?? []).map((fill) => fill.seq)));
  const fresh = (fills ?? []).filter((fill) => fill.seq > applied);
  if (fresh.length) {
    setApplied(fresh[fresh.length - 1].seq);
    const base = (stored.data ?? []).map((l, i) => ({ key: -1 - i, name: l.name, amount: plainCents(l.amountCents), categoryId: l.categoryId }));
    const added = fresh.map((fill) => ({ replace: fill.replace, lines: fill.lines.map((l) => ({ ...l, key: nextKey.current++ })) }));
    setDraft(added.reduce((all, fill) => [...(fill.replace ? [] : all), ...fill.lines], draft ?? base));
    setSubmitted(false);
  }
  const lineCount = draft?.length ?? stored.data?.length ?? 0;
  useEffect(() => onLineCount?.(lineCount), [lineCount, onLineCount]);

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
    draft ?? (stored.data.length ? stored.data.map((l, i) => ({ key: -1 - i, name: l.name, amount: plainCents(l.amountCents), categoryId: l.categoryId })) : null);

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
  const discrepancy = Math.abs(row.amountCents) - lines.reduce((sum, l) => sum + lineAmountCents(l.amount), 0);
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
        return (
          <div key={line.key} className="flex flex-wrap items-start gap-2">
            <div className="flex min-w-48 flex-1 flex-col gap-1">
              <TextField
                label="Name"
                aria-label={`Line ${n} name`}
                value={line.name}
                error={nameMessage}
                onChange={(event) => change(line.key, { name: event.target.value })}
              />
            </div>
            <div className="flex w-32 flex-col gap-1">
              <TextField
                label="Amount"
                aria-label={`Line ${n} amount`}
                inputMode="decimal"
                className="text-right tabular-nums"
                value={line.amount}
                error={amountMessage}
                onChange={(event) => change(line.key, { amount: event.target.value })}
              />
            </div>
            <div className="flex w-48 flex-col gap-2">
              <Label htmlFor={`line-category-${line.key}`}>Category</Label>
              <CategorySelect
                id={`line-category-${line.key}`}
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
