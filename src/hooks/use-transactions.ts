import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { listTransactions } from "@/lib/commands";
import { TRANSACTIONS_KEY } from "@/lib/query-keys";
import type { TransactionQuery } from "@/types/bindings/TransactionQuery";
import type { TransactionSort } from "@/types/bindings/TransactionSort";
import type { TransactionsSearch } from "@/types/ui";

const PAGE_SIZE = 50;
const initialQuery: TransactionQuery = {
  from: null,
  to: null,
  search: null,
  sort: "date",
  direction: "desc",
  page: 0,
  pageSize: PAGE_SIZE,
};

export function useTransactions(start: TransactionsSearch = {}) {
  const [query, setQuery] = useState<TransactionQuery>({
    ...initialQuery,
    from: start.from ?? null,
    to: start.to ?? null,
    uncategorized: start.uncategorized,
  });
  const [searchText, setSearchText] = useState("");
  const [range, setRange] = useState({ from: start.from ?? "", to: start.to ?? "" });
  const backwards = Boolean(range.from && range.to && range.from > range.to);
  const transactions = useQuery({
    queryKey: [...TRANSACTIONS_KEY, query],
    queryFn: () => listTransactions(query),
    placeholderData: keepPreviousData,
  });

  const filter = (change: Partial<TransactionQuery>) => setQuery((q) => ({ ...q, ...change, page: 0 }));

  useEffect(() => {
    const search = searchText.trim() || null;
    if (search === query.search) return;
    const timer = setTimeout(() => filter({ search }), 300);
    return () => clearTimeout(timer);
  }, [searchText, query.search]);

  function changeRange(change: Partial<typeof range>) {
    const next = { ...range, ...change };
    setRange(next);
    if (next.from && next.to && next.from > next.to) return;
    filter({ from: next.from || null, to: next.to || null });
  }

  function sortBy(column: TransactionSort) {
    if (query.sort === column) {
      filter({ direction: query.direction === "asc" ? "desc" : "asc" });
      return;
    }
    filter({ sort: column, direction: column === "date" || column === "amount" ? "desc" : "asc" });
  }

  function clearFilters() {
    setSearchText("");
    setRange({ from: "", to: "" });
    const { sort, direction, from, to, search } = initialQuery;
    filter({
      from, to, search, sort, direction,
      categoryId: undefined, uncategorized: undefined, accountId: undefined, accountKind: undefined, owner: undefined,
    });
  }

  const filterCount = [
    range.from,
    range.to,
    query.search || searchText.trim(),
    query.categoryId !== undefined || query.uncategorized,
    query.accountId !== undefined,
    query.accountKind !== undefined,
    query.owner !== undefined,
  ].filter(Boolean).length;
  const data = transactions.data;
  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));
  const noData = data?.total === 0 && filterCount === 0;

  if (data && !transactions.isPlaceholderData && query.page >= pageCount) {
    setQuery((q) => ({ ...q, page: pageCount - 1 }));
  }

  function statusText() {
    if (transactions.isPending) return "Loading transactions…";
    if (!data || transactions.isFetching || transactions.error) return "";
    if (noData) return "No transactions yet";
    if (data.rows.length === 0) return "No transactions match";
    return `${data.total} ${data.total === 1 ? "transaction" : "transactions"}, page ${query.page + 1} of ${pageCount}`;
  }

  function goTo(page: number) {
    if (transactions.isFetching || page < 0 || page >= pageCount) return;
    setQuery((q) => ({ ...q, page }));
  }

  function retry() {
    if (!transactions.isFetching) transactions.refetch();
  }

  return {
    transactions,
    data,
    query,
    searchText,
    setSearchText,
    range,
    backwards,
    filterCount,
    noData,
    pageCount,
    status: statusText(),
    filter,
    changeRange,
    sortBy,
    clearFilters,
    goTo,
    retry,
  };
}
