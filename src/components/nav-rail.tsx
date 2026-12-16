import { Link } from "@tanstack/react-router";
import { PanelLeftCloseIcon, PanelLeftOpenIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { PopoverTooltipContent } from "@/components/popover-tooltip-content";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Tooltip, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { NavRailProps } from "@/types/ui";
import zeniIcon from "../../src-tauri/icons/zeni-icon.svg?no-inline";

const activeLink = "aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-primary";
const logo = <img src={zeniIcon} alt="" aria-hidden="true" className="size-7" />;

export function NavRail({ items, unreviewed }: NavRailProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "b" || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      setOpen((open) => !open);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const pages = items.map(({ to, label, icon: Icon }) => {
    const count = to === "/review" && unreviewed > 0 ? unreviewed : null;
    return { to, label, Icon, count, name: count ? `${label}, ${count} unreviewed` : label };
  });

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <div
        data-slot="nav-rail"
        className="sticky top-0 flex h-svh w-14 shrink-0 flex-col items-center gap-2 overflow-y-auto bg-sidebar p-2 text-sidebar-foreground group-data-[inset=false]:w-[calc(3.5rem+1px)] group-data-[inset=false]:border-r"
      >
        <Link to="/transactions" aria-label="Zeni, go to Transactions" className="flex size-10 shrink-0 items-center justify-center rounded-lg">
          {logo}
        </Link>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="size-10" aria-label="Expand navigation">
            <PanelLeftOpenIcon aria-hidden="true" className="size-5" />
          </Button>
        </SheetTrigger>
        <TooltipProvider>
          <nav aria-label="Main" className="flex flex-1 flex-col gap-2">
            {pages.map(({ to, label, Icon, count, name }) => (
              <Tooltip key={to}>
                <TooltipTrigger asChild>
                  <Button asChild variant="ghost" size="icon" className={`relative size-10 last:mt-auto ${activeLink}`}>
                    <Link to={to} aria-label={name}>
                      <Icon aria-hidden="true" className="size-5" />
                      {count && (
                        <span
                          aria-hidden="true"
                          className="absolute top-0 right-0 min-w-4 rounded-full bg-primary px-1 text-center text-[0.625rem] leading-4 text-primary-foreground tabular-nums"
                        >
                          {count}
                        </span>
                      )}
                    </Link>
                  </Button>
                </TooltipTrigger>
                <PopoverTooltipContent side="right" sideOffset={4}>
                  {label}
                </PopoverTooltipContent>
              </Tooltip>
            ))}
          </nav>
        </TooltipProvider>
      </div>
      <SheetContent
        side="left"
        showCloseButton={false}
        aria-describedby={undefined}
        className="gap-2 overflow-y-auto bg-sidebar p-2 text-sidebar-foreground data-[side=left]:w-64"
        onCloseAutoFocus={(event) => {
          if (document.querySelector("main")?.contains(document.activeElement)) event.preventDefault();
        }}
      >
        <SheetTitle className="sr-only">Navigation</SheetTitle>
        <div className="flex h-10 shrink-0 items-center gap-2 px-1.5">
          {logo}
          <span className="text-base font-semibold tracking-tight">Zeni</span>
        </div>
        <SheetClose asChild>
          <Button variant="ghost" size="icon" className="size-10" aria-label="Collapse navigation">
            <PanelLeftCloseIcon aria-hidden="true" className="size-5" />
          </Button>
        </SheetClose>
        <nav aria-label="Main" className="flex flex-1 flex-col gap-2">
          {pages.map(({ to, label, Icon, count, name }) => (
            <Button key={to} asChild variant="ghost" className={`h-10 justify-start gap-3 px-2.5 last:mt-auto ${activeLink}`}>
              <Link to={to} aria-label={name} onClick={() => setOpen(false)}>
                <Icon aria-hidden="true" className="size-5" />
                {label}
                {count && (
                  <span aria-hidden="true" className="ml-auto text-xs tabular-nums">
                    {count}
                  </span>
                )}
              </Link>
            </Button>
          ))}
        </nav>
      </SheetContent>
    </Sheet>
  );
}
