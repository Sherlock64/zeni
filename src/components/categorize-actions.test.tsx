import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { CategorizeActions } from "@/components/categorize-actions";
import type { JobStatus } from "@/types/bindings/JobStatus";
import type { OllamaSettings } from "@/types/bindings/OllamaSettings";
import type { OllamaStatus } from "@/types/bindings/OllamaStatus";
import { backend, deferred, renderWithClient, settle } from "@/test-setup";

window.scrollTo = () => {};

const settings: OllamaSettings = { port: 11434, baseModel: "phi4-mini", autoCategorize: true, examplesPerCategory: 5, allowOverWindow: false, receiptModel: null };
const reachable: OllamaStatus = { reachable: true, version: "0.12.6", installed: [{ name: "phi4-mini", sizeBytes: 1 }], recommended: [], receiptRecommended: [] };
const idle: JobStatus = { running: null, last: null, waiting: null };
const started: JobStatus = { running: { kind: "categorizeNow", label: "Categorize now", done: 0, total: 42 }, last: null, waiting: null };

beforeEach(() => backend.set("ollama_settings", settings).set("ollama_status", reachable).set("job_status", idle));
const runningKind = () => (backend.get("job_status") as JobStatus).running?.kind;

function renderActions() {
  const rootRoute = createRootRoute({ component: CategorizeActions });
  const routeTree = rootRoute.addChildren([createRoute({ getParentRoute: () => rootRoute, path: "/settings" })]);
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/"] }) });
  renderWithClient(<RouterProvider router={router} />);
}

const button = (name: string) => screen.getByRole("button", { name });
const disabled = (name: string) => button(name).getAttribute("aria-disabled");
const description = (element: HTMLElement) =>
  document.getElementById(element.getAttribute("aria-describedby") ?? "")?.textContent;
const ready = () => waitFor(() => expect(disabled("Categorize now")).toBe("false"));

test("Categorize now starts an uncategorized run once while busy", async () => {
  const answer = deferred<JobStatus>();
  backend.on("start_categorize", (request: { scope: string }) => {
    backend.set("job_status", started);
    return request.scope === "uncategorized" ? answer.promise : null;
  });
  renderActions();
  await ready();

  fireEvent.click(button("Categorize now"));
  await waitFor(() => expect(disabled("Categorize now")).toBe("true"));
  fireEvent.click(button("Categorize now"));
  fireEvent.click(button("Recategorize all"));
  expect(screen.queryByRole("alertdialog")).toBeNull();

  answer.resolve(started);
  expect(await screen.findByText("Categorizing…")).toBeTruthy();
  expect(description(button("Recategorize all"))).toBe("Categorizing…");
});

test("Recategorize all asks first, and Cancel starts nothing and returns focus", async () => {
  renderActions();
  await ready();

  fireEvent.click(button("Recategorize all"));
  await screen.findByRole("alertdialog", { name: "Recategorize all?" });
  expect(screen.getByText(/^Rows you set yourself or that a nickname sets stay as they are\./).textContent).toContain(
    "Model answers you already reviewed are replaced and need reviewing again.",
  );
  expect(document.activeElement).toBe(button("Cancel"));
  fireEvent.click(button("Cancel"));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(runningKind()).toBeUndefined();
  expect(button("Recategorize all")).toBe(document.activeElement);

  fireEvent.click(button("Recategorize all"));
  await screen.findByRole("alertdialog");
  fireEvent.click(button("Recategorize all"));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(runningKind()).toBe("recategorizeAll");
  await waitFor(() => expect(button("Recategorize all")).toBe(document.activeElement));
});

test.each([
  ["Ollama is unreachable", () => backend.set("ollama_status", { ...reachable, reachable: false }), "Start Ollama to categorize."],
  ["no model is picked", () => backend.set("ollama_settings", { ...settings, baseModel: null }), "Pick a model in Settings to categorize."],
  [
    "another job runs",
    () => backend.set("job_status", { running: { kind: "download", label: "Download qwen2.5:3b", done: 1, total: 2 }, last: null }),
    "Downloading qwen2.5:3b…",
  ],
  [
    "a build runs",
    () => backend.set("job_status", { running: { kind: "build", label: "Build zeni-3", done: 0, total: 0 }, last: null }),
    "Building zeni-3…",
  ],
])("the buttons are disabled with the reason when %s", async (_, arrange, reason) => {
  arrange();
  renderActions();

  await waitFor(() => expect(description(button("Categorize now"))).toBe(reason));
  for (const name of ["Categorize now", "Recategorize all"]) {
    expect(disabled(name)).toBe("true");
    expect(description(button(name))).toBe(reason);
    fireEvent.click(button(name));
  }
  expect(screen.queryByRole("alertdialog")).toBeNull();
  await settle();
  expect(runningKind()).not.toBe("categorizeNow");
});

test("offers Settings when Ollama is unreachable", async () => {
  backend.set("ollama_status", { ...reachable, reachable: false });
  renderActions();

  const link = await screen.findByRole("link", { name: "Set it up in Settings." });
  expect(link.getAttribute("href")).toBe("/settings?tab=ai&setting=ollama");
});

test("links Settings when no model is picked", async () => {
  backend.set("ollama_settings", { ...settings, baseModel: null });
  renderActions();

  const link = await screen.findByRole("link", { name: "Settings" });
  expect(link.getAttribute("href")).toBe("/settings?tab=ai&setting=ollama");
});

test("renders nothing until Ollama's status first answers", async () => {
  const status = deferred<OllamaStatus>();
  backend.on("ollama_status", () => status.promise);
  renderActions();

  await settle();
  expect(screen.queryByRole("button")).toBeNull();
  status.resolve(reachable);
  await ready();
});

test("Try again refetches Ollama's status once while busy, then focuses Categorize now", async () => {
  backend.failOnce("ollama_status", { kind: "Ollama", message: "Ollama isn't running." });
  renderActions();
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(screen.getByText("Couldn't check Ollama")).toBeTruthy();

  const status = deferred<OllamaStatus>();
  backend.on("ollama_status", () => status.promise);
  retry.focus();
  fireEvent.click(retry);
  await waitFor(() => expect(retry.getAttribute("aria-disabled")).toBe("true"));
  expect(retry.textContent).toBe("Trying again…");
  fireEvent.click(retry);
  expect(retry.textContent).toBe("Trying again…");

  status.resolve(reachable);
  await waitFor(() => expect(screen.queryByRole("button", { name: "Try again" })).toBeNull());
  expect(screen.queryByText("Couldn't check Ollama")).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(button("Categorize now")));
});

test("keeps Try again focused when the retry fails again", async () => {
  backend.fail("ollama_status", { kind: "Ollama", message: "Ollama isn't running." });
  renderActions();
  const retry = await screen.findByRole("button", { name: "Try again" });

  retry.focus();
  fireEvent.click(retry);
  await waitFor(() => expect(retry.textContent).toBe("Trying again…"));
  await waitFor(() => expect(retry.getAttribute("aria-disabled")).toBe("false"));
  expect(screen.getByRole("button", { name: "Try again" })).toBe(retry);
  expect(retry.textContent).toBe("Try again");
  expect(document.activeElement).toBe(retry);
  expect(screen.getByText("Couldn't check Ollama")).toBeTruthy();
});

test("shows the error when starting fails", async () => {
  backend.fail("start_categorize", { kind: "Ollama", message: "Pick a model in Settings first." });
  renderActions();
  await ready();

  fireEvent.click(button("Categorize now"));
  expect(await screen.findByText("Couldn't start categorizing")).toBeTruthy();
  expect(screen.getByText("Pick a model in Settings first.")).toBeTruthy();
  expect(screen.getByText("Pick a base model in Settings → Ollama.")).toBeTruthy();
});

test("shows the Busy next step when another job got there first", async () => {
  backend.fail("start_categorize", { kind: "Busy", message: "Categorize now is running. Wait for it to finish or cancel it." });
  renderActions();
  await ready();

  fireEvent.click(button("Categorize now"));
  expect(await screen.findByText("Wait for it to finish, or cancel it from the banner.")).toBeTruthy();
});

test.each([
  ["Ollama's status", "ollama_status", "Couldn't check Ollama"],
  ["the Ollama settings", "ollama_settings", "Couldn't load Ollama settings"],
  ["the job status", "job_status", "Couldn't check for a running job"],
])("shows the error when %s fails to load and keeps the buttons disabled", async (_, command, title) => {
  backend.fail(command, { kind: "NotFound", message: "Something broke." });
  renderActions();

  expect(await screen.findByText(title)).toBeTruthy();
  expect(disabled("Categorize now")).toBe("true");
  fireEvent.click(button("Categorize now"));
  await settle();
  expect(screen.queryByText("Categorizing…")).toBeNull();
});

test("joins the page toolbar: its buttons sit directly in the toolbar, and the reason spans the row", async () => {
  backend.set("ollama_status", { ...reachable, reachable: false });
  const rootRoute = createRootRoute({
    component: () => (
      <div data-testid="bar" className="flex flex-wrap">
        <CategorizeActions />
      </div>
    ),
  });
  const routeTree = rootRoute.addChildren([createRoute({ getParentRoute: () => rootRoute, path: "/settings" })]);
  const router = createMemoryHistory({ initialEntries: ["/"] });
  renderWithClient(<RouterProvider router={createRouter({ routeTree, history: router })} />);
  await waitFor(() => expect(screen.getByText("Start Ollama to categorize.")).toBeTruthy());
  const bar = screen.getByTestId("bar");
  expect(button("Categorize now").parentElement).toBe(bar);
  expect(button("Recategorize all").parentElement).toBe(bar);
  expect(screen.getByText("Start Ollama to categorize.").closest("p")!.classList.contains("basis-full")).toBe(true);
});
