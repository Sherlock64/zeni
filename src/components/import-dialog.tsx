import { useQuery } from "@tanstack/react-query";
import { PlusIcon, UploadIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { AccountDialog } from "@/components/account-dialog";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { accountsQuery } from "@/lib/queries";
import type { ImportDialogProps } from "@/types/ui";

export function ImportDialog({ needed, busy, cancelling, onChoose, onContinue, onClose, onCloseAutoFocus }: ImportDialogProps) {
  const id = useId();
  const accounts = useQuery(accountsQuery);
  const [picked, setPicked] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [missing, setMissing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const accountId = picked ?? needed?.defaultAccountId ?? (accounts.data?.length === 1 ? accounts.data[0].id : null);

  function submit() {
    if (busy || cancelling) return;
    if (!needed) onChoose(accountId);
    else if (accountId === null) setMissing(true);
    else onContinue(accountId);
  }

  function close() {
    if (!busy && !cancelling) onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>Import a file</DialogTitle>
          <DialogDescription className="break-words">
            {needed
              ? `Pick an account to import ${needed.fileName} into.`
              : "Pick the account to import this file into. An OFX or QFX file's own account number wins."}
          </DialogDescription>
        </DialogHeader>
        {accounts.isError ? (
          <div className="flex flex-col items-start gap-3">
            <CommandErrorAlert title="Couldn't load accounts" error={accounts.error} />
            <Button variant="outline" onClick={() => !accounts.isFetching && accounts.refetch()} aria-disabled={accounts.isFetching}>
              Try again
            </Button>
          </div>
        ) : !accounts.data ? (
          <Skeleton aria-hidden="true" className="h-9 w-full" />
        ) : accounts.data.length === 0 ? (
          <div className="flex flex-col items-start gap-3">
            <p>No account found, create a new account?</p>
            <Button variant="outline" onClick={() => setCreating(true)}>
              <PlusIcon aria-hidden="true" />
              Create account
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Label htmlFor={id}>Account</Label>
            <Select value={accountId === null ? "" : String(accountId)} onValueChange={(value) => setPicked(Number(value))}>
              <SelectTrigger
                ref={trigger}
                id={id}
                className="w-full"
                aria-invalid={(missing && accountId === null) || undefined}
                aria-describedby={missing && accountId === null ? `${id}-error` : undefined}
              >
                <SelectValue placeholder="Choose an account" />
              </SelectTrigger>
              <SelectContent position="popper">
                {accounts.data.map((account) => (
                  <SelectItem key={account.id} value={String(account.id)}>
                    {account.name} ({account.bankName})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {missing && accountId === null && (
              <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
                Choose an account.
              </p>
            )}
            <Button variant="outline" className="self-start" onClick={() => setCreating(true)}>
              <PlusIcon aria-hidden="true" />
              Create account
            </Button>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={close} aria-disabled={busy || cancelling}>
            {cancelling ? "Cancelling…" : "Cancel"}
          </Button>
          <Button onClick={submit} aria-disabled={busy || cancelling}>
            {!needed && <UploadIcon aria-hidden="true" />}
            {busy ? "Importing…" : needed ? "Continue" : "Choose file"}
          </Button>
        </DialogFooter>
        <AccountDialog
          editing={null}
          open={creating}
          onOpenChange={setCreating}
          onSaved={(account) => {
            setPicked(account.id);
            setCreating(false);
          }}
          onCloseAutoFocus={(event) => {
            if (!trigger.current) return;
            event.preventDefault();
            trigger.current.focus();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
