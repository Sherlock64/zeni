import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRightIcon, ArrowRightIcon, LinkIcon, UnlinkIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { Page } from "@/components/page";
import { TransferSearch } from "@/components/transfer-search";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PopoverTooltipContent } from "@/components/popover-tooltip-content";
import { Tooltip, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { jobStatus, linkTransfer, listTransferLinks, startTransferScan, unlinkTransfer } from "@/lib/commands";
import { formatDate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { invalidate, JOB_STATUS_KEY, LEDGER_KEY } from "@/lib/query-keys";
import type { LinkStatus } from "@/types/bindings/LinkStatus";
import type { TransferLinkRow } from "@/types/bindings/TransferLinkRow";
import type { TransferActionsProps, TransferChange, TransferSideProps, TransferVerb } from "@/types/ui";

const LIST_KEY = [...LEDGER_KEY, "list_transfer_links"] as const;
const SCAN_KEY = ["start_transfer_scan"] as const;
const SCROLL_SIZE = 25;
const PAGE_SIZES = [25, 50, 100];
const POLL_MS = 500;
const TABS: { value: LinkStatus; label: string }[] = [
  { value: "suggested", label: "Suggested" },
  { value: "linked", label: "Linked" },
  { value: "unlinked", label: "Unlinked" },
  { value: "dismissed", label: "Dismissed" },
];

export function TransfersPage() {
  return (
    <Page title="Transfers" description="Money moved between your own accounts.">
      <TooltipProvider>
        <ScanGate />
      </TooltipProvider>
    </Page>
  );
}

function ScanGate() {
  const queryClient = useQueryClient();
  const scan = useQuery({
    queryKey: SCAN_KEY,
    queryFn: startTransferScan,
    gcTime: 0,
    refetchInterval: (query) => {
      if (query.state.data?.finished !== false) return false;
      const status = queryClient.getQueryData<Awaited<ReturnType<typeof jobStatus>>>(JOB_STATUS_KEY);
      const queued = status?.running?.kind === "transferScan" || status?.waiting === "transferScan";
      const failed = status?.last?.kind === "transferScan" && status.last.error;
      return queued || failed ? false : POLL_MS;
    },
  });
  const unfinished = scan.data?.finished === false;
  const job = useQuery({
    queryKey: JOB_STATUS_KEY,
    queryFn: jobStatus,
    refetchInterval: unfinished ? POLL_MS : false,
  });

  const running = job.data?.running?.kind === "transferScan" ? job.data.running : null;
  const waiting = job.data?.waiting === "transferScan";
  const failure = !running && !waiting && job.data?.last?.kind === "transferScan" ? job.data.last.error : null;
  const error = scan.error ?? (unfinished && failure ? { kind: "Invoke" as const, message: failure } : null);

  if (error) {
    return (
      <div className="flex flex-col items-start gap-3">
        <CommandErrorAlert title="Couldn't scan for transfers" error={error} />
        <Button
          variant="outline"
          aria-disabled={scan.isFetching}
          onClick={async () => {
            if (scan.isFetching) return;
            await scan.refetch();
            await invalidate(queryClient, "job");
          }}
        >
          Try again
        </Button>
      </div>
    );
  }
  if (!scan.data) return <Skeleton aria-hidden="true" className="h-40 w-full rounded-xl" />;
  if (unfinished) {
    const text = waiting ? "Waiting its turn" : running ? `Scanning ${running.done} of ${running.total}` : "Scanning…";
    return (
      <div className="flex max-w-md flex-col gap-2">
        <p role="status" className="text-sm">
          {text}
        </p>
        <Progress aria-label="Transfer scan" value={running?.total ? (running.done / running.total) * 100 : 0} />
      </div>
    );
  }
  return <TransferTabs />;
}

function TransferTabs() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<LinkStatus | "search">("suggested");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const list = useRef<HTMLDivElement>(null);

  const suggested = useInfiniteQuery({
    queryKey: [...LIST_KEY, "suggested"],
    queryFn: ({ pageParam }) => listTransferLinks({ status: "suggested", page: pageParam, pageSize: SCROLL_SIZE }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (pages.length * SCROLL_SIZE < last.total ? pages.length : undefined),
  });
  const table = useQuery({
    queryKey: [...LIST_KEY, tab, page, pageSize],
    queryFn: () => listTransferLinks({ status: tab as LinkStatus, page, pageSize }),
    enabled: tab !== "suggested" && tab !== "search",
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[2] === tab ? previous : undefined),
  });
  const change = useMutation({
    mutationFn: ({ verb, id }: TransferChange) =>
      (verb === "Link" ? linkTransfer : unlinkTransfer)({ id }),
    onSettled: () => invalidate(queryClient, "category"),
  });

  const acted = useRef<Element | null>(null);
  useEffect(() => {
    if (!acted.current || acted.current.isConnected) return;
    acted.current = null;
    if (document.activeElement === document.body) {
      list.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
    }
  });

  const counts = suggested.data?.pages[0].counts;
  const pageCount = Math.max(1, Math.ceil((table.data?.total ?? 0) / pageSize));
  if (table.data && !table.isPlaceholderData && page >= pageCount) setPage(pageCount - 1);

  const actions = (row: TransferLinkRow, verbs: TransferVerb[]) => (
    <TransferActions
      row={row}
      verbs={verbs}
      busy={change.isPending}
      onAction={(verb) => {
        if (change.isPending) return;
        acted.current = document.activeElement;
        change.mutate({ verb, id: row.id });
      }}
    />
  );

  const failed = (error: NonNullable<typeof suggested.error>, retry: () => void) => (
    <div className="flex flex-col items-start gap-3">
      <CommandErrorAlert title="Couldn't load transfers" error={error} />
      <Button variant="outline" onClick={retry}>
        Try again
      </Button>
    </div>
  );
  const loading = <Skeleton aria-hidden="true" className="h-64 w-full rounded-xl" />;
  const empty = (label: string) => (
    <Empty className="border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <ArrowLeftRightIcon aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>
          <h2>No {label.toLowerCase()} transfers</h2>
        </EmptyTitle>
      </EmptyHeader>
    </Empty>
  );

  function cards() {
    if (!suggested.data) return suggested.error ? failed(suggested.error, () => suggested.refetch()) : loading;
    const rows = suggested.data.pages.flatMap((p) => p.rows);
    if (rows.length === 0) return empty("Suggested");
    return (
      <div className="flex flex-col gap-3">
        <ul className="flex flex-col gap-3">
          {rows.map((row) => (
            <li key={row.id}>
              <Card size="sm">
                <CardContent className="flex items-center gap-4">
                  <Side side={row.from} />
                  <ArrowRightIcon aria-label="to" className="size-4 shrink-0 text-muted-foreground" />
                  <Side side={row.to} />
                  <p className="shrink-0 font-medium tabular-nums">{formatCents(row.amountCents)}</p>
                  {actions(row, ["Link", "Unlink"])}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
        {suggested.error
          ? failed(suggested.error, () => suggested.fetchNextPage())
          : suggested.hasNextPage && (
              <div
                ref={(node) => {
                  if (!node) return;
                  const observer = new IntersectionObserver((entries) => {
                    if (entries.some((entry) => entry.isIntersecting)) suggested.fetchNextPage({ cancelRefetch: false });
                  });
                  observer.observe(node);
                  return () => observer.disconnect();
                }}
              >
                <Skeleton aria-hidden="true" className="h-16 w-full rounded-xl" />
              </div>
            )}
      </div>
    );
  }

  function rowsTable(label: string) {
    if (table.error) return failed(table.error, () => table.refetch());
    if (!table.data) return loading;
    if (table.data.total === 0) return empty(label);
    const verbs: TransferVerb[] = tab === "linked" ? ["Unlink"] : tab === "unlinked" ? ["Link"] : [];
    return (
      <div className="flex flex-col gap-4">
        <div className="rounded-xl border" aria-busy={table.isFetching}>
          <Table aria-label={`${label} transfers`}>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">From</TableHead>
                <TableHead scope="col">To</TableHead>
                <TableHead scope="col" className="text-right">
                  Amount
                </TableHead>
                {verbs.length > 0 && (
                  <TableHead scope="col">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {table.data.rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="w-1/2 max-w-0">
                    <Side side={row.from} />
                  </TableCell>
                  <TableCell className="w-1/2 max-w-0">
                    <Side side={row.to} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatCents(row.amountCents)}</TableCell>
                  {verbs.length > 0 && <TableCell>{actions(row, verbs)}</TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <Select
            value={String(pageSize)}
            onValueChange={(value) => {
              setPageSize(Number(value));
              setPage(0);
            }}
          >
            <SelectTrigger size="sm" aria-label="Pairs per page">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAGE_SIZES.map((size) => (
                <SelectItem key={size} value={String(size)}>
                  {size}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-3">
            <Button variant="outline" size="sm" aria-disabled={page === 0} onClick={() => page > 0 && setPage(page - 1)}>
              Previous
            </Button>
            <p>
              Page {page + 1} of {pageCount}
            </p>
            <Button
              variant="outline"
              size="sm"
              aria-disabled={page >= pageCount - 1}
              onClick={() => page < pageCount - 1 && setPage(page + 1)}
            >
              Next
            </Button>
          </div>
        </nav>
      </div>
    );
  }

  return (
    <div ref={list} className="flex flex-col gap-4">
      {change.error && <CommandErrorAlert title="Couldn't change the transfer" error={change.error} onDismiss={change.reset} />}
      <Tabs
        value={tab}
        onValueChange={(value) => {
          setTab(value as LinkStatus | "search");
          setPage(0);
        }}
        className="gap-4"
      >
        <TabsList>
          {TABS.map(({ value, label }) => (
            <TabsTrigger key={value} value={value}>
              {label}
              {counts && <Badge variant="secondary">{counts[value]}</Badge>}
            </TabsTrigger>
          ))}
          <TabsTrigger value="search">Search</TabsTrigger>
        </TabsList>
        {TABS.map(({ value, label }) => (
          <TabsContent key={value} value={value}>
            {value === "suggested" ? cards() : rowsTable(label)}
          </TabsContent>
        ))}
        <TabsContent value="search">
          <TransferSearch />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Side({ side }: TransferSideProps) {
  return (
    <div className="min-w-0 flex-1">
      <p className="truncate font-medium" title={side.description}>
        {side.description}
      </p>
      <p className="break-words whitespace-normal text-muted-foreground">
        {side.accountName}, {formatDate(side.postedDate)}
      </p>
    </div>
  );
}

function TransferActions({ row, verbs, busy, onAction }: TransferActionsProps) {
  const pair = `${row.from.accountName} ${formatDate(row.from.postedDate)} to ${row.to.accountName} ${formatDate(row.to.postedDate)}`;
  return (
    <div className="flex shrink-0 justify-end gap-1">
      {verbs.map((verb) => (
        <Tooltip key={verb}>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              size="icon-sm"
              className={verb === "Link" ? "text-success hover:text-success" : "text-destructive hover:text-destructive"}
              aria-label={`${verb} ${pair}`}
              aria-disabled={busy}
              onClick={() => onAction(verb)}
            >
              {verb === "Link" ? <LinkIcon aria-hidden="true" /> : <UnlinkIcon aria-hidden="true" />}
            </Button>
          </TooltipTrigger>
          <PopoverTooltipContent>{`${verb} ${pair}`}</PopoverTooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}
