import { Link } from "@tanstack/react-router";
import { CategoryPill } from "@/components/category-pill";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatMonth, monthRange } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import type { NeedsBudgetDialogProps, NeedsBudgetRowProps } from "@/types/ui";

function NeedsBudgetRow({ label, cents, children }: NeedsBudgetRowProps) {
  return (
    <li className="col-span-full grid grid-cols-subgrid items-center py-2">
      <div className="min-w-0">{label}</div>
      <span className="text-right tabular-nums">{formatCents(cents)}</span>
      {children}
    </li>
  );
}

export function NeedsBudgetDialog({ month, needsBudget, titleRef, open, onOpenChange, onAddBill, onCloseAutoFocus }: NeedsBudgetDialogProps) {
  const { totalCents, categories, uncategorized } = needsBudget;
  const empty = categories.length === 0 && !uncategorized;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-lg" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle ref={titleRef} tabIndex={-1}>
            Spending with no bill
          </DialogTitle>
          <DialogDescription className="tabular-nums">
            {formatMonth(month)}
            {!empty && `, ${formatCents(totalCents)} in total`}
          </DialogDescription>
        </DialogHeader>
        <p role="status" className="empty:hidden">
          {empty && "All spending this month has a bill."}
        </p>
        {!empty && (
          <ul className="-mx-4 -mb-4 grid min-h-0 grid-cols-[minmax(0,1fr)_auto_auto] gap-x-4 divide-y overflow-y-auto border-t px-4">
            {categories.map(({ categoryId, name, spentCents }) => (
              <NeedsBudgetRow key={categoryId} label={<CategoryPill name={name} />} cents={spentCents}>
                <Button variant="outline" size="sm" aria-label={`Add bill for ${name}`} onClick={(event) => onAddBill(categoryId, event.currentTarget)}>
                  Add bill
                </Button>
              </NeedsBudgetRow>
            ))}
            {uncategorized && (
              <NeedsBudgetRow
                label={
                  <>
                    <p>Uncategorized</p>
                    <p className="text-muted-foreground">
                      {uncategorized.count} {uncategorized.count === 1 ? "transaction" : "transactions"}
                    </p>
                  </>
                }
                cents={uncategorized.spentCents}
              >
                <Button variant="outline" size="sm" asChild>
                  <Link to="/transactions" search={{ ...monthRange(month), uncategorized: true }}>
                    Categorize
                  </Link>
                </Button>
              </NeedsBudgetRow>
            )}
          </ul>
        )}
        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  );
}
