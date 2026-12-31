import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { CategorySelect } from "@/components/category-select";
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
import { Label } from "@/components/ui/label";
import { deleteCategory } from "@/lib/commands";
import { invalidate } from "@/lib/query-keys";
import type { CategoryDeleteDialogProps } from "@/types/ui";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function CategoryDeleteDialog({ category, open, onOpenChange, onCloseAutoFocus }: CategoryDeleteDialogProps) {
  const queryClient = useQueryClient();
  const selectId = useId();
  const [replacementId, setReplacementId] = useState<number | null>(null);
  const remove = useMutation({
    mutationFn: (id: number) => deleteCategory({ id, replacementId }),
    onSuccess: async () => {
      await invalidate(queryClient, "category");
      onOpenChange(false);
    },
  });
  const used = category ? category.rowCount + category.nicknameCount + category.budgetMonthCount > 0 : false;

  return (
    <AlertDialog open={open} onOpenChange={(next) => !remove.isPending && onOpenChange(next)}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">Delete {category?.name}?</AlertDialogTitle>
          <AlertDialogDescription className="wrap-anywhere">
            {used && category
              ? `${category.name} is used by ${count(category.rowCount, "transaction", "transactions")} and ${count(category.nicknameCount, "nickname", "nicknames")}${category.budgetMonthCount > 0 ? `, and has bills in ${count(category.budgetMonthCount, "month", "months")} of your budget` : ""}.`
              : "No transactions, nicknames or bills use it."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {used && category && (
          <div className="flex flex-col gap-2">
            <Label htmlFor={selectId}>Move them to</Label>
            <CategorySelect
              id={selectId}
              value={replacementId}
              onChange={setReplacementId}
              excludeId={category.id}
              uncategorizedLabel="Leave uncategorized"
              disabled={remove.isPending}
            />
          </div>
        )}
        {remove.isError && <CommandErrorAlert title="Couldn't delete the category" error={remove.error} />}
        <AlertDialogFooter>
          <AlertDialogCancel aria-disabled={remove.isPending}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            aria-disabled={remove.isPending}
            onClick={() => category && !remove.isPending && remove.mutate(category.id)}
          >
            {remove.isPending ? "Deleting…" : "Delete"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
