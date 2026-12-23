import { TerminalIcon } from "lucide-react";
import { PopoverTooltipContent } from "@/components/popover-tooltip-content";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipTrigger } from "@/components/ui/tooltip";
import type { NavTooltipProps, PaletteButtonProps, UnreviewedBadgeProps } from "@/types/ui";

export const ACTIVE_LINK = "aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-primary";

export function UnreviewedBadge({ count, className = "" }: UnreviewedBadgeProps) {
  return (
    <span
      aria-hidden="true"
      className={`absolute top-0 right-0 min-w-4 rounded-full bg-primary px-1 text-center text-[0.625rem] leading-4 text-primary-foreground tabular-nums ${className}`}
    >
      {count}
    </span>
  );
}

export function NavTooltip({ text, side, children, ...props }: NavTooltipProps) {
  return (
    <Tooltip {...props}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <PopoverTooltipContent side={side} sideOffset={4}>
        {text}
      </PopoverTooltipContent>
    </Tooltip>
  );
}

export function PaletteButton({ side, onClick }: PaletteButtonProps) {
  return (
    <NavTooltip text="Command palette (Ctrl K)" side={side}>
      <Button variant="ghost" size="icon" className="size-10 shrink-0" aria-label="Command palette" onClick={onClick}>
        <TerminalIcon aria-hidden="true" className="size-5" />
      </Button>
    </NavTooltip>
  );
}
