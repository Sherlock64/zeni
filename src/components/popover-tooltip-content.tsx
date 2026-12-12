import type { ComponentProps } from "react";
import { cn } from "cn";
import { TooltipContent } from "@/components/ui/tooltip";

export function PopoverTooltipContent({ className, ...props }: ComponentProps<typeof TooltipContent>) {
  return (
    <TooltipContent
      className={cn("border bg-popover text-popover-foreground [&_svg]:bg-popover [&_svg]:fill-popover", className)}
      {...props}
    />
  );
}
