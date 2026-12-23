import { Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { ACTIVE_LINK, NavTooltip, PaletteButton, UnreviewedBadge } from "@/components/nav-parts";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LogoLink } from "@/components/zeni-logo";
import { navPages } from "@/lib/nav-items";
import type { NavBarItemProps, NavBarProps } from "@/types/ui";

const WHEN_NAMES_FIT = "hidden @min-[62rem]:inline";
const WHEN_ICONS_ONLY = "@min-[62rem]:hidden";

export function NavBar({ items, unreviewed, side, onOpenPalette }: NavBarProps) {
  const tooltipSide = side === "top" ? "bottom" : "top";

  return (
    <div
      data-slot="nav-bar"
      data-side={side}
      className={`@container sticky z-20 h-(--nav-bar-height) shrink-0 bg-sidebar text-sidebar-foreground ${side === "top" ? "top-0 group-data-[inset=false]:border-b" : "bottom-0 group-data-[inset=false]:border-t"}`}
    >
      <TooltipProvider>
        <div className="flex h-full items-center gap-1 px-2">
          <LogoLink />
          <nav aria-label="Main" className="ml-3 flex flex-1 items-center gap-1">
            {navPages(items, unreviewed).map((page) =>
              page.to === "/settings" ? (
                <NavTooltip key={page.to} text={page.label} side={tooltipSide}>
                  <Button asChild variant="ghost" size="icon" className={`ml-auto size-10 ${ACTIVE_LINK}`}>
                    <Link to={page.to} aria-label={page.name}>
                      <page.icon aria-hidden="true" className="size-5" />
                    </Link>
                  </Button>
                </NavTooltip>
              ) : (
                <NavBarItem key={page.to} page={page} tooltipSide={tooltipSide} />
              ),
            )}
          </nav>
          {onOpenPalette && <PaletteButton side={tooltipSide} onClick={onOpenPalette} />}
        </div>
      </TooltipProvider>
    </div>
  );
}

function NavBarItem({ page: { to, label, icon: Icon, count, name }, tooltipSide }: NavBarItemProps) {
  const [tooltipOpen, setTooltipOpen] = useState(false);
  const labelText = useRef<HTMLSpanElement>(null);

  function onTooltipChange(open: boolean) {
    setTooltipOpen(open && labelText.current !== null && getComputedStyle(labelText.current).display === "none");
  }

  return (
    <NavTooltip text={label} side={tooltipSide} open={tooltipOpen} onOpenChange={onTooltipChange}>
      <Button asChild variant="ghost" className={`relative h-10 min-w-10 gap-2 px-2.5 ${ACTIVE_LINK}`}>
        <Link to={to} aria-label={name}>
          <Icon aria-hidden="true" className="size-5" />
          <span ref={labelText} className={WHEN_NAMES_FIT}>
            {label}
          </span>
          {count && (
            <>
              <span aria-hidden="true" className={`text-xs text-muted-foreground tabular-nums ${WHEN_NAMES_FIT}`}>
                {count}
              </span>
              <UnreviewedBadge count={count} className={WHEN_ICONS_ONLY} />
            </>
          )}
        </Link>
      </Button>
    </NavTooltip>
  );
}
