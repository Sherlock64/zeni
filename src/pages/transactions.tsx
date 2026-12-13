import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon, LinkIcon, NotebookPenIcon, ReceiptTextIcon, SearchXIcon, SlidersHorizontalIcon, TagIcon } from "lucide-react";
import { cn } from "cn";
import { useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { CategorizeActions } from "@/components/categorize-actions";
import { CategorizeDialog } from "@/components/categorize-dialog";
import { ImportControls } from "@/components/import-controls";
import { Page } from "@/components/page";
import { RenameDialog } from "@/components/rename-dialog";
import { TransactionFilters } from "@/components/transaction-filters";
import { TransactionLines } from "@/components/transaction-lines";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PopoverTooltipContent } from "@/components/popover-tooltip-content";
import { Tooltip, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useTransactions } from "@/hooks/use-transactions";
import { formatDate } from "@/lib/dates";
import { LEDGER_KEY } from "@/lib/query-keys";
import { formatCents } from "@/lib/money";
import type { SetBy } from "@/types/bindings/SetBy";
import type { Transaction } from "@/types/bindings/Transaction";
import type { SortHeaderProps } from "@/types/ui";

const setByLabels: Record<SetBy, string> = { model: "Model", nickname: "Nickname", user: "You", transfer: "Transfer" };
const categoryLabel = (row: Transaction) =>
  [
    row.category ?? "Uncategorized",
    row.linkedAccount ? `Linked to ${row.linkedAccount}` : row.setBy && `set by ${setByLabels[row.setBy]}`,
    row.setBy === "model" && !row.reviewed && "Not reviewed",
  ]
    .filter(Boolean)
    .join(", ");

export function TransactionsPage() {
  const {
    transactions, data, query, searchText, setSearchText, range, backwards, noData, pageCount, status,
    filter, changeRange, sortBy, clearFilters, goTo, retry,
  } = useTransactions();
  const [renaming, setRenaming] = useState<Transaction | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [categorizing, setCategorizing] = useState<Transaction | null>(null);
  const [categorizeOpen, setCategorizeOpen] = useState(false);
  const [opens, setOpens] = useState(0);
  const opener = useRef<HTMLElement | null>(null);
  const [sidebar, setSidebar] = useState(true);
  const filterProps = { query, range, backwards, searchText, setSearchText, changeRange, filter, sortBy, clearFilters };
  const [tooltipRow, setTooltipRow] = useState<number | null>(null);
  const rowHintId = useId();
  const [open, setOpen] = useState<{ id: number; split: boolean } | null>(null);

  useEffect(() => setOpen(null), [query]);

  const queryClient = useQueryClient();

  function toggle(row: Transaction, split = false) {
    if (row.lineCount === 0) queryClient.setQueryData([...LEDGER_KEY, "list_transaction_lines", row.id], (old: unknown) => old ?? []);
    setOpen((current) => (current?.id === row.id && !split ? null : { id: row.id, split }));
  }

  function startRename(row: Transaction) {
    setRenaming(row);
    setOpens((count) => count + 1);
    setRenameOpen(true);
  }

  function startCategorize(row: Transaction) {
    setCategorizing(row);
    setOpens((count) => count + 1);
    setCategorizeOpen(true);
  }

  const returnFocus = (event: Event) => {
    event.preventDefault();
    opener.current?.focus();
  };

  function content() {
    if (transactions.error) {
      return (
        <div className="flex flex-col items-start gap-3">
          <CommandErrorAlert
            key={transactions.errorUpdatedAt}
            title="Couldn't load transactions"
            error={transactions.error}
          />
          <Button variant="outline" onClick={retry} aria-disabled={transactions.isFetching}>
            Try again
          </Button>
        </div>
      );
    }
    if (!data) return <Skeleton aria-hidden="true" className="h-96 w-full rounded-xl" />;
    if (noData) {
      return (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ReceiptTextIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>
              <h2>No transactions yet</h2>
            </EmptyTitle>
            <EmptyDescription>Import an OFX, QFX or CSV file to get started.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      );
    }
    if (data.rows.length === 0) {
      return (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SearchXIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>
              <h2>No transactions match</h2>
            </EmptyTitle>
            <EmptyDescription>Try different filters.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={clearFilters}>
              Clear filters
            </Button>
          </EmptyContent>
        </Empty>
      );
    }

    const showType = data.rows.some((row) => row.transactionType);
    const showBalance = data.rows.some((row) => row.runningBalanceCents !== null);
    return (
      <div className="flex flex-col gap-4">
        <div className="rounded-xl border" aria-busy={transactions.isFetching}>
          <TooltipProvider>
            <Table aria-label="Transactions">
              <TableHeader>
                <TableRow>
                  <SortHeader column="date" label="Date" query={query} onSort={sortBy} />
                  <SortHeader column="description" label="Description" query={query} onSort={sortBy} />
                  <TableHead scope="col" className="hidden lg:table-cell">
                    Account
                  </TableHead>
                  {showType && (
                    <TableHead scope="col" className="hidden 2xl:table-cell">
                      Type
                    </TableHead>
                  )}
                  <TableHead scope="col">Category</TableHead>
                  <SortHeader column="amount" label="Amount" query={query} onSort={sortBy} className="text-right" />
                  {showBalance && (
                    <TableHead scope="col" className="hidden text-right lg:table-cell">
                      Balance
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.map((row) => (
                  <Fragment key={row.id}>
                  <ContextMenu>
                    <ContextMenuTrigger asChild>
                      <TableRow
                        tabIndex={0}
                        aria-describedby={rowHintId}
                        aria-expanded={open?.id === row.id}
                        onClick={(event) => !(event.target as HTMLElement).closest("button, [data-note]") && toggle(row)}
                        onKeyDown={(event) => event.key === "Enter" && event.target === event.currentTarget && toggle(row)}
                        className="select-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                        onContextMenu={(event) => (opener.current = event.currentTarget)}
                        onFocus={(event) => event.target === event.currentTarget && setTooltipRow(row.id)}
                        onBlur={() => setTooltipRow(null)}
                      >
                        <TableCell className="tabular-nums">{formatDate(row.postedDate)}</TableCell>
                        <TableCell className="w-full max-w-0">
                          <div className="flex items-center gap-2">
                          <Tooltip open={tooltipRow === row.id} onOpenChange={(open) => setTooltipRow(open ? row.id : null)}>
                            <TooltipTrigger asChild>
                              <div className="w-fit max-w-full min-w-0 shrink">
                                {row.nickname ? (
                                  <p className="flex items-center gap-1.5 font-medium">
                                    <TagIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                                    <span className="truncate">{row.nickname}</span>
                                    <span className="sr-only">
                                      , description {row.description}
                                      {row.memo && `, memo ${row.memo}`}
                                    </span>
                                  </p>
                                ) : (
                                  <>
                                    <p className="truncate font-medium">{row.description}</p>
                                    {row.memo && <p className="sr-only truncate text-muted-foreground lg:not-sr-only lg:wrap-anywhere">{row.memo}</p>}
                                  </>
                                )}
                                <span className="sr-only lg:hidden">
                                  , account {row.accountName}
                                  {row.runningBalanceCents !== null && `, balance ${formatCents(row.runningBalanceCents)}`}
                                  {row.transactionType && `, type ${row.transactionType}`}
                                </span>
                                {row.transactionType && (
                                  <span className="sr-only max-lg:hidden 2xl:hidden">, type {row.transactionType}</span>
                                )}
                              </div>
                            </TooltipTrigger>
                            <PopoverTooltipContent side="bottom" align="start" className="max-w-sm flex-col items-start wrap-anywhere">
                              <p>Description: {row.description}</p>
                              {row.memo && <p>Memo: {row.memo}</p>}
                              <p className="lg:hidden">Account: {row.accountName}</p>
                              {row.category && <p className="lg:hidden">Category: {row.category}</p>}
                              {row.runningBalanceCents !== null && (
                                <p className="lg:hidden">Balance: {formatCents(row.runningBalanceCents)}</p>
                              )}
                              {row.transactionType && <p className="2xl:hidden">Type: {row.transactionType}</p>}
                            </PopoverTooltipContent>
                          </Tooltip>
                          {row.lineCount > 0 && (
                            <Badge variant="outline" className="shrink-0 text-muted-foreground">
                              {row.lineCount} {row.lineCount === 1 ? "item" : "items"}
                            </Badge>
                          )}
                          {row.discrepancyCents !== 0 && (
                            <span className="shrink-0 text-sm text-warning tabular-nums">{`⚠ ${formatCents(row.discrepancyCents)}`}</span>
                          )}
                          </div>
                        </TableCell>
                        <TableCell className="hidden max-w-24 truncate lg:table-cell 2xl:max-w-32" title={row.accountName}>
                          {row.accountName}
                        </TableCell>
                        {showType && (
                          <TableCell className="hidden text-muted-foreground 2xl:table-cell">{row.transactionType}</TableCell>
                        )}
                        <TableCell className="max-w-64">
                          <div className="flex min-w-0 max-w-64 items-center gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="-mx-2.5 h-auto min-h-7 min-w-0 shrink justify-start py-1 text-left text-sm font-normal"
                              aria-haspopup="dialog"
                              aria-label={categoryLabel(row)}
                              onClick={(event) => {
                                opener.current = event.currentTarget;
                                startCategorize(row);
                              }}
                            >
                              <span
                                className={cn("max-w-16 min-w-0 truncate lg:max-w-20 2xl:max-w-32", !row.category && "text-muted-foreground")}
                                title={row.category ?? "Uncategorized"}
                              >
                                {row.category ?? "Uncategorized"}
                              </span>
                              {row.linkedAccount ? (
                                <Badge variant="outline" className="min-w-0 text-muted-foreground">
                                  <LinkIcon aria-hidden="true" />
                                  <span className="truncate">Linked to {row.linkedAccount}</span>
                                </Badge>
                              ) : row.setBy && (
                                <Badge variant="outline" className="shrink-0 text-muted-foreground">
                                  {setByLabels[row.setBy]}
                                </Badge>
                              )}
                              {row.setBy === "model" && !row.reviewed && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-primary" />
                                  </TooltipTrigger>
                                  <PopoverTooltipContent aria-hidden="true">Not reviewed</PopoverTooltipContent>
                                </Tooltip>
                              )}
                            </Button>
                            {row.note && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span data-note className="shrink-0 text-muted-foreground">
                                    <NotebookPenIcon aria-hidden="true" className="size-4" />
                                    <span className="sr-only">Note: {row.note}</span>
                                  </span>
                                </TooltipTrigger>
                                <PopoverTooltipContent aria-hidden="true" className="max-w-xs wrap-anywhere">
                                  {row.note}
                                </PopoverTooltipContent>
                              </Tooltip>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className={cn("text-right tabular-nums", row.amountCents < 0 && "text-destructive")}>
                          {formatCents(row.amountCents)}
                        </TableCell>
                        {showBalance && (
                          <TableCell className="hidden text-right tabular-nums lg:table-cell">
                            {row.runningBalanceCents !== null && formatCents(row.runningBalanceCents)}
                          </TableCell>
                        )}
                      </TableRow>
                    </ContextMenuTrigger>
                    <ContextMenuContent>
                      <ContextMenuItem onSelect={() => startRename(row)}>Rename it</ContextMenuItem>
                      <ContextMenuItem onSelect={() => startCategorize(row)}>Categorize…</ContextMenuItem>
                      {row.lineCount === 0 ? (
                        <ContextMenuItem onSelect={() => toggle(row, true)}>Split…</ContextMenuItem>
                      ) : open?.id === row.id ? (
                        <ContextMenuItem onSelect={() => setOpen(null)}>Hide lines</ContextMenuItem>
                      ) : (
                        <ContextMenuItem onSelect={() => toggle(row)}>Show lines</ContextMenuItem>
                      )}
                    </ContextMenuContent>
                  </ContextMenu>
                  {open?.id === row.id && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={7} className="whitespace-normal">
                        <TransactionLines key={String(open.split)} row={row} startSplit={open.split} />
                      </TableCell>
                    </TableRow>
                  )}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </TooltipProvider>
        </div>
        <p id={rowHintId} className="sr-only">
          Press Shift+F10 or the menu key for actions.
        </p>
        <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="text-muted-foreground">
            {data.total} {data.total === 1 ? "transaction" : "transactions"}
          </p>
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => goTo(query.page - 1)}
              aria-disabled={query.page === 0 || transactions.isFetching}
            >
              Previous
            </Button>
            <p>
              Page {query.page + 1} of {pageCount}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => goTo(query.page + 1)}
              aria-disabled={query.page >= pageCount - 1 || transactions.isFetching}
            >
              Next
            </Button>
          </div>
        </nav>
      </div>
    );
  }

  return (
    <Page title="Transactions" description="Every payment in and out of your accounts.">
      <div className="flex flex-wrap items-center gap-2">
        {!noData && (
          <>
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm" className="xl:hidden">
                  <SlidersHorizontalIcon aria-hidden="true" />
                  Filters
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto" aria-describedby={undefined}>
                <DialogHeader>
                  <DialogTitle>Filters</DialogTitle>
                </DialogHeader>
                <TransactionFilters {...filterProps} />
              </DialogContent>
            </Dialog>
            <Button variant="outline" size="sm" className="hidden xl:inline-flex" onClick={() => setSidebar(!sidebar)}>
              <SlidersHorizontalIcon aria-hidden="true" />
              {sidebar ? "Hide filters" : "Show filters"}
            </Button>
          </>
        )}
        <ImportControls />
        {!noData && <CategorizeActions />}
      </div>
      <p role="status" className="sr-only">
        {status}
      </p>
      {noData ? (
        content()
      ) : (
        <div className="flex items-start gap-6">
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            {content()}
          </div>
          {sidebar && (
            <aside aria-label="Filters" className="hidden w-56 shrink-0 xl:block">
              <TransactionFilters {...filterProps} />
            </aside>
          )}
        </div>
      )}
      {renaming && (
        <RenameDialog
          key={opens}
          transaction={renaming}
          open={renameOpen}
          onOpenChange={setRenameOpen}
          onCloseAutoFocus={returnFocus}
        />
      )}
      {categorizing && (
        <CategorizeDialog
          key={opens}
          transaction={categorizing}
          open={categorizeOpen}
          onOpenChange={setCategorizeOpen}
          onCloseAutoFocus={returnFocus}
        />
      )}
    </Page>
  );
}

function SortHeader({ column, label, query, onSort, className }: SortHeaderProps) {
  const active = query.sort === column;
  const Icon = !active ? ArrowUpDownIcon : query.direction === "asc" ? ArrowUpIcon : ArrowDownIcon;
  return (
    <TableHead
      scope="col"
      aria-sort={active ? (query.direction === "asc" ? "ascending" : "descending") : undefined}
      className={className}
    >
      <Button variant="ghost" size="sm" className="-mx-2 text-sm" onClick={() => onSort(column)}>
        {label}
        <Icon aria-hidden="true" className={active ? "" : "text-muted-foreground"} />
      </Button>
    </TableHead>
  );
}
