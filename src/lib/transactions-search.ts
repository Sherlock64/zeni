import type { TransactionsSearch } from "@/types/ui";

function day(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : undefined;
}

export function transactionsSearch(search: Record<string, unknown>): TransactionsSearch {
  return { from: day(search.from), to: day(search.to), uncategorized: search.uncategorized === true || undefined };
}
