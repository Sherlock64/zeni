import { type QueryClient, useQuery } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { CategorizeBanner } from "@/components/categorize-banner";
import { listBuilds, unreviewedCount } from "@/lib/commands";
import { BUILDS_KEY, invalidate, UNREVIEWED_COUNT_KEY } from "@/lib/query-keys";
import { backend, deferred, renderWithClient, settle } from "@/test-setup";
import type { JobOutcome } from "@/types/bindings/JobOutcome";
import type { JobStatus } from "@/types/bindings/JobStatus";
import type { ModelBuild } from "@/types/bindings/ModelBuild";

const running = (done: number, total = 42): JobStatus => ({
  running: { kind: "categorizeNow", label: "Categorize now", done, total },
  last: null,
  waiting: null,
});
const finished = (outcome: Partial<JobOutcome> = {}): JobStatus => ({
  running: null,
  last: {
    kind: "categorizeNow",
    label: "Categorize now",
    cancelled: false,
    error: null,
    summary: { categorized: 38, couldntCategorize: 3, notReached: 1 },
    ...outcome,
  },
  waiting: null,
});

function Views() {
  const unreviewed = useQuery({ queryKey: UNREVIEWED_COUNT_KEY, queryFn: unreviewedCount });
  const builds = useQuery({ queryKey: BUILDS_KEY, queryFn: listBuilds });
  return (
    <>
      <output aria-label="Unreviewed">{unreviewed.data}</output>
      <output aria-label="Builds">{builds.data?.length}</output>
    </>
  );
}
const view = (name: string) => screen.getByRole("status", { name }).textContent;

function renderBanner() {
  const { client } = renderWithClient(
    <main>
      <h1 tabIndex={-1}>Transactions</h1>
      <CategorizeBanner />
      <Views />
    </main>,
  );
  return client;
}

const button = (name: string) => screen.getByRole("button", { name });
const status = () => screen.getAllByRole("status").find((element) => !element.hasAttribute("aria-label"))!.textContent;
const visibleText = { ignore: "[role=status]" };
const poll = (client: QueryClient, next: JobStatus) => {
  backend.set("job_status", next);
  return act(() => invalidate(client, "job"));
};

test("shows progress outside the live region, announces it coarsely, then the summary, and refreshes the data", async () => {
  backend.set("job_status", running(0)).set("unreviewed_count", 3).set("list_builds", []);
  const client = renderBanner();

  const label = await screen.findByText("Categorizing 0 of 42");
  expect(screen.getAllByRole("status").some((element) => element.contains(label))).toBe(false);
  await waitFor(() => expect(view("Unreviewed")).toBe("3"));
  backend.set("unreviewed_count", 41).set("list_builds", [{} as ModelBuild]);
  expect(status()).toBe("Categorizing…");

  await poll(client, running(18));
  expect((await screen.findByRole("progressbar", { name: "Categorizing 18 of 42" })).getAttribute("aria-valuenow")).toBe("42");
  expect(status()).toBe("Categorizing… 25% done.");
  await poll(client, running(20));
  expect(await screen.findByText("Categorizing 20 of 42")).toBeTruthy();
  expect(status()).toBe("Categorizing… 25% done.");

  await poll(client, finished());
  const summary = "Categorized 38. Couldn't categorize 3. Not reached 1.";
  expect(await screen.findByText(summary, visibleText)).toBeTruthy();
  expect(status()).toBe(summary);
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.getByRole("link", { name: "Review them" }).getAttribute("href")).toBe("#/review");
  await waitFor(() => expect(view("Unreviewed")).toBe("41"));
  expect(view("Builds")).toBe("0");
});

test("offers no review link when nothing was categorized", async () => {
  backend.set("job_status", finished({ summary: { categorized: 0, couldntCategorize: 2, notReached: 0 } }));
  renderBanner();

  expect(await screen.findByText("Categorized 0. Couldn't categorize 2. Not reached 0.", visibleText)).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
});

test("shows a running build with an animated bar and Cancel, then that it was built, and refreshes the builds", async () => {
  const build = { kind: "build", label: "Build zeni-3" } as const;
  backend.set("job_status", { running: { ...build, done: 0, total: 0 }, last: null }).set("unreviewed_count", 3).set("list_builds", []);
  const client = renderBanner();
  await waitFor(() => expect(view("Builds")).toBe("0"));
  backend.set("unreviewed_count", 41).set("list_builds", [{} as ModelBuild]);

  const bar = await screen.findByRole("progressbar", { name: "Building zeni-3…" });
  expect(bar.className).toContain("animate-pulse");
  expect(bar.hasAttribute("aria-valuenow")).toBe(false);
  expect(button("Cancel")).toBeTruthy();
  expect(status()).toBe("Building zeni-3…");

  await poll(client, { running: null, last: { ...build, cancelled: false, error: null, summary: null }, waiting: null });
  expect(await screen.findByText("Built zeni-3.", visibleText)).toBeTruthy();
  expect(status()).toBe("Built zeni-3.");
  expect(button("Dismiss")).toBeTruthy();
  await waitFor(() => expect(view("Builds")).toBe("1"));
  expect(view("Unreviewed")).toBe("3");
});

test("a counted run's bar doesn't pulse", async () => {
  backend.set("job_status", running(5));
  renderBanner();

  expect((await screen.findByRole("progressbar")).className).not.toContain("animate-pulse");
});

test.each([
  [{ cancelled: true, error: null }, "The build of zeni-3 was cancelled.", "The build of zeni-3 was cancelled."],
  [
    { cancelled: false, error: "Ollama said: model not found" },
    "The build of zeni-3 stopped.",
    "The build of zeni-3 stopped. Ollama said: model not found",
  ],
])("shows a build that didn't finish", async (outcome, text, announced) => {
  backend.set("job_status", { running: null, last: { kind: "build", label: "Build zeni-3", summary: null, ...outcome } });
  renderBanner();

  expect(await screen.findByText(text, visibleText)).toBeTruthy();
  expect(status()).toBe(announced);
  expect(screen.queryByText(/^Built/)).toBeNull();
});

test("Cancel cancels the run once while busy, then moves focus to the heading", async () => {
  const cancelled = deferred<null>();
  backend.set("job_status", running(5));
  backend.on("cancel_job", () => cancelled.promise);
  renderBanner();

  const cancel = await screen.findByRole("button", { name: "Cancel" });
  cancel.focus();
  fireEvent.click(cancel);
  const busy = await screen.findByRole("button", { name: "Cancelling…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(busy);
  expect(screen.getByRole("button", { name: "Cancelling…" })).toBe(busy);

  backend.set("job_status", finished({ cancelled: true }));
  cancelled.resolve(null);
  expect(await screen.findByText("Categorizing was cancelled.", visibleText)).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Transactions" })));
});

test("lists a stopped run's error in the summary after the counts, with no alert, and announces it", async () => {
  const error = "Ollama isn't running on port 11434. Start it with `ollama serve`.";
  backend.set("job_status", finished({ error, summary: { categorized: 11, couldntCategorize: 1, notReached: 30 } }));
  renderBanner();

  const first = await screen.findByText("Categorizing stopped after 12 rows.", visibleText);
  expect([...first.parentElement!.children].map((line) => line.textContent)).toEqual([
    "Categorizing stopped after 12 rows.",
    "Categorized 11. Couldn't categorize 1. Not reached 30.",
    error,
  ]);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(status()).toBe(`Categorizing stopped after 12 rows. Categorized 11. Couldn't categorize 1. Not reached 30. ${error}`);
});

const TIMEOUT = "Ollama didn't answer within 2 minutes. Restart Ollama and try again.";
const build = { id: 7, name: "zeni-7", baseModel: "phi4-mini", createdAt: "2026-11-01 10:00:00", outOfDate: false };
const settings = { port: 11434, baseModel: "phi4-mini", autoCategorize: true, examplesPerCategory: 5, allowOverWindow: false };

describe("a run stopped by a request timeout", () => {
  test.each([
    ["the active build is larger than the window", { exampleCount: 40, active: true }, false, true],
    ["the active build fits", { exampleCount: 10, active: true }, false, false],
    ["the override is on", { exampleCount: 40, active: true }, true, false],
    ["only an inactive build is larger", { exampleCount: 40, active: false }, false, false],
  ])("shows the restart hint; the build hint only when %s", async (_, builds, allowOverWindow, hinted) => {
    backend.set("job_status", finished({ error: TIMEOUT, summary: { categorized: 2, couldntCategorize: 0, notReached: 4 } }));
    backend.set("list_builds", [{ ...build, ...builds }]);
    backend.set("ollama_settings", { ...settings, allowOverWindow });
    backend.set("build_preview", { windowTokens: 4096, fit: 20, total: 40 });
    renderBanner();

    expect(await screen.findByText(TIMEOUT, visibleText)).toBeTruthy();
    expect(screen.getByText("Categorizing stopped after 2 rows.", visibleText)).toBeTruthy();
    const hint = "zeni-7 is larger than Ollama's window: Rebuild it in Settings.";
    if (hinted) {
      const line = await screen.findByText((_, el) => el?.tagName === "P" && el.textContent === hint, visibleText);
      expect(line.parentElement!.lastElementChild).toBe(line);
      expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("#/settings?tab=ai&setting=model-builds");
      expect(status()).toContain(hint);
    } else {
      await settle();
      expect(screen.queryByText(/larger than Ollama's window/, visibleText)).toBeNull();
    }
  });

  test("shows no build hint when the builds can't be read", async () => {
    backend.set("job_status", finished({ error: TIMEOUT }));
    backend.fail("list_builds", { kind: "Ollama", message: "Ollama said: boom" });
    backend.set("ollama_settings", settings);
    backend.fail("build_preview", { kind: "Ollama", message: "Ollama said: boom" });
    renderBanner();

    expect(await screen.findByText(TIMEOUT, visibleText)).toBeTruthy();
    await settle();
    expect(screen.queryByText(/larger than Ollama's window/, visibleText)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

test("Dismiss clears the summary once while busy, then moves focus to the heading", async () => {
  const cleared = deferred<null>();
  backend.set("job_status", finished());
  backend.on("clear_job_outcome", () => cleared.promise);
  renderBanner();

  const dismiss = await screen.findByRole("button", { name: "Dismiss" });
  dismiss.focus();
  fireEvent.click(dismiss);
  await waitFor(() => expect(button("Dismiss").getAttribute("aria-disabled")).toBe("true"));
  fireEvent.click(button("Dismiss"));
  expect(button("Dismiss").getAttribute("aria-disabled")).toBe("true");

  backend.set("job_status", { running: null, last: null });
  cleared.resolve(null);
  await waitFor(() => expect(screen.queryByText(/Categorized 38/)).toBeNull());
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Transactions" }));
  expect(status()).toBe("");
});

test("leaves focus alone when it is elsewhere as the summary goes", async () => {
  backend.set("job_status", finished());
  const client = renderBanner();
  await screen.findByRole("button", { name: "Dismiss" });
  const elsewhere = document.createElement("button");
  document.body.append(elsewhere);
  elsewhere.focus();

  await poll(client, { running: null, last: null, waiting: null });
  await waitFor(() => expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull());
  expect(document.activeElement).toBe(elsewhere);
  elsewhere.remove();
});

test.each([
  [{ running: { kind: "download", label: "Download qwen2.5:3b", done: 1, total: 2 }, last: null }],
  [{ running: null, last: { kind: "download", label: "Download qwen2.5:3b", cancelled: false, error: null, summary: null } }],
] as JobStatus[][])("shows nothing for downloads", async (job) => {
  backend.set("job_status", job);
  renderBanner();

  await settle();
  expect(screen.queryByRole("button")).toBeNull();
  expect(status()).toBe("");
});

const scan = { kind: "transferScan", label: "Scan for transfers" } as const;

test.each([
  ["running", { running: { ...scan, done: 500, total: 900 }, last: null, waiting: null }],
  ["finished", { running: null, last: { ...scan, cancelled: false, error: null, summary: null }, waiting: null }],
])("shows nothing for a %s transfer scan", async (_, job) => {
  backend.set("job_status", job);
  renderBanner();

  await settle();
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(status()).toBe("");
});

test.each([
  ["checking the job", () => backend.fail("job_status", { kind: "NotFound", message: "Broke." }), null, "Couldn't check the running job"],
  [
    "cancelling",
    () => {
      backend.set("job_status", running(5));
      backend.fail("cancel_job", { kind: "NotFound", message: "Broke." });
    },
    "Cancel",
    "Couldn't cancel the job",
  ],
  [
    "dismissing",
    () => {
      backend.set("job_status", finished());
      backend.fail("clear_job_outcome", { kind: "NotFound", message: "Broke." });
    },
    "Dismiss",
    "Couldn't dismiss the summary",
  ],
])("shows the error when %s fails", async (_, arrange, press, title) => {
  arrange();
  renderBanner();

  if (press) fireEvent.click(await screen.findByRole("button", { name: press }));
  expect(await screen.findByText(title)).toBeTruthy();
});
