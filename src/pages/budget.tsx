import { keepPreviousData, useIsMutating, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon, UserRoundPenIcon, WalletIcon } from "lucide-react";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { BillDialog } from "@/components/bill-dialog";
import { BudgetSummary } from "@/components/budget-summary";
import { BudgetTable } from "@/components/budget-table";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { NeedsBudgetDialog } from "@/components/needs-budget-dialog";
import { OwnersMenu } from "@/components/owners-menu";
import { Page } from "@/components/page";
import { PlanCard } from "@/components/plan-card";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { budgetMonth } from "@/lib/commands";
import { formatMonth, shiftMonth } from "@/lib/dates";
import { BILL_CHANGE_KEY, BUDGET_KEY } from "@/lib/query-keys";
import { sameText } from "@/lib/validation";
import type { Bill } from "@/types/bindings/Bill";
import type { CommandError } from "@/types/command";
import type { BillDialogTarget } from "@/types/ui";

export function BudgetPage() {
  const [picked, setPicked] = useState<string | undefined>();
  const [ticked, setTicked] = useState<string[]>([]);
  const query = useQuery({
    queryKey: [...BUDGET_KEY, picked ?? null, ticked],
    queryFn: () => budgetMonth({ month: picked, owners: ticked }),
    placeholderData: keepPreviousData,
  });
  const budget = query.isPlaceholderData && query.data?.month !== picked ? undefined : query.data;
  const month = picked ?? budget?.month;
  const offered = query.data?.offeredOwners ?? [];
  const unticked = offered.filter((owner) => !ticked.some((name) => sameText(name, owner)));
  const owners = [...ticked, ...unticked].sort((a, b) => a.localeCompare(b));
  const atLastMonth = !month || !query.data || month >= query.data.lastMonth;
  const [dialog, setDialog] = useState<{ open: boolean; target: BillDialogTarget | null }>({ open: false, target: null });
  const [editing, setEditing] = useState<number | null>(null);
  const savingRow = useIsMutating({ mutationKey: BILL_CHANGE_KEY }) > 0;
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const listTitle = useRef<HTMLHeadingElement>(null);
  const listOpener = useRef<HTMLElement | null>(null);
  const [retriedError, setRetriedError] = useState<CommandError | null>(null);
  const error = query.error ?? retriedError;

  if (editing !== null && budget && !savingRow) {
    setEditing(null);
    const bill = budget.categories.flatMap((category) => category.bills).find(({ id }) => id === editing);
    if (bill && !error) openForm(bill);
  }

  if (listOpen && error) setListOpen(false);

  function pickOwners(names: string[]) {
    setPicked(month);
    setTicked(names);
  }

  function openForm(bill: Bill | null, categoryId?: number) {
    if (budget) setDialog({ open: true, target: { month: budget.month, owners: budget.owners, bill, categoryId } });
  }

  function openDialog(bill: Bill | null, from: HTMLElement, categoryId?: number) {
    opener.current = from;
    setEditing(bill?.id ?? null);
    if (!bill) openForm(null, categoryId);
  }

  function openList(from: HTMLElement) {
    listOpener.current = from;
    setListOpen(true);
  }

  function focusAfterClose(event: Event, from: HTMLElement | null, fallback: HTMLElement | null) {
    event.preventDefault();
    (from?.isConnected ? from : fallback)?.focus();
  }

  async function retry() {
    if (query.isFetching || !query.error) return;
    setRetriedError(query.error);
    const result = await query.refetch();
    flushSync(() => setRetriedError(null));
    if (result.isSuccess) heading.current?.focus();
  }

  function status() {
    if (error) return query.isFetching ? "Retrying…" : "";
    if (!budget || query.isPlaceholderData) return "Loading the budget…";
    return `Showing ${formatMonth(budget.month)}${ticked.length > 0 ? ` for ${ticked.join(", ")}` : ""}.`;
  }

  const addBill = (
    <Button onClick={(event) => openDialog(null, event.currentTarget)}>
      <PlusIcon aria-hidden="true" />
      Add bill
    </Button>
  );

  const needsBudget = budget?.needsBudget;
  const listButton = (label: string) =>
    needsBudget &&
    (needsBudget.categories.length > 0 || needsBudget.uncategorized) && (
      <Button variant="outline" onClick={(event) => openList(event.currentTarget)}>
        {label}
      </Button>
    );

  function content() {
    if (error) {
      return (
        <div className="flex flex-col items-start gap-3">
          <CommandErrorAlert key={query.errorUpdatedAt} title="Couldn't load the budget" error={error} />
          <Button variant="outline" onClick={retry} aria-disabled={query.isFetching}>
            Try again
          </Button>
        </div>
      );
    }
    if (!budget) return <Skeleton aria-hidden="true" className="h-80 w-full rounded-xl" />;
    return (
      <>
        <BudgetSummary budget={budget} />
        <div className="@container">
          <div className="grid gap-4 @min-[60rem]:grid-cols-2">
            <PlanCard key={`savings ${budget.month}`} month={budget.month} kind="savings" plan={budget.savings} />
            <PlanCard key={`income ${budget.month}`} month={budget.month} kind="income" plan={budget.income} />
          </div>
        </div>
        {budget.categories.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <WalletIcon aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>
                <h3>No bills planned yet</h3>
              </EmptyTitle>
              <EmptyDescription>Add what you expect to pay in {formatMonth(budget.month)}. The next month starts as a copy.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent className="flex-row flex-wrap justify-center">
              {addBill}
              {listButton("See what you spent")}
            </EmptyContent>
          </Empty>
        ) : (
          <BudgetTable key={budget.month} budget={budget} onEdit={openDialog} onFocusLost={() => heading.current?.focus()} />
        )}
      </>
    );
  }

  const closed = !error && budget && budget.accountsWithoutOwner.length > 0;
  return (
    <Page title="Budget" description="What you plan to pay, save and earn each month, next to what really happened.">
      <p role="status" className="sr-only">
        {closed ? "" : status()}
      </p>
      {closed ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <UserRoundPenIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>
              <h2>Every account needs an owner</h2>
            </EmptyTitle>
            <EmptyDescription>A budget is planned per owner. Add an owner to these accounts first:</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <ul className="flex max-w-full flex-col gap-1 font-medium wrap-anywhere">
              {budget.accountsWithoutOwner.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
            <Button asChild>
              <Link to="/accounts">Go to Accounts</Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          {month && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => setPicked(shiftMonth(month, -1))}>
                <ChevronLeftIcon aria-hidden="true" />
              </Button>
              <h2 ref={heading} tabIndex={-1} className="min-w-44 text-center text-lg font-semibold">
                {formatMonth(month)}
              </h2>
              <Button
                variant="outline"
                size="icon"
                aria-label="Next month"
                aria-disabled={atLastMonth}
                title={budget && atLastMonth ? "You can plan up to one month ahead." : undefined}
                onClick={() => !atLastMonth && setPicked(shiftMonth(month, 1))}
              >
                <ChevronRightIcon aria-hidden="true" />
              </Button>
              <div className="ml-auto flex flex-wrap gap-2">
                {owners.length > 0 && <OwnersMenu owners={owners} ticked={ticked} onChange={pickOwners} />}
                {!error && budget && budget.categories.length > 0 && (
                  <>
                    {listButton("Needs budget")}
                    {addBill}
                  </>
                )}
              </div>
            </div>
          )}
          {content()}
        </>
      )}
      {budget && (
        <NeedsBudgetDialog
          month={budget.month}
          needsBudget={budget.needsBudget}
          titleRef={listTitle}
          open={listOpen}
          onOpenChange={setListOpen}
          onAddBill={(categoryId, from) => openDialog(null, from, categoryId)}
          onCloseAutoFocus={(event) => focusAfterClose(event, listOpener.current, heading.current)}
        />
      )}
      {dialog.target && (
        <BillDialog
          target={dialog.target}
          open={dialog.open}
          onOpenChange={(open) => setDialog({ ...dialog, open })}
          onCloseAutoFocus={(event) => focusAfterClose(event, opener.current, listTitle.current ?? heading.current)}
        />
      )}
    </Page>
  );
}
