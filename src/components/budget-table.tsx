import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PencilIcon } from "lucide-react";
import { useId, useLayoutEffect, useRef } from "react";
import { AmountField, CellError } from "@/components/amount-field";
import { CategoryPill } from "@/components/category-pill";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { updateBill } from "@/lib/commands";
import { formatCents } from "@/lib/money";
import { BILL_CHANGE_KEY, invalidate } from "@/lib/query-keys";
import type { BillType } from "@/types/bindings/BillType";
import type { BillCellProps, BillChange, BillRowProps, BudgetTableProps, OwnerCellProps } from "@/types/ui";

export const billTypeLabels: Record<BillType, string> = { need: "Need", want: "Want" };

export const ownerChoices = (owners: string[], current: string) => (!current || owners.includes(current) ? owners : [...owners, current]);

function useBillChange(id: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: BILL_CHANGE_KEY,
    mutationFn: (change: BillChange) => updateBill({ id, ...change }),
    onSuccess: () => invalidate(queryClient, "budget"),
  });
}

function TypeCell({ bill }: BillCellProps) {
  const errorId = useId();
  const change = useBillChange(bill.id);
  const value = (change.isPending && change.variables.billType) || bill.billType;
  return (
    <div className="flex flex-col gap-1">
      <Select value={value} onValueChange={(billType) => !change.isPending && change.mutate({ billType: billType as BillType })}>
        <SelectTrigger className="w-full" aria-label={`Type of ${bill.name}`} aria-describedby={change.error ? errorId : undefined}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper">
          {Object.entries(billTypeLabels).map(([type, label]) => (
            <SelectItem key={type} value={type}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <CellError id={errorId} error={change.error} saved={change.isSuccess} />
    </div>
  );
}

function OwnerCell({ bill, owners }: OwnerCellProps) {
  const errorId = useId();
  const change = useBillChange(bill.id);
  const value = (change.isPending && change.variables.owner) || bill.owner;
  return (
    <div className="flex flex-col gap-1">
      <Select value={value} onValueChange={(owner) => !change.isPending && change.mutate({ owner })}>
        <SelectTrigger className="w-full *:data-[slot=select-value]:block *:data-[slot=select-value]:truncate" title={value} aria-label={`Owner of ${bill.name}`} aria-describedby={change.error ? errorId : undefined}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper">
          {ownerChoices(owners, bill.owner).map((owner) => (
            <SelectItem key={owner} value={owner}>
              {owner}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <CellError id={errorId} error={change.error} saved={change.isSuccess} />
    </div>
  );
}

function AmountCell({ bill }: BillCellProps) {
  return <AmountField label={`Amount for ${bill.name}`} cents={bill.amountCents} mutationKey={BILL_CHANGE_KEY} onSave={(amount) => updateBill({ id: bill.id, amount })} />;
}

function BillRow({ bill, owners, onEdit, onFocusLost }: BillRowProps) {
  const row = useRef<HTMLTableRowElement>(null);
  useLayoutEffect(() => {
    const element = row.current;
    return () => {
      if (element?.contains(document.activeElement)) onFocusLost();
    };
  }, []);
  return (
    <TableRow ref={row} role="row" className="hover:bg-muted/30 stacked:grid stacked:grid-cols-[7rem_1fr_9rem] stacked:py-1">
      <TableCell role="cell" className="py-2.5 pl-6 align-top leading-5 whitespace-normal wrap-anywhere stacked:col-span-full stacked:row-start-1 stacked:pr-14 stacked:pl-2">
        {bill.name}
      </TableCell>
      <TableCell role="cell" className="py-1 align-top">
        <TypeCell bill={bill} />
      </TableCell>
      <TableCell role="cell" className="min-w-0 py-1 align-top">
        <OwnerCell bill={bill} owners={owners} />
      </TableCell>
      <TableCell role="cell" className="py-1 align-top">
        <AmountCell bill={bill} />
      </TableCell>
      <TableCell role="cell" colSpan={2} className="stacked:hidden" />
      <TableCell role="cell" className="py-1 text-right align-top stacked:col-start-3 stacked:row-start-1">
        <Button variant="ghost" size="icon" aria-label={`Edit ${bill.name}`} onClick={(event) => onEdit(bill, event.currentTarget)}>
          <PencilIcon aria-hidden="true" />
        </Button>
      </TableCell>
    </TableRow>
  );
}

export function BudgetTable({ budget, onEdit, onFocusLost }: BudgetTableProps) {
  return (
    <div className="@container overflow-hidden rounded-xl border">
      <Table role="table" aria-label="Spending" className="table-fixed stacked:block">
        <TableHeader role="rowgroup" className="stacked:sr-only">
          <TableRow role="row">
            <TableHead role="columnheader" className="pl-6">Bill</TableHead>
            <TableHead role="columnheader" className="w-28">Type</TableHead>
            <TableHead role="columnheader" className="w-44 @min-[80rem]:w-72">Owner</TableHead>
            <TableHead role="columnheader" className="w-36 pr-5 text-right">Amount</TableHead>
            <TableHead role="columnheader" className="w-36 text-right">Total planned</TableHead>
            <TableHead role="columnheader" className="w-44 text-right">Real</TableHead>
            <TableHead role="columnheader" className="w-14">
              <span className="sr-only">Edit</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        {budget.categories.map(({ categoryId, name, plannedCents, realCents, bills }) => {
          const over = realCents !== null && realCents > plannedCents;
          return (
            <TableBody key={categoryId ?? "none"} role="rowgroup" className="border-b last:border-b-0 stacked:block">
              <TableRow role="row" className="bg-muted/40 hover:bg-muted/40 stacked:flex stacked:flex-wrap stacked:items-center stacked:gap-x-4">
                <TableHead role="rowheader" scope="rowgroup" colSpan={4} className="stacked:flex stacked:min-w-0 stacked:flex-1 stacked:items-center">
                  {name === null ? <span className="font-normal text-muted-foreground">Uncategorized</span> : <CategoryPill name={name} />}
                </TableHead>
                <TableCell role="cell" className="text-right font-medium tabular-nums stacked:before:mr-2 stacked:before:font-normal stacked:before:text-muted-foreground stacked:before:content-['Planned']">
                  {formatCents(plannedCents)}
                </TableCell>
                <TableCell role="cell" className={`text-right font-medium whitespace-normal tabular-nums stacked:before:mr-2 stacked:before:font-normal stacked:before:text-muted-foreground stacked:before:content-['Real'] ${over ? "text-destructive" : ""}`}>
                  {realCents === null ? (
                    <>
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">No real amount</span>
                    </>
                  ) : (
                    formatCents(realCents)
                  )}
                  {over && <span className="ml-2">Over</span>}
                </TableCell>
                <TableCell role="cell" className="stacked:hidden" />
              </TableRow>
              {bills.map((bill) => (
                <BillRow key={bill.id} bill={bill} owners={budget.owners} onEdit={onEdit} onFocusLost={onFocusLost} />
              ))}
            </TableBody>
          );
        })}
      </Table>
    </div>
  );
}
