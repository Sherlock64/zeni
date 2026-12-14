import { cn } from "cn";
import { PopoverTooltipContent } from "@/components/popover-tooltip-content";
import { Tooltip, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { CategoryPillProps } from "@/types/ui";

export function CategoryPill({ name, needsReview, className }: CategoryPillProps) {
  const pill = (
    <span
      data-slot="category-pill"
      title={needsReview ? undefined : name}
      className={cn(
        "inline-flex max-w-full min-w-0 items-center rounded-4xl border px-2 py-0.5 text-xs font-medium",
        needsReview && "border-dashed border-warning",
        className,
      )}
    >
      <span className="truncate">{name}</span>
      {needsReview && <span className="sr-only">Needs review</span>}
    </span>
  );
  if (!needsReview) return pill;
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>{pill}</TooltipTrigger>
        <PopoverTooltipContent>Needs review</PopoverTooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
