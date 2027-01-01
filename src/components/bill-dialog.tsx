import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { billTypeLabels, ownerChoices } from "@/components/budget-table";
import { CategorySelect } from "@/components/category-select";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { TextField } from "@/components/text-field";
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { addBill, deleteBill, updateBill } from "@/lib/commands";
import { formatMonth } from "@/lib/dates";
import { focusFirstInvalid } from "@/lib/focus";
import { plainCents } from "@/lib/money";
import { invalidate } from "@/lib/query-keys";
import { billAmountError, textError } from "@/lib/validation";
import type { BillType } from "@/types/bindings/BillType";
import type { BillDialogProps, BillFormProps, FieldErrors, FormFieldProps } from "@/types/ui";

export function BillDialog({ target, open, onOpenChange, onCloseAutoFocus }: BillDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto" onCloseAutoFocus={onCloseAutoFocus}>
        {open && <BillForm {...target} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function FormField({ id, label, error, children }: FormFieldProps) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function BillForm({ month, owners, bill, categoryId: startCategoryId, onClose }: BillFormProps) {
  const queryClient = useQueryClient();
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [name, setName] = useState(bill?.name ?? "");
  const [amount, setAmount] = useState(bill ? plainCents(bill.amountCents) : "");
  const [categoryId, setCategoryId] = useState(bill?.categoryId ?? startCategoryId ?? null);
  const [owner, setOwner] = useState(bill?.owner ?? "");
  const [billType, setBillType] = useState<BillType | null>(bill?.billType ?? null);
  const [submitted, setSubmitted] = useState(false);
  const [removing, setRemoving] = useState(false);
  const done = async () => {
    await invalidate(queryClient, "budget");
    onClose();
  };
  const save = useMutation({
    mutationFn: (fields: { categoryId: number; billType: BillType }) =>
      bill ? updateBill({ id: bill.id, name, amount, owner, ...fields }) : addBill({ month, name, amount, owner, ...fields }),
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: deleteBill, onSuccess: done });

  const errors: FieldErrors = submitted
    ? {
        name: textError(name, "a bill name"),
        amount: billAmountError(amount),
        category: categoryId === null ? "Pick a category." : undefined,
        owner: owner ? undefined : "Pick an owner.",
        type: billType ? undefined : "Choose need or want.",
      }
    : {};

  function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending) return;
    flushSync(() => setSubmitted(true));
    if (categoryId === null || billType === null || !owner || textError(name, "") || billAmountError(amount)) {
      focusFirstInvalid(formRef.current);
      return;
    }
    save.mutate({ categoryId, billType });
  }

  const change = <T,>(set: (value: T) => void) => (value: T) => {
    save.reset();
    set(value);
  };
  const invalid = (field: string) => ({
    "aria-invalid": errors[field] ? true : undefined,
    "aria-describedby": errors[field] ? `${id}-${field}-error` : undefined,
  });

  return (
    <form ref={formRef} noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="wrap-anywhere">{bill ? `Edit ${bill.name}` : "Add a bill"}</DialogTitle>
        <DialogDescription>What you expect to pay in {formatMonth(month)}. Other months stay as they are.</DialogDescription>
      </DialogHeader>
      <TextField label="Bill" name="name" autoComplete="off" value={name} error={errors.name} onChange={(event) => change(setName)(event.target.value)} />
      <TextField
        label="Monthly amount"
        name="amount"
        inputMode="decimal"
        autoComplete="off"
        className="w-40 text-right tabular-nums"
        value={amount}
        error={errors.amount}
        onChange={(event) => change(setAmount)(event.target.value)}
      />
      <FormField id={`${id}-category`} label="Category" error={errors.category}>
        <CategorySelect id={`${id}-category`} value={categoryId} onChange={change(setCategoryId)} spendingOnly {...invalid("category")} />
      </FormField>
      <FormField id={`${id}-owner`} label="Owner" error={errors.owner}>
        <Select value={owner} onValueChange={change(setOwner)}>
          <SelectTrigger id={`${id}-owner`} className="w-full" {...invalid("owner")}>
            <SelectValue placeholder="Pick an owner" />
          </SelectTrigger>
          <SelectContent position="popper">
            {ownerChoices(owners, bill?.owner ?? "").map((choice) => (
              <SelectItem key={choice} value={choice}>
                {choice}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm leading-none font-medium">Type</legend>
        <RadioGroup value={billType ?? ""} onValueChange={(next) => change(setBillType)(next as BillType)} className="flex flex-wrap gap-x-4 gap-y-2 pt-1">
          {Object.entries(billTypeLabels).map(([value, label]) => (
            <div key={value} className="flex items-center gap-2">
              <RadioGroupItem id={`${id}-${value}`} value={value} className="border-muted-foreground" {...invalid("type")} />
              <Label htmlFor={`${id}-${value}`} className="font-normal">
                {label}
              </Label>
            </div>
          ))}
        </RadioGroup>
        {errors.type && (
          <p id={`${id}-type-error`} className="text-sm text-destructive">
            {errors.type}
          </p>
        )}
      </fieldset>
      {save.error && <CommandErrorAlert title="Couldn't save the bill" error={save.error} />}
      <DialogFooter>
        {bill && (
          <Button type="button" variant="destructive" className="sm:mr-auto" onClick={() => setRemoving(true)}>
            Remove bill
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" aria-disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save bill"}
        </Button>
      </DialogFooter>
      {bill && (
        <AlertDialog open={removing} onOpenChange={(next) => !remove.isPending && setRemoving(next)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="wrap-anywhere">Remove {bill.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                This removes it from {formatMonth(month)} only. Your transactions don't change. You can't undo this.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {remove.isError && <CommandErrorAlert title="Couldn't remove the bill" error={remove.error} />}
            <AlertDialogFooter>
              <AlertDialogCancel aria-disabled={remove.isPending}>Cancel</AlertDialogCancel>
              <Button
                type="button"
                variant="destructive"
                aria-disabled={remove.isPending}
                onClick={() => !remove.isPending && remove.mutate({ id: bill.id })}
              >
                {remove.isPending ? "Removing…" : "Remove bill"}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </form>
  );
}
