import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useRef, useState } from "react";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { addAccount, updateAccount } from "@/lib/commands";
import { invalidate } from "@/lib/query-keys";
import { accountNumberError, ownerError, routingNumberError, textError } from "@/lib/validation";
import type { AccountKind } from "@/types/bindings/AccountKind";
import type { AccountDialogProps, FieldErrors } from "@/types/ui";

export const accountKindLabels: Record<AccountKind, string> = { checking: "Checking", savings: "Savings" };

const blank = { name: "", kind: "checking" as AccountKind, owner: "", bankName: "", accountNumber: "", routingNumber: "" };

// Add an account, or edit the one passed in. Account and routing numbers can only be entered when adding.
export function AccountDialog({ editing, open, onOpenChange, onCloseAutoFocus, ...form }: AccountDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto" onCloseAutoFocus={onCloseAutoFocus}>
        {/* Mounted only while open, so each opening starts from the account's current values. */}
        {open && <AccountForm editing={editing} onOpenChange={onOpenChange} {...form} />}
      </DialogContent>
    </Dialog>
  );
}

function AccountForm({ editing, onOpenChange, initial, onSaved }: Omit<AccountDialogProps, "open" | "onCloseAutoFocus">) {
  const queryClient = useQueryClient();
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [form, setForm] = useState(editing ? { ...blank, ...editing } : { ...blank, ...initial });
  const [submitted, setSubmitted] = useState(false);
  // Carries account and routing numbers when adding, so it keeps no copy once done.
  const save = useMutation({
    mutationFn: () =>
      editing
        ? updateAccount({ accountId: editing.id, name: form.name, kind: form.kind, owner: form.owner, bankName: form.bankName })
        : addAccount(form),
    gcTime: 0,
    onSuccess: async (account) => {
      await invalidate(queryClient, "accounts");
      if (onSaved) onSaved(account);
      else onOpenChange(false);
    },
  });

  function validate(): FieldErrors {
    const errors: FieldErrors = {
      name: textError(form.name, "an account name"),
      owner: ownerError(form.owner),
      bankName: textError(form.bankName, "the bank name"),
      ...(!editing && {
        accountNumber: accountNumberError(form.accountNumber),
        routingNumber: routingNumberError(form.routingNumber),
      }),
    };
    return Object.fromEntries(Object.entries(errors).filter(([, message]) => message));
  }
  const errors = submitted ? validate() : {};

  function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending) return;
    setSubmitted(true);
    const [first] = Object.keys(validate());
    if (first) {
      formRef.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
      return;
    }
    save.mutate();
  }

  const field = (name: Exclude<keyof typeof form, "kind">) => ({
    name,
    value: form[name],
    error: errors[name],
    autoComplete: "off",
    onChange: (event: { target: { value: string } }) => {
      save.reset();
      setForm({ ...form, [name]: event.target.value });
    },
  });

  return (
    <form ref={formRef} noValidate onSubmit={submit} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="break-words">{editing ? `Edit ${editing.name}` : "Add an account"}</DialogTitle>
        <DialogDescription>
          {editing
            ? "Account and routing numbers can't be changed. To change them, delete the account and add it again."
            : "Account and routing numbers are stored encrypted and can't be changed later."}
        </DialogDescription>
      </DialogHeader>
      <TextField label="Account name" aria-required="true" {...field("name")} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm leading-none font-medium">Type</legend>
        <RadioGroup
          value={form.kind}
          onValueChange={(next) => {
            save.reset();
            setForm({ ...form, kind: next as AccountKind });
          }}
          className="flex flex-wrap gap-x-4 gap-y-2 pt-1"
        >
          {Object.entries(accountKindLabels).map(([value, label]) => (
            <div key={value} className="flex items-center gap-2">
              <RadioGroupItem id={`${id}-${value}`} value={value} className="border-muted-foreground" />
              <Label htmlFor={`${id}-${value}`} className="font-normal">
                {label}
              </Label>
            </div>
          ))}
        </RadioGroup>
      </fieldset>
      <TextField label="Owner" hint="Optional. Groups accounts by who owns them." {...field("owner")} />
      <TextField label="Bank name" aria-required="true" {...field("bankName")} />
      {!editing && (
        <>
          <TextField label="Account number" inputMode="numeric" aria-required="true" {...field("accountNumber")} />
          <TextField label="Routing number" inputMode="numeric" aria-required="true" {...field("routingNumber")} />
        </>
      )}
      {save.error && <CommandErrorAlert title="Couldn't save the account" error={save.error} />}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button type="submit" aria-disabled={save.isPending}>
          Save account
        </Button>
      </DialogFooter>
    </form>
  );
}
