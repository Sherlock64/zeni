import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { MAX_NAV_PANE_REM, setNavPaneWidth, useNavPaneWidth } from "@/hooks/use-nav-pane-width";
import type { NavPaneDrag, NavPaneResizerProps } from "@/types/ui";

const STEP_REM = 0.5;

const remInPixels = () => parseFloat(getComputedStyle(document.documentElement).fontSize);
const percentOfMax = (rem: number) => Math.round((rem / MAX_NAV_PANE_REM) * 100);

function narrowestRem(pane: HTMLElement) {
  const { width } = pane.style;
  pane.style.width = "0";
  const narrowest = pane.getBoundingClientRect().width;
  pane.style.width = width;
  return narrowest / remInPixels();
}

export function NavPaneResizer({ side }: NavPaneResizerProps) {
  const saved = useNavPaneWidth();
  const handle = useRef<HTMLDivElement>(null);
  const [min, setMin] = useState(0);
  const [drag, setDrag] = useState<NavPaneDrag | null>(null);
  const right = side === "right";
  const width = Math.max(min, saved);

  useLayoutEffect(() => {
    const pane = handle.current?.closest<HTMLElement>("[data-nav-pane]");
    if (pane) setMin(narrowestRem(pane));
  });

  function resize(rem: number) {
    setNavPaneWidth(Math.min(MAX_NAV_PANE_REM, Math.max(min, rem)));
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ x: event.clientX, width });
  }

  function onPointerMove({ clientX }: PointerEvent) {
    if (!drag) return;
    const outward = right ? drag.x - clientX : clientX - drag.x;
    resize(drag.width + outward / remInPixels());
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === (right ? "ArrowLeft" : "ArrowRight")) resize(width + STEP_REM);
    else if (event.key === (right ? "ArrowRight" : "ArrowLeft")) resize(width - STEP_REM);
    else if (event.key === "Home") resize(min);
    else if (event.key === "End") resize(MAX_NAV_PANE_REM);
    else return;
    event.preventDefault();
  }

  return (
    <div
      ref={handle}
      role="separator"
      tabIndex={0}
      aria-label="Resize navigation"
      aria-orientation="vertical"
      aria-valuemin={percentOfMax(min)}
      aria-valuemax={100}
      aria-valuenow={percentOfMax(width)}
      aria-valuetext={`${percentOfMax(width)}%`}
      data-dragging={drag !== null}
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onLostPointerCapture={() => setDrag(null)}
      onKeyDown={onKeyDown}
      className={`group/resizer absolute inset-y-0 z-10 flex w-[24px] cursor-col-resize touch-none items-center outline-none select-none ${right ? "-left-[18px] justify-end pr-[6px]" : "-right-[18px] justify-start pl-[6px]"}`}
    >
      <span
        aria-hidden="true"
        className={`h-10 w-1.5 shrink-0 rounded-full bg-muted-foreground group-focus-visible/resizer:ring-2 group-focus-visible/resizer:ring-ring group-focus-visible/resizer:ring-offset-2 group-focus-visible/resizer:ring-offset-sidebar group-data-[dragging=true]/resizer:bg-primary ${right ? "translate-x-1/2" : "-translate-x-1/2"}`}
      />
    </div>
  );
}
