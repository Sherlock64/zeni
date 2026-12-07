import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { SearchXIcon } from "lucide-react";
import { useRef, useState } from "react";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { rowLabel } from "@/components/review-row";
import { TextField } from "@/components/text-field";
import { FilterSelect } from "@/components/transaction-filters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { linkTransferRows, listTransactions } from "@/lib/commands";
import { formatDate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { accountsQuery } from "@/lib/queries";
import { invalidate, TRANSACTIONS_KEY } from "@/lib/query-keys";
import type { Transaction } from "@/types/bindings/Transaction";
import type { TransferFlow, TransferPicks, TransferSearchFilters } from "@/types/ui";

const ALL = "all";
const SIZE = 25;
const DAY_MS = 86_400_000;
const SIDES: { flow: TransferFlow; label: string; table: string }[] = [
  { flow: "out", label: "Sent", table: "Search sent" },
  { flow: "in", label: "Received", table: "Search received" },
];
const NO_FILTERS: TransferSearchFilters = { description: "", amount: "", from: "", to: "" };

function apart(sent: Transaction, received: Transaction) {
  const days = Math.abs(Date.parse(received.postedDate) - Date.parse(sent.postedDate)) / DAY_MS;
  const difference = Math.abs(sent.amountCents + received.amountCents);
  const amounts = difference === 0 ? "same amount" : `amounts differ by ${formatCents(difference)}`;
  return `${days} ${days === 1 ? "day" : "days"} apart · ${amounts}`;
}

export function TransferSearch() {
  const queryClient = useQueryClient();
  const accounts = useQuery(accountsQuery);
  const [side, setSide] = useState<TransferFlow>("out");
  const [picks, setPicks] = useState<TransferPicks>({});
  const [filters, setFilters] = useState(NO_FILTERS);
  const halves = useRef<Partial<Record<TransferFlow, HTMLButtonElement | null>>>({});

  const { accountId, description, amount, from, to } = filters;
  const backwards = from !== "" && to !== "" && to < from;
  const request = {
    flow: side,
    accountId,
    description: description || undefined,
    amount: amount || undefined,
    from: from || null,
    to: backwards ? null : to || null,
    search: null,
    sort: "date",
    direction: "desc",
    pageSize: SIZE,
  } as const;
  const list = useInfiniteQuery({
    queryKey: [...TRANSACTIONS_KEY, "transfer_search", request],
    queryFn: ({ pageParam }) => listTransactions({ ...request, page: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (pages.length * SIZE < last.total ? pages.length : undefined),
    placeholderData: (previous, previousQuery) =>
      (previousQuery?.queryKey[3] as typeof request | undefined)?.flow === side ? previous : undefined,
  });
  const link = useMutation({
    mutationFn: linkTransferRows,
    onSuccess: () => setPicks({}),
    onSettled: () => invalidate(queryClient, "category"),
  });

  const change = (next: Partial<TransferSearchFilters>) => setFilters({ ...filters, ...next });
  const ready = picks.out && picks.in;

  function pick(row: Transaction) {
    if (row.linkedAccount !== null) return;
    if (picks[side]?.id === row.id) return setPicks({ ...picks, [side]: undefined });
    setPicks({ ...picks, [side]: row });
    const other = side === "out" ? "in" : "out";
    if (picks[other]) return;
    setSide(other);
    halves.current[other]?.focus();
  }

  function results(label: string) {
    const retry = (next: () => void) => (
      <div className="flex flex-col items-start gap-3">
        <CommandErrorAlert title="Couldn't load transactions" error={list.error!} />
        <Button variant="outline" onClick={next}>
          Try again
        </Button>
      </div>
    );
    if (!list.data) return list.error ? retry(() => list.refetch()) : <Skeleton aria-hidden="true" className="h-64 w-full rounded-xl" />;
    const rows = list.data.pages.flatMap((page) => page.rows);
    if (rows.length === 0) {
      return (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SearchXIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>
              <h2>No transactions match</h2>
            </EmptyTitle>
          </EmptyHeader>
        </Empty>
      );
    }
    return (
      <div className="flex flex-col gap-3">
        <div className="rounded-xl border" aria-busy={list.isFetching}>
          <Table aria-label={label}>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Date</TableHead>
                <TableHead scope="col">Description</TableHead>
                <TableHead scope="col">Account</TableHead>
                <TableHead scope="col" className="text-right">
                  Amount
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const linked = row.linkedAccount !== null;
                const picked = picks[side]?.id === row.id;
                return (
                  <TableRow
                    key={row.id}
                    data-state={picked ? "selected" : undefined}
                    className={linked ? "text-muted-foreground" : "cursor-pointer"}
                    onClick={() => pick(row)}
                  >
                    <TableCell className="tabular-nums">{formatDate(row.postedDate)}</TableCell>
                    <TableCell className="w-full max-w-0">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className="min-w-0 truncate rounded-sm text-left font-medium focus-visible:outline-2 focus-visible:outline-ring"
                          title={rowLabel(row)}
                          aria-label={`${rowLabel(row)}, ${formatCents(row.amountCents)}, ${row.accountName}, ${formatDate(row.postedDate)}${linked ? ", Linked" : ""}`}
                          aria-pressed={picked}
                          aria-disabled={linked}
                        >
                          {rowLabel(row)}
                        </button>
                        {linked && <Badge variant="outline">Linked</Badge>}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-32 truncate" title={row.accountName}>
                      {row.accountName}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatCents(row.amountCents)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
        {list.error
          ? retry(() => list.fetchNextPage())
          : list.hasNextPage && (
              <div
                ref={(node) => {
                  if (!node) return;
                  const observer = new IntersectionObserver((entries) => {
                    if (entries.some((entry) => entry.isIntersecting)) list.fetchNextPage({ cancelRefetch: false });
                  });
                  observer.observe(node);
                  return () => observer.disconnect();
                }}
              >
                <Skeleton aria-hidden="true" className="h-10 w-full rounded-xl" />
              </div>
            )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {link.error && <CommandErrorAlert title="Couldn't link the transfer" error={link.error} onDismiss={link.reset} />}
      <Card className="gap-0 py-0">
        <div className="grid grid-cols-2 divide-x border-b">
          {SIDES.map(({ flow, label }) => {
            const row = picks[flow];
            return (
              <button
                key={flow}
                type="button"
                ref={(node) => {
                  halves.current[flow] = node;
                }}
                className={cn(
                  "flex min-w-0 flex-col items-start border-b-2 border-b-transparent p-3 text-left text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                  side === flow && "border-b-success bg-muted",
                )}
                aria-pressed={side === flow}
                onClick={() => setSide(flow)}
              >
                <span className="text-muted-foreground">{label}</span>
                {row ? (
                  <>
                    <span className="w-full truncate font-medium" title={rowLabel(row)}>
                      {rowLabel(row)}
                    </span>
                    <span className="font-medium tabular-nums">{formatCents(row.amountCents)}</span>
                    <span className="w-full break-words text-muted-foreground">
                      {row.accountName}, {formatDate(row.postedDate)}
                    </span>
                  </>
                ) : (
                  <span className="text-muted-foreground">Nothing picked</span>
                )}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-3 p-3 text-sm">
          <Button
            size="sm"
            aria-disabled={!ready || link.isPending}
            className="aria-disabled:opacity-50"
            onClick={() => {
              if (!picks.out || !picks.in || link.isPending) return;
              link.mutate({ outflowId: picks.out.id, inflowId: picks.in.id });
            }}
          >
            Link as transfer
          </Button>
          <Button variant="outline" size="sm" onClick={() => setPicks({})}>
            Clear
          </Button>
          {picks.out && picks.in && <p className="text-muted-foreground">{apart(picks.out, picks.in)}</p>}
        </div>
      </Card>
      {accounts.error && <CommandErrorAlert title="Couldn't load accounts" error={accounts.error} />}
      <div className="grid grid-cols-2 items-start gap-3 lg:grid-cols-5">
        <div className="col-span-2 lg:col-span-1">
          <FilterSelect
            label="Account"
            value={accountId === undefined ? ALL : String(accountId)}
            options={[[ALL, "All accounts"], ...(accounts.data ?? []).map((account): [string, string] => [String(account.id), account.name])]}
            onChange={(value) => change({ accountId: value === ALL ? undefined : Number(value) })}
          />
        </div>
        <TextField
          label="Name"
          type="search"
          name="description"
          maxLength={200}
          value={description}
          onChange={(event) => change({ description: event.target.value })}
        />
        <TextField
          label="Amount"
          name="amount"
          inputMode="decimal"
          maxLength={20}
          value={amount}
          onChange={(event) => change({ amount: event.target.value.replace(/[^\d.$,\- ]/g, "") })}
        />
        <TextField label="From" name="from" type="date" value={from} max={to || undefined} onChange={(event) => change({ from: event.target.value })} />
        <TextField
          label="To"
          name="to"
          type="date"
          value={to}
          min={from || undefined}
          error={backwards ? "To date must be on or after the From date" : undefined}
          announce
          onChange={(event) => change({ to: event.target.value })}
        />
      </div>
      {results(SIDES.find((entry) => entry.flow === side)!.table)}
    </div>
  );
}
