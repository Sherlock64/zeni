import { Link } from "@tanstack/react-router";
import { PanelLeftCloseIcon, PanelLeftOpenIcon, PanelRightCloseIcon, PanelRightOpenIcon, TerminalIcon } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { NavPaneResizer } from "@/components/nav-pane-resizer";
import { PopoverTooltipContent } from "@/components/popover-tooltip-content";
import { LogoLink } from "@/components/zeni-logo";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Tooltip, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useHoverExpand } from "@/hooks/use-hover-expand";
import { useNavPaneWidth } from "@/hooks/use-nav-pane-width";
import type { NavRailProps } from "@/types/ui";

const activeLink = "aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-primary";

export function NavRail({ items, unreviewed, side, paletteOpen, onOpenPalette }: NavRailProps) {
  const [open, setOpen] = useState(false);
  const hover = useHoverExpand();
  const paneWidth = useNavPaneWidth();
  const rail = useRef<HTMLDivElement>(null);
  const timer = useRef<number>(undefined);
  const openedByHover = useRef(false);
  const pointerX = useRef<number>(undefined);
  const awaitingLeave = useRef(false);
  const right = side === "right";
  const OpenIcon = right ? PanelRightOpenIcon : PanelLeftOpenIcon;
  const CloseIcon = right ? PanelRightCloseIcon : PanelLeftCloseIcon;
  if (open && paletteOpen) setOpen(false);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "b" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        setOpen((open) => !open);
      } else if (openedByHover.current && !["Control", "Meta", "Shift", "Alt"].includes(event.key) && !(event.target as Element).closest('[data-slot="sheet-content"]')) {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) {
      const box = rail.current?.getBoundingClientRect();
      const x = pointerX.current;
      awaitingLeave.current = box !== undefined && x !== undefined && x >= box.left && x < box.right;
    }
    return () => clearTimeout(timer.current);
  }, [open]);

  function trackPointer({ clientX }: PointerEvent) {
    pointerX.current = clientX;
  }

  function onRailEnter(event: PointerEvent) {
    trackPointer(event);
    if (!hover || awaitingLeave.current) return;
    timer.current = window.setTimeout(() => {
      openedByHover.current = true;
      setOpen(true);
    }, 200);
  }

  function onRailLeave(event: PointerEvent) {
    trackPointer(event);
    clearTimeout(timer.current);
    awaitingLeave.current = false;
  }

  function onPaneLeave() {
    pointerX.current = undefined;
    const resizingByKeyboard = document.activeElement?.matches('[role="separator"]');
    if (hover && !resizingByKeyboard) setOpen(false);
  }

  const pages = items.map(({ to, label, icon: Icon }) => {
    const count = to === "/review" && unreviewed > 0 ? unreviewed : null;
    return { to, label, Icon, count, name: count ? `${label}, ${count} unreviewed` : label };
  });

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <div
        ref={rail}
        data-slot="nav-rail"
        onPointerEnter={onRailEnter}
        onPointerMove={trackPointer}
        onPointerLeave={onRailLeave}
        onPointerDown={() => clearTimeout(timer.current)}
        className={`sticky top-0 flex h-svh w-14 shrink-0 flex-col items-center gap-2 overflow-y-auto bg-sidebar p-2 text-sidebar-foreground group-data-[inset=false]:w-[calc(3.5rem+1px)] ${right ? "group-data-[inset=false]:border-l" : "group-data-[inset=false]:border-r"}`}
      >
        <LogoLink />
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="size-10" aria-label="Expand navigation">
            <OpenIcon aria-hidden="true" className="size-5" />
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
                <PopoverTooltipContent side={right ? "left" : "right"} sideOffset={4}>
                  {label}
                </PopoverTooltipContent>
              </Tooltip>
            ))}
          </nav>
          {onOpenPalette && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="size-10 shrink-0" aria-label="Command palette" onClick={onOpenPalette}>
                  <TerminalIcon aria-hidden="true" className="size-5" />
                </Button>
              </TooltipTrigger>
              <PopoverTooltipContent side={right ? "left" : "right"} sideOffset={4}>
                Command palette (Ctrl K)
              </PopoverTooltipContent>
            </Tooltip>
          )}
        </TooltipProvider>
      </div>
      <SheetContent
        data-nav-pane
        side={side}
        showCloseButton={false}
        aria-describedby={undefined}
        onPointerEnter={trackPointer}
        onPointerMove={trackPointer}
        onPointerLeave={onPaneLeave}
        onOpenAutoFocus={(event) => {
          if (openedByHover.current) event.preventDefault();
        }}
        style={{ width: `${paneWidth}rem` }}
        className="min-w-min bg-sidebar text-sidebar-foreground"
        onCloseAutoFocus={(event) => {
          if (openedByHover.current || document.querySelector("main")?.contains(document.activeElement)) event.preventDefault();
          openedByHover.current = false;
        }}
      >
        <div className="flex h-full flex-col gap-2 overflow-y-auto p-2">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <LogoLink onClick={() => setOpen(false)}>
            <span className="text-base font-semibold tracking-tight">Zeni</span>
          </LogoLink>
          <SheetClose asChild>
            <Button variant="ghost" size="icon" className="size-10" aria-label="Collapse navigation">
              <CloseIcon aria-hidden="true" className="size-5" />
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
          {onOpenPalette && (
            <Button variant="ghost" className="h-10 shrink-0 justify-start gap-3 px-2.5" onClick={onOpenPalette}>
              <TerminalIcon aria-hidden="true" className="size-5" />
              Command palette
            </Button>
          )}
        </div>
        <NavPaneResizer side={side} />
      </SheetContent>
    </Sheet>
  );
}
