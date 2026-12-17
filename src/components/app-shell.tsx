import { useQuery } from "@tanstack/react-query";
import { Outlet, useRouterState } from "@tanstack/react-router";
import { ArrowLeftRightIcon, LandmarkIcon, ListChecksIcon, ReceiptTextIcon, SettingsIcon, ShapesIcon, TagIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CategorizeBanner } from "@/components/categorize-banner";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { CommandPalette } from "@/components/command-palette";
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
import { UNREVIEWED_COUNT_KEY } from "@/lib/query-keys";
import { SetupPage } from "@/pages/setup";
import { StartupProblemPage } from "@/pages/startup-problem";
import { UnlockPage } from "@/pages/unlock";
import type { GateScreenProps } from "@/types/ui";

const navItems = [
  { to: "/transactions", label: "Transactions", icon: ReceiptTextIcon },
  { to: "/review", label: "Review", icon: ListChecksIcon },
  { to: "/transfers", label: "Transfers", icon: ArrowLeftRightIcon },
  { to: "/nicknames", label: "Nicknames", icon: TagIcon },
  { to: "/categories", label: "Categories", icon: ShapesIcon },
  { to: "/accounts", label: "Accounts", icon: LandmarkIcon },
  { to: "/settings", label: "Settings", icon: SettingsIcon },
] as const;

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

function AppLayout() {
  const inset = useInsetPage();
  const side = useSidebarPosition();
  const unreviewed = useQuery({ queryKey: UNREVIEWED_COUNT_KEY, queryFn: unreviewedCount }).data ?? 0;
  const paletteEnabled = useCommandPalette();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const rail = (
    <NavRail
      items={navItems}
      unreviewed={unreviewed}
      side={side}
      paletteOpen={paletteOpen}
      onOpenPalette={paletteEnabled ? () => setPaletteOpen(true) : undefined}
    />
  );

  return (
    <div data-inset={inset} className="group flex min-h-svh w-full data-[inset=true]:bg-sidebar">
      {side === "left" && rail}
      <main
        className={`relative flex min-w-0 flex-1 flex-col bg-background group-data-[inset=true]:my-2 group-data-[inset=true]:rounded-xl group-data-[inset=true]:border group-data-[inset=true]:shadow-sm ${side === "left" ? "group-data-[inset=true]:mr-2" : "group-data-[inset=true]:ml-2"}`}
      >
        <UpdateBanner />
        <CategorizeBanner />
        <Outlet />
        <PendingReleaseNotes />
      </main>
      {side === "right" && rail}
      {paletteEnabled && <CommandPalette pages={navItems} open={paletteOpen} onOpenChange={setPaletteOpen} />}
    </div>
  );
}
