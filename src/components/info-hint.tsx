import { InfoIcon } from "lucide-react";
import { PopoverTooltipContent } from "@/components/popover-tooltip-content";
import { Tooltip, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { InfoHintProps } from "@/types/ui";

export function InfoHint({ label, id, children }: InfoHintProps) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`About ${label}`}
            aria-describedby={id}
            className="inline-flex rounded-full text-muted-foreground hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <InfoIcon className="size-4" />
          </button>
        </TooltipTrigger>
        <PopoverTooltipContent>{children}</PopoverTooltipContent>
      </Tooltip>
      <span id={id} hidden>
        {children}
      </span>
    </TooltipProvider>
  );
}
