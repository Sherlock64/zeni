import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { plainCents } from "@/lib/money";
import { invalidate } from "@/lib/query-keys";
import type { AmountFieldProps, CellErrorProps } from "@/types/ui";

export function CellError({ id, error, saved }: CellErrorProps) {
  return (
    <>
      <p id={id} role="alert" className="text-sm whitespace-normal text-destructive empty:hidden">
        {error?.message}
      </p>
      <span role="status" className="sr-only">
        {saved && "Saved."}
      </span>
    </>
  );
}

export function AmountField({ label, cents, mutationKey, onSave }: AmountFieldProps) {
  const queryClient = useQueryClient();
  const errorId = useId();
  const change = useMutation({ mutationKey, mutationFn: onSave, onSuccess: () => invalidate(queryClient, "budget") });
  const [draft, setDraft] = useState<string | null>(null);

  function save() {
    if (draft === null || change.isPending) return;
    if (draft.trim() === plainCents(cents)) return revert();
    change.mutate(draft, { onSuccess: () => setDraft(null) });
  }

  function revert() {
    if (change.isPending) return;
    setDraft(null);
    change.reset();
  }

  return (
    <div className="flex flex-col gap-1">
      <Input
        inputMode="decimal"
        autoComplete="off"
        className="text-right tabular-nums"
        aria-label={label}
        aria-invalid={change.error ? true : undefined}
        aria-describedby={change.error ? errorId : undefined}
        readOnly={change.isPending}
        value={draft ?? plainCents(cents)}
        onChange={(event) => {
          change.reset();
          setDraft(event.target.value);
        }}
        onBlur={() => !change.isError && save()}
        onKeyDown={(event) => {
          if (event.key === "Enter") save();
          if (event.key === "Escape") revert();
        }}
      />
      <CellError id={errorId} error={change.error} saved={change.isSuccess} />
    </div>
  );
}
