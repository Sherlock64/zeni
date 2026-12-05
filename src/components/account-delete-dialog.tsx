import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CommandErrorAlert } from "@/components/command-error-alert";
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
import { accountDeleteCounts, deleteAccount } from "@/lib/commands";
import { invalidate } from "@/lib/query-keys";
import type { AccountDeleteDialogProps } from "@/types/ui";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// Confirms an account delete. Remount it (key) per account.
export function AccountDeleteDialog({ account, open, onOpenChange, onCloseAutoFocus }: AccountDeleteDialogProps) {
  const queryClient = useQueryClient();
  // Read afresh on every open: an import since the last one changes the counts.
  const counts = useQuery({
    queryKey: ["account_delete_counts", account.id],
    queryFn: () => accountDeleteCounts({ accountId: account.id }),
    enabled: open,
    gcTime: 0,
  });
  const remove = useMutation({
    mutationFn: deleteAccount,
    // Close once the list shows the change, so focus goes to a control that still exists.
    onSuccess: async () => {
      await invalidate(queryClient, "accountDelete");
      onOpenChange(false);
    },
  });
  // Never confirm without having shown what goes.
  const blocked = remove.isPending || !counts.data;

  function openChange(next: boolean) {
    if (remove.isPending) return;
    if (!next) remove.reset();
    onOpenChange(next);
  }

  return (
    <AlertDialog open={open} onOpenChange={openChange}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">Delete {account.name}?</AlertDialogTitle>
          <AlertDialogDescription className="wrap-anywhere">
            {counts.data
              ? `Zeni deletes ${account.name}, its ${count(counts.data.importCount, "import", "imports")} and ${count(counts.data.transactionCount, "transaction", "transactions")}. Only restoring a backup undoes this.`
              : `Zeni deletes ${account.name} with its imports and transactions. Only restoring a backup undoes this.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {counts.isError && (
          <div className="flex flex-col items-start gap-3">
            <CommandErrorAlert title="Couldn't count what would be deleted" error={counts.error} />
            <Button variant="outline" onClick={() => !counts.isFetching && counts.refetch()} aria-disabled={counts.isFetching}>
              Try again
            </Button>
          </div>
        )}
        {remove.isError && <CommandErrorAlert title="Couldn't delete the account" error={remove.error} />}
        <AlertDialogFooter>
          <AlertDialogCancel aria-disabled={remove.isPending}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            aria-disabled={blocked}
            onClick={() => !blocked && remove.mutate({ accountId: account.id })}
          >
            {remove.isPending ? "Deleting…" : "Delete account"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
