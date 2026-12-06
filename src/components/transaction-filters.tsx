import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { accountKindLabels } from "@/components/account-dialog";
import { CategorySelect } from "@/components/category-select";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { accountsQuery } from "@/lib/queries";
import type { AccountKind } from "@/types/bindings/AccountKind";
import type { TransactionSort } from "@/types/bindings/TransactionSort";
import type { FilterSelectProps, TransactionFiltersProps } from "@/types/ui";

const ALL = "all";
// An owner can be empty (no owner) or the word "all", and Radix values can't be empty, so each gets a prefix.
const OWNER = "owner:";
const sortLabels: Partial<Record<TransactionSort, string>> = {
  date: "Date",
  amount: "Amount",
  accountName: "Account name",
  accountKind: "Account type",
  owner: "Owner",
};

/** Every Transactions filter and the sort; shown in the sidebar or, on narrow windows, a dialog. */
export function TransactionFilters({
  query, range, backwards, searchText, setSearchText, changeRange, filter, sortBy, clearFilters,
}: TransactionFiltersProps) {
  const accounts = useQuery(accountsQuery);
  const categoryId = useId();
  const list = accounts.data ?? [];
  const owners = [...new Set(list.map((account) => account.owner))].sort((a, b) => a.localeCompare(b));

  return (
    <div className="flex flex-col gap-4">
      <TextField
        label="From"
        name="from"
        type="date"
        value={range.from}
        max={range.to || undefined}
        onChange={(event) => changeRange({ from: event.target.value })}
      />
      <TextField
        label="To"
        name="to"
        type="date"
        value={range.to}
        min={range.from || undefined}
        error={backwards ? "To date must be on or after the From date" : undefined}
        announce
        onChange={(event) => changeRange({ to: event.target.value })}
      />
      <TextField
        label="Search"
        type="search"
        name="search"
        placeholder="Search nickname, description, memo or note"
        maxLength={200}
        value={searchText}
        onChange={(event) => setSearchText(event.target.value)}
      />
      <div className="flex flex-col gap-2">
        <Label htmlFor={categoryId}>Category</Label>
        <CategorySelect
          id={categoryId}
          allLabel="All categories"
          uncategorizedLabel="Uncategorized"
          value={query.uncategorized ? null : query.categoryId}
          onChange={(value) =>
            filter(value === null ? { categoryId: undefined, uncategorized: true } : { categoryId: value, uncategorized: undefined })
          }
        />
      </div>
      {accounts.error && <CommandErrorAlert title="Couldn't load accounts" error={accounts.error} />}
      <FilterSelect
        label="Account name"
        value={query.accountId === undefined ? ALL : String(query.accountId)}
        options={[[ALL, "All accounts"], ...list.map((account): [string, string] => [String(account.id), account.name])]}
        onChange={(value) => filter({ accountId: value === ALL ? undefined : Number(value) })}
      />
      <FilterSelect
        label="Account type"
        value={query.accountKind ?? ALL}
        options={[[ALL, "All types"], ...Object.entries(accountKindLabels)]}
        onChange={(value) => filter({ accountKind: value === ALL ? undefined : (value as AccountKind) })}
      />
      <FilterSelect
        label="Owner"
        value={query.owner === undefined ? ALL : OWNER + query.owner}
        options={[[ALL, "All owners"], ...owners.map((owner): [string, string] => [OWNER + owner, owner || "No owner"])]}
        onChange={(value) => filter({ owner: value === ALL ? undefined : value.slice(OWNER.length) })}
      />
      <FilterSelect
        label="Sort by"
        // The Description header sorts too but isn't offered here, so nothing is picked then.
        value={sortLabels[query.sort] ? query.sort : ""}
        placeholder="Description"
        options={Object.entries(sortLabels)}
        onChange={(value) => sortBy(value as TransactionSort)}
      />
      <Button variant="outline" onClick={clearFilters}>
        Clear filters
      </Button>
    </div>
  );
}

function FilterSelect({ label, value, options, placeholder, onChange }: FilterSelectProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent position="popper">
          {options.map(([key, text]) => (
            <SelectItem key={key} value={key}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
