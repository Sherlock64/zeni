import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, useRouter } from "@tanstack/react-router";
import { TriangleAlertIcon } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { AboutCard, InfoRow } from "@/components/about-card";
import { BackupCard } from "@/components/backup-card";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { CsvLayoutsCard } from "@/components/csv-layouts-card";
import { TransfersCard } from "@/components/transfers-card";
import { LayoutCard } from "@/components/layout-card";
import { LogoCard } from "@/components/logo-card";
import { PrimaryColorCard } from "@/components/primary-color-card";
import { OllamaCard } from "@/components/ollama-card";
import { InfoHint } from "@/components/info-hint";
import { Page } from "@/components/page";
import { RecoveryCodes } from "@/components/recovery-codes";
import { TextField } from "@/components/text-field";
import { TextSizeCard } from "@/components/text-size-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSecurityStatus } from "@/hooks/use-security-status";
import { nicknameSettings, regenerateRecoveryCodes, setNicknameStaleDays } from "@/lib/commands";
import { STALE_DAYS_MAX, STALE_DAYS_MIN } from "@/lib/nickname-limits";
import { invalidate, NICKNAME_SETTINGS_KEY } from "@/lib/query-keys";
import { SETTINGS_TABS } from "@/lib/settings-tabs";
import type { CommandError } from "@/types/command";
import type { SettingsTab } from "@/types/ui";

const route = getRouteApi("/settings");
const panel = "flex flex-col gap-6 rounded-xl focus-visible:ring-[3px] focus-visible:ring-ring/50";

export function SettingsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const router = useRouter();
  const current = SETTINGS_TABS.find((tab) => tab.id === search.tab) ?? SETTINGS_TABS[0];
  const setting = current.settings.find((id) => id === search.setting);

  useEffect(() => {
    if (!setting) return;
    const heading = document.getElementById(`setting-${setting}`);
    if (!heading) return;
    const show = () => heading.scrollIntoView();
    const resizes = new ResizeObserver(show);
    const unsubscribe = router.subscribe("onRendered", show);
    const interactions = ["wheel", "touchstart", "pointerdown", "keydown"];
    function stop() {
      resizes.disconnect();
      unsubscribe();
      interactions.forEach((type) => window.removeEventListener(type, stop, true));
    }
    interactions.forEach((type) => window.addEventListener(type, stop, true));
    show();
    heading.focus();
    resizes.observe(document.body);
    return stop;
  }, [router, current.id, setting]);

  return (
    <Page title="Settings" description="Appearance, data, AI, security and system.">
      <Tabs
        value={current.id}
        onValueChange={(value) => navigate({ search: { tab: value as SettingsTab }, replace: true })}
        className="w-full max-w-4xl gap-6"
      >
        <TabsList>
          {SETTINGS_TABS.map((tab) => (
            <TabsTrigger key={tab.id} value={tab.id} className="px-3">
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="appearance" className={panel}>
          <TextSizeCard />
          <LayoutCard />
          <PrimaryColorCard />
        </TabsContent>
        <TabsContent value="data" className={panel}>
          <BackupCard />
          <CsvLayoutsCard />
          <TransfersCard />
          <NicknamesCard />
        </TabsContent>
        <TabsContent value="ai" className={panel}>
          <OllamaCard />
        </TabsContent>
        <TabsContent value="security" className={panel}>
          <SecurityCard />
        </TabsContent>
        <TabsContent value="system" className={panel}>
          <AboutCard />
          <LogoCard />
        </TabsContent>
      </Tabs>
    </Page>
  );
}

function SecurityCard() {
  const status = useSecurityStatus();
  const security = status.data?.state === "unlocked" ? status.data : undefined;
  const codesLeft = security?.recoveryCodesLeft ?? 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 id="setting-security" tabIndex={-1}>
            Security
          </h2>
        </CardTitle>
        <CardDescription>How Zeni protects the key to your encrypted account numbers.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-4">
        <dl aria-busy={!security} className="grid grid-cols-[max-content_1fr] items-center gap-x-8 gap-y-3">
          <InfoRow label="Keyring" loading={!security}>
            {security?.keyringSaved
              ? "Key saved in your system keyring"
              : "Not in your keyring — Zeni asks for your master password each time it starts"}
          </InfoRow>
          <InfoRow label="Recovery codes left" loading={!security}>
            {codesLeft}
          </InfoRow>
        </dl>
        {security && codesLeft <= 2 && (
          <Alert>
            <TriangleAlertIcon aria-hidden="true" />
            <AlertTitle>{codesLeft === 0 ? "No recovery codes left" : `Only ${codesLeft} recovery ${codesLeft === 1 ? "code" : "codes"} left`}</AlertTitle>
            <AlertDescription>
              Generate a new set so you can still get in if you forget your master password.
            </AlertDescription>
          </Alert>
        )}
        <RegenerateCodesDialog />
      </CardContent>
    </Card>
  );
}

function NicknamesCard() {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: NICKNAME_SETTINGS_KEY, queryFn: nicknameSettings });
  const [days, setDays] = useState<string | null>(null);
  const [rangeError, setRangeError] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const [retriedError, setRetriedError] = useState<CommandError | null>(null);
  const settingsError = settings.error ?? retriedError;
  const save = useMutation({
    mutationFn: setNicknameStaleDays,
    onSuccess: (saved) => {
      queryClient.setQueryData(NICKNAME_SETTINGS_KEY, saved);
      invalidate(queryClient, "nickname");
    },
  });
  const value = days ?? String(settings.data?.staleDays ?? "");
  const range = `${STALE_DAYS_MIN} to ${STALE_DAYS_MAX}`;
  const rangeMessage = `Stale days must be ${range}.`;
  const fieldError = rangeError ? rangeMessage : save.error?.kind === "Validation" ? save.error.message : undefined;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending) return;
    const staleDays = Number(value);
    const valid = value.trim() !== "" && Number.isInteger(staleDays) && staleDays >= STALE_DAYS_MIN && staleDays <= STALE_DAYS_MAX;
    setRangeError(!valid);
    if (valid) save.mutate({ staleDays });
  }

  function settingsStatus() {
    if (settingsError) return settings.isFetching ? "Retrying…" : "";
    if (settings.isPending) return "Loading nickname settings…";
    return "";
  }

  async function retrySettings() {
    if (settings.isFetching || !settings.error) return;
    setRetriedError(settings.error);
    const result = await settings.refetch();
    setRetriedError(null);
    if (result.isSuccess) heading.current?.focus();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
<h2 ref={heading} id="setting-nicknames" tabIndex={-1}>Nicknames</h2>
<InfoHint label="Nicknames" id="nicknames-explainer">A nickname is flagged as stale when it hasn't matched for this many days before your newest transaction.</InfoHint>
</CardTitle>
      </CardHeader>
      <CardContent>
        <p role="status" className="sr-only">
          {settingsStatus()}
        </p>
        {settingsError ? (
          <div className="flex flex-col items-start gap-3">
            <CommandErrorAlert key={settings.errorUpdatedAt} title="Couldn't load nickname settings" error={settingsError} />
            <Button variant="outline" onClick={retrySettings} aria-disabled={settings.isFetching}>
              {settings.isFetching ? "Trying again…" : "Try again"}
            </Button>
          </div>
        ) : settings.isPending ? (
          <Skeleton aria-hidden="true" className="h-16 w-64" />
        ) : (
          <form noValidate onSubmit={submit} className="flex flex-col items-start gap-3">
            <TextField
              label="Flag nicknames as stale after (days)"
              name="staleDays"
              type="number"
              inputMode="numeric"
              min={STALE_DAYS_MIN}
              max={STALE_DAYS_MAX}
              className="w-32"
              value={value}
              hint={`Between ${STALE_DAYS_MIN} and ${STALE_DAYS_MAX}.`}
              error={fieldError}
              announce
              onChange={(event) => {
                save.reset();
                setRangeError(false);
                setDays(event.target.value);
              }}
            />
            <div className="flex items-center gap-3">
              <Button type="submit" variant="outline" aria-disabled={save.isPending}>
                {save.isPending ? "Saving…" : "Save"}
              </Button>
              <p aria-live="polite" className="text-sm text-muted-foreground">
                {save.isSuccess ? "Saved." : ""}
              </p>
            </div>
            {save.isError && save.error.kind !== "Validation" && (
              <CommandErrorAlert title="Couldn't save the setting" error={save.error} />
            )}
          </form>
        )}
      </CardContent>
    </Card>
  );
}

function RegenerateCodesDialog() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [emptyError, setEmptyError] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const codesTitle = useRef<HTMLHeadingElement>(null);
  const mutation = useMutation({
    mutationFn: regenerateRecoveryCodes,
    gcTime: 0,
    onError: (error) => error.kind === "WrongPassword" && input.current?.focus(),
  });
  const wrongPassword = mutation.error?.kind === "WrongPassword";
  const codes = mutation.data?.codes;

  useEffect(() => {
    if (codes) codesTitle.current?.focus();
  }, [codes]);

  function openChange(next: boolean) {
    if (codes || mutation.isPending) return;
    setOpen(next);
    if (!next) {
      setPassword("");
      setEmptyError(false);
      mutation.reset();
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (mutation.isPending) return;
    setEmptyError(!password);
    if (!password) return input.current?.focus();
    mutation.mutate({ masterPassword: password });
  }

  function finish() {
    setOpen(false);
    setPassword("");
    mutation.reset();
    invalidate(queryClient, "security");
  }

  return (
    <AlertDialog open={open} onOpenChange={openChange}>
      <AlertDialogTrigger asChild>
        <Button variant="outline">Generate new recovery codes</Button>
      </AlertDialogTrigger>
      <AlertDialogContent
        className="data-[size=default]:sm:max-w-lg"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          input.current?.focus();
        }}
      >
        {codes ? (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle ref={codesTitle} tabIndex={-1} className="outline-none">
                Save your new recovery codes
              </AlertDialogTitle>
              <AlertDialogDescription>Your old recovery codes no longer work.</AlertDialogDescription>
            </AlertDialogHeader>
            <RecoveryCodes codes={codes} onContinue={finish} />
          </>
        ) : (
          <form noValidate onSubmit={submit} className="flex flex-col gap-4">
            <AlertDialogHeader>
              <AlertDialogTitle>Generate new recovery codes?</AlertDialogTitle>
              <AlertDialogDescription>
                Zeni makes 8 new codes and all your old codes stop working, used or not. Enter your master password
                to continue.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <TextField
              ref={input}
              name="masterPassword"
              label="Master password"
              type="password"
              autoComplete="current-password"
              announce
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              error={emptyError ? "Enter your master password." : wrongPassword ? mutation.error?.message : undefined}
            />
            {mutation.isError && !wrongPassword && (
              <CommandErrorAlert title="Couldn't generate recovery codes" error={mutation.error} />
            )}
            <AlertDialogFooter>
              <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
              <Button type="submit" aria-disabled={mutation.isPending}>
                {mutation.isPending ? "Generating…" : "Generate codes"}
              </Button>
            </AlertDialogFooter>
          </form>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
