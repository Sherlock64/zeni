import { useQuery } from "@tanstack/react-query";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { categoriesQuery } from "@/lib/queries";
import type { CategorySelectProps } from "@/types/ui";

const UNCATEGORIZED = "uncategorized";
const ALL = "all";

export function CategorySelect({ value, onChange, allLabel, uncategorizedLabel, excludeId, spendingOnly, id, disabled, defaultOpen, ...aria }: CategorySelectProps) {
  const categories = useQuery(categoriesQuery);

  if (categories.isPending) return <Skeleton aria-hidden="true" className="h-9 w-full" />;
  if (categories.isError) return <CommandErrorAlert title="Couldn't load categories" error={categories.error} />;

  const options = categories.data.filter(
    (category) =>
      category.id !== excludeId &&
      (allLabel || !(category.builtIn && category.kind === "transfer")) &&
      (!spendingOnly || category.kind === "spending" || category.cardPayment || category.id === value),
  );
  const selected =
    value === undefined ? (allLabel ? ALL : "") : value === null ? (uncategorizedLabel ? UNCATEGORIZED : "") : String(value);
  const empty = options.length === 0 && !uncategorizedLabel && !allLabel;

  return (
    <Select
      defaultOpen={defaultOpen}
      value={selected}
      onValueChange={(next) =>
        (onChange as (value: number | null | undefined) => void)(next === ALL ? undefined : next === UNCATEGORIZED ? null : Number(next))
      }
      disabled={disabled || empty}
    >
      <SelectTrigger id={id} className="w-full" {...aria}>
        <SelectValue placeholder={empty ? "No categories yet" : "Pick a category"} />
      </SelectTrigger>
      <SelectContent position="popper">
        {allLabel && <SelectItem value={ALL}>{allLabel}</SelectItem>}
        {uncategorizedLabel && <SelectItem value={UNCATEGORIZED}>{uncategorizedLabel}</SelectItem>}
        {options.map((category) => (
          <SelectItem key={category.id} value={String(category.id)}>
            {category.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
