import { useQuery } from "@tanstack/react-query";
import { Outlet, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { CategorizeBanner } from "@/components/categorize-banner";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { CommandPalette } from "@/components/command-palette";
import { NavBar } from "@/components/nav-bar";
import { NavRail } from "@/components/nav-rail";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PendingReleaseNotes } from "@/components/release-notes-dialog";
import { UpdateBanner } from "@/components/update-banner";
import { useAppInfo } from "@/hooks/use-app-info";
import { useCommandPalette } from "@/hooks/use-command-palette";
import { useInsetPage } from "@/hooks/use-inset-page";
import { useSecurityStatus } from "@/hooks/use-security-status";
import { useSidebarPosition } from "@/hooks/use-sidebar-position";
import { useStartupStatus } from "@/hooks/use-startup-status";
import { unreviewedCount } from "@/lib/commands";
import { NAV_ITEMS } from "@/lib/nav-items";
import { UNREVIEWED_COUNT_KEY } from "@/lib/query-keys";
import { SetupPage } from "@/pages/setup";
import { StartupProblemPage } from "@/pages/startup-problem";
import { UnlockPage } from "@/pages/unlock";
import type { GateScreenProps, SidebarPosition } from "@/types/ui";

function GateScreen({ children }: GateScreenProps) {
  return <main className="flex min-h-svh flex-col items-center justify-center gap-6 p-8">{children}</main>;
}

export function AppShell() {
  const startup = useStartupStatus();
  const info = useAppInfo();
  const status = useSecurityStatus();
  const blocked = startup.data && startup.data.state !== "ready" ? startup.data.state : undefined;
  const state = blocked ?? status.data?.state;
  const previousState = useRef(state);
  const shownPathname = useRouterState({ select: (state) => state.resolvedLocation?.pathname });
  const previousPathname = useRef(shownPathname);

  useEffect(() => {
    if (previousPathname.current && !document.querySelector("main")?.contains(document.activeElement)) {
      document.querySelector<HTMLElement>("main h1")?.focus();
    }
    previousPathname.current = shownPathname;
  }, [shownPathname]);

  useEffect(() => {
    if (!state) return;
    if (previousState.current && previousState.current !== state) document.querySelector<HTMLElement>("main h1")?.focus();
    previousState.current = state;
  }, [state]);

  if (blocked) {
    return (
      <GateScreen>
        <StartupProblemPage />
      </GateScreen>
    );
  }

  if (startup.isError) {
    return (
      <GateScreen>
        <h1 className="text-2xl font-semibold tracking-tight">Zeni</h1>
        <div className="flex w-full max-w-lg flex-col items-start gap-3">
          <CommandErrorAlert title="Couldn't check how Zeni started" error={startup.error} />
          <Button variant="outline" onClick={() => startup.refetch()}>
            Try again
          </Button>
        </div>
      </GateScreen>
    );
  }

  if (info.error?.kind === "Database") {
    return (
      <GateScreen>
        <h1 className="text-2xl font-semibold tracking-tight">Zeni</h1>
        <div className="w-full max-w-lg">
          <CommandErrorAlert title="Zeni couldn't open its database" error={info.error} />
        </div>
      </GateScreen>
    );
  }

  if (status.isError && !status.data) {
    return (
      <GateScreen>
        <h1 className="text-2xl font-semibold tracking-tight">Zeni</h1>
        <div className="flex w-full max-w-lg flex-col items-start gap-3">
          <CommandErrorAlert title="Couldn't check Zeni's security status" error={status.error} />
          <Button variant="outline" onClick={() => status.refetch()}>
            Try again
          </Button>
        </div>
      </GateScreen>
    );
  }

  if (startup.isPending || status.isPending) {
    return (
      <GateScreen>
        <h1 className="text-2xl font-semibold tracking-tight">Zeni</h1>
        <p role="status" className="sr-only">
          Loading…
        </p>
        <Skeleton aria-hidden="true" className="h-40 w-full max-w-md" />
      </GateScreen>
    );
  }

  if (status.data.state === "needsSetup") {
    return (
      <GateScreen>
        <SetupPage defaultOwner={status.data.defaultOwner} />
      </GateScreen>
    );
  }

  if (status.data.state === "locked") {
    return (
      <GateScreen>
        <UnlockPage />
      </GateScreen>
    );
  }

  return <AppLayout />;
}

const PAGE_MARGIN: Record<SidebarPosition, string> = {
  left: "group-data-[inset=true]:my-2 group-data-[inset=true]:mr-2",
  right: "group-data-[inset=true]:my-2 group-data-[inset=true]:ml-2",
  top: "group-data-[inset=true]:mx-2 group-data-[inset=true]:mb-2",
  bottom: "group-data-[inset=true]:mx-2 group-data-[inset=true]:mt-2",
};

function AppLayout() {
  const inset = useInsetPage();
  const side = useSidebarPosition();
  const unreviewed = useQuery({ queryKey: UNREVIEWED_COUNT_KEY, queryFn: unreviewedCount }).data ?? 0;
  const paletteEnabled = useCommandPalette();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const onOpenPalette = paletteEnabled ? () => setPaletteOpen(true) : undefined;
  const bar = side === "top" || side === "bottom";
  const navigation = bar ? (
    <NavBar items={NAV_ITEMS} unreviewed={unreviewed} side={side} onOpenPalette={onOpenPalette} />
  ) : (
    <NavRail items={NAV_ITEMS} unreviewed={unreviewed} side={side} paletteOpen={paletteOpen} onOpenPalette={onOpenPalette} />
  );
  const navigationFirst = side === "left" || side === "top";

  return (
    <div data-inset={inset} data-position={side} className={`group flex min-h-svh w-full data-[inset=true]:bg-sidebar ${bar ? "flex-col" : ""}`}>
      {navigationFirst && navigation}
      <main
        className={`relative flex min-w-0 flex-1 flex-col bg-background group-data-[inset=true]:rounded-xl group-data-[inset=true]:border group-data-[inset=true]:shadow-sm ${PAGE_MARGIN[side]}`}
      >
        <UpdateBanner />
        <CategorizeBanner />
        <Outlet />
        <PendingReleaseNotes />
      </main>
      {!navigationFirst && navigation}
      {paletteEnabled && <CommandPalette pages={NAV_ITEMS} open={paletteOpen} onOpenChange={setPaletteOpen} />}
    </div>
  );
}
