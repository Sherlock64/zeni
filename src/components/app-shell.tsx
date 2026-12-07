import { useQuery } from "@tanstack/react-query";
import { Link, Outlet, useLocation, useRouterState } from "@tanstack/react-router";
import { LandmarkIcon, ListChecksIcon, ReceiptTextIcon, SettingsIcon, ShapesIcon, TagIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { CategorizeBanner } from "@/components/categorize-banner";
import { CommandErrorAlert } from "@/components/command-error-alert";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PendingReleaseNotes } from "@/components/release-notes-dialog";
import { UpdateBanner } from "@/components/update-banner";
import { useAppInfo } from "@/hooks/use-app-info";
import { useSecurityStatus } from "@/hooks/use-security-status";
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

  return (
    <SidebarProvider>
      <AppLayout />
    </SidebarProvider>
  );
}

function AppLayout() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const { isMobile, open, openMobile, setOpenMobile, state } = useSidebar();
  const unreviewed = useQuery({ queryKey: UNREVIEWED_COUNT_KEY, queryFn: unreviewedCount }).data ?? 0;

  return (
    <>
      <Sidebar inert={!isMobile && state === "collapsed"}>
        <SidebarHeader>
          <div className="flex items-center gap-2 px-2 py-1.5">
            <span
              aria-hidden="true"
              className="flex size-7 items-center justify-center rounded-md bg-sidebar-primary text-sm font-semibold text-sidebar-primary-foreground"
            >
              Z
            </span>
            <span className="text-base font-semibold tracking-tight">Zeni</span>
          </div>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <nav aria-label="Main">
                <SidebarMenu>
                  {navItems.map(({ to, label, icon: Icon }) => {
                    const badge = to === "/review" && unreviewed > 0 ? unreviewed : null;
                    return (
                      <SidebarMenuItem key={to}>
                        <SidebarMenuButton asChild isActive={pathname === to} className="data-active:[&_svg]:text-sidebar-primary">
                          <Link
                            to={to}
                            onClick={() => isMobile && setOpenMobile(false)}
                            aria-label={badge ? `${label}, ${badge} unreviewed` : undefined}
                          >
                            <Icon aria-hidden="true" />
                            <span>{label}</span>
                          </Link>
                        </SidebarMenuButton>
                        {badge && <SidebarMenuBadge aria-hidden="true">{badge}</SidebarMenuBadge>}
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </nav>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
      </Sidebar>
      <SidebarInset className="min-w-0">
        <header className="flex h-12 items-center border-b px-2">
          <SidebarTrigger aria-expanded={isMobile ? openMobile : open} />
        </header>
        <UpdateBanner />
        <CategorizeBanner />
        <Outlet />
        <PendingReleaseNotes />
      </SidebarInset>
    </>
  );
}
