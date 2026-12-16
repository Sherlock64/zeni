import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { OllamaCard } from "@/components/ollama-card";
import type { JobStatus } from "@/types/bindings/JobStatus";
import type { OllamaSettings } from "@/types/bindings/OllamaSettings";
import type { OllamaStatus } from "@/types/bindings/OllamaStatus";
import { backend, deferred, never, renderWithClient, settle } from "@/test-setup";

vi.mock("@/components/auto-categorize-switch", () => ({ AutoCategorizeSwitch: () => <span>auto-categorize switch</span> }));
vi.mock("@/components/model-builds-section", () => ({ ModelBuildsSection: () => null }));

const settings: OllamaSettings = { port: 11434, baseModel: "phi4-mini", autoCategorize: true, examplesPerCategory: 5, allowOverWindow: false, receiptModel: null };
const recommended = [
  { name: "phi4-mini", sizeBytes: 2491876774, note: "Best pick.", installed: true },
  { name: "qwen2.5:3b", sizeBytes: 1929912432, note: "Smallest download.", installed: false },
];
const receiptRecommended = [
  { name: "qwen3.5:4b", sizeBytes: 3400000000, note: "Default pick.", installed: false },
  { name: "qwen3-vl:4b-instruct", sizeBytes: 3300000000, note: "Alternative reader.", installed: false },
  { name: "ministral-3:3b", sizeBytes: 3000000000, note: "Smallest download.", installed: false },
];
const reachable: OllamaStatus = {
  reachable: true,
  version: "0.12.6",
  installed: [
    { name: "phi4-mini:latest", sizeBytes: 2491876774 },
    { name: "zeni-2:latest", sizeBytes: 2491877102 },
  ],
  recommended,
  receiptRecommended,
};
const unreachable: OllamaStatus = {
  reachable: false,
  version: null,
  installed: [],
  recommended: recommended.map((m) => ({ ...m, installed: false })),
  receiptRecommended: receiptRecommended.map((m) => ({ ...m, installed: false })),
};
const idle: JobStatus = { running: null, last: null, waiting: null };
const downloading: JobStatus = { running: { kind: "download", label: "Download qwen2.5:3b", done: 500_000_000, total: 1929912432 }, last: null, waiting: null };
const finished = (outcome: Partial<NonNullable<JobStatus["last"]>>): JobStatus => ({
  running: null,
  last: { kind: "download", label: "Download qwen2.5:3b", cancelled: false, error: null, summary: null, ...outcome },
  waiting: null,
});
const ollamaError = { kind: "Ollama", message: "Ollama said: pull model manifest: file does not exist" } as const;

beforeEach(() => backend.set("ollama_settings", settings).set("ollama_status", reachable).set("job_status", idle));
const renderCard = () => renderWithClient(<OllamaCard />);
const newerOllama = () => backend.set("ollama_status", { ...reachable, version: "0.13.0" });

test("shows loading states for the settings and the status", async () => {
  backend.on("ollama_settings", never).on("ollama_status", never);
  renderCard();
  expect(screen.getByRole("status", { name: "Loading Ollama settings…" })).toBeTruthy();
  expect(screen.getByRole("status", { name: "Checking Ollama…" })).toBeTruthy();
});

test("shows a reachable Ollama with its version, the picked model and the recommended models", async () => {
  renderCard();
  expect(await screen.findByText("Ollama 0.12.6 is running.")).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "Base model" }).textContent).toBe("phi4-mini:latest");
  const list = within(screen.getByRole("region", { name: "Recommended models" }));
  expect(list.getByText("2.5 GB")).toBeTruthy();
  expect(list.getByText("1.9 GB")).toBeTruthy();
  expect(list.getByText("Best pick.")).toBeTruthy();
  expect(list.getAllByText("Installed")).toHaveLength(1);
  expect(list.getByRole("button", { name: "Download qwen2.5:3b" })).toBeTruthy();
  expect(list.queryByRole("button", { name: "Download phi4-mini" })).toBeNull();
  expect(screen.queryByText(/ollama pull/)).toBeNull();
});

test("explains what to do when Ollama is unreachable and copies the pull command", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  backend.set("ollama_status", unreachable);
  renderCard();
  expect(await screen.findByText("Ollama isn't reachable on port 11434.")).toBeTruthy();
  expect(screen.getByText(/Install Ollama from ollama.com/)).toBeTruthy();
  expect(screen.getByText("ollama pull phi4-mini")).toBeTruthy();
  expect(screen.queryByRole("combobox", { name: "Base model" })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Download / })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Copy" }));
  expect(await screen.findByText("Copied")).toBeTruthy();
  expect(writeText).toHaveBeenCalledWith("ollama pull phi4-mini");
});

test("checks Ollama again once while busy and shows the new status", async () => {
  backend.set("ollama_status", unreachable);
  renderCard();
  await screen.findByText("Ollama isn't reachable on port 11434.");
  const checked = deferred<OllamaStatus>();
  backend.on("ollama_status", () => checked.promise);
  const button = screen.getByRole("button", { name: "Check again" });
  fireEvent.click(button);
  await waitFor(() => expect(button.textContent).toBe("Checking…"));
  expect(button.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(button);
  expect(button.textContent).toBe("Checking…");
  checked.resolve(reachable);
  expect(await screen.findByText("Ollama 0.12.6 is running.")).toBeTruthy();
  expect(button.textContent).toBe("Check again");
});

test("checks again from the status error alert, announces a repeat failure, then moves focus to the heading", async () => {
  const error = { kind: "Invoke", message: "not running in Tauri" } as const;
  backend.fail("ollama_status", error);
  renderCard();
  const firstAlert = await screen.findByRole("alert");
  expect(within(firstAlert).getByText("Couldn't check Ollama")).toBeTruthy();

  const button = screen.getByRole("button", { name: "Check again" });
  button.focus();
  fireEvent.click(button);
  await waitFor(() => expect(screen.getByRole("alert")).not.toBe(firstAlert));
  expect(screen.getByRole("button", { name: "Check again" })).toBe(button);

  backend.set("ollama_status", reachable);
  fireEvent.click(button);
  expect(await screen.findByText("Ollama 0.12.6 is running.")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Ollama" }));
});

test("announces the status again when a repeat check has the same result", async () => {
  renderCard();
  const status = await screen.findByText("Ollama 0.12.6 is running.");
  expect(status.getAttribute("role")).toBe("status");
  const release = backend.hold("ollama_status");
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  await waitFor(() => expect(status.textContent).toBe("Checking Ollama…"));
  release();
  await waitFor(() => expect(status.textContent).toBe("Ollama 0.12.6 is running."));
});

test("moves focus to Check again under the error alert when a check from a success card fails", async () => {
  renderCard();
  await screen.findByText("Ollama 0.12.6 is running.");
  backend.fail("ollama_status", { kind: "Invoke", message: "not running in Tauri" });
  const button = screen.getByRole("button", { name: "Check again" });
  button.focus();
  fireEvent.click(button);
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't check Ollama")).toBeTruthy();
  const retry = screen.getByRole("button", { name: "Check again" });
  await waitFor(() => expect(document.activeElement).toBe(retry));
  expect(retry).not.toBe(button);
});

test("says how to copy by hand when the clipboard fails", async () => {
  Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) }, configurable: true });
  backend.set("ollama_status", unreachable);
  renderCard();
  fireEvent.click(await screen.findByRole("button", { name: "Copy" }));
  expect(await screen.findByText("Couldn't copy. Select the command and copy it by hand.")).toBeTruthy();
});

test("explains what to do when Ollama has no models", async () => {
  backend.set("ollama_status", { ...unreachable, reachable: true, version: "0.12.6" });
  renderCard();
  expect(await screen.findByText(/Ollama has no models yet/)).toBeTruthy();
  expect(screen.getByText("ollama pull phi4-mini")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Download phi4-mini" })).toBeTruthy();
});

test("rejects a port out of range without saving", async () => {
  renderCard();
  const field = await screen.findByLabelText("Port");
  fireEvent.change(field, { target: { value: "70000" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Enter a port from 1 to 65535.");
  await settle();
  expect((backend.get("ollama_settings") as OllamaSettings).port).toBe(11434);
});

test("saves the port once while busy, then says Saved and refreshes the status", async () => {
  const release = backend.hold("set_ollama_port");
  renderCard();
  fireEvent.change(await screen.findByLabelText("Port"), { target: { value: "11500" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  const busy = await screen.findByRole("button", { name: "Saving…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(busy);
  expect(screen.getByRole("button", { name: "Saving…" })).toBe(busy);

  newerOllama();
  release();
  expect(await screen.findByText("Saved.")).toBeTruthy();
  expect((backend.get("ollama_settings") as OllamaSettings).port).toBe(11500);
  expect(await screen.findByText("Ollama 0.13.0 is running.")).toBeTruthy();
});

test("shows a backend port Validation error under the field", async () => {
  backend.fail("set_ollama_port", { kind: "Validation", message: "Enter a port from 1 to 65535." });
  renderCard();
  fireEvent.change(await screen.findByLabelText("Port"), { target: { value: "11500" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Enter a port from 1 to 65535.");
});

test("shows any other port save error in an alert", async () => {
  backend.fail("set_ollama_port", { kind: "Database", message: "database is locked" });
  renderCard();
  fireEvent.click(await screen.findByRole("button", { name: "Save" }));
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't save the port")).toBeTruthy();
  expect(within(alert).getByText("database is locked")).toBeTruthy();
});

function pickModel(name: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Base model" }), { key: "Enter" });
  fireEvent.keyDown(screen.getByRole("option", { name }), { key: "Enter" });
}

test("saves a picked base model and says Saved", async () => {
  renderCard();
  await screen.findByText("Ollama 0.12.6 is running.");
  pickModel("zeni-2:latest");
  expect(await screen.findByText("Saved.")).toBeTruthy();
  expect((backend.get("ollama_settings") as OllamaSettings).baseModel).toBe("zeni-2:latest");
  expect(screen.getByRole("combobox", { name: "Base model" }).textContent).toBe("zeni-2:latest");
});

test("shows a base model save error in an alert", async () => {
  backend.fail("set_base_model", { kind: "Validation", message: "That model isn't installed." });
  renderCard();
  await screen.findByText("Ollama 0.12.6 is running.");
  pickModel("zeni-2:latest");
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't save the base model")).toBeTruthy();
  expect(within(alert).getByText("That model isn't installed.")).toBeTruthy();
});

test("asks before downloading, then shows progress, cancels once while busy and reports the outcome", async () => {
  backend.set("start_model_download", downloading);
  const cancelled = deferred<null>();
  backend.on("cancel_job", () => cancelled.promise);
  renderCard();
  fireEvent.click(await screen.findByRole("button", { name: "Download qwen2.5:3b" }));
  const dialog = await screen.findByRole("alertdialog", { name: "Download qwen2.5:3b (1.9 GB)?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Download" }));

  const bar = await screen.findByRole("progressbar", { name: "Downloading qwen2.5:3b (0.5 GB of 1.9 GB)" });
  expect(bar.getAttribute("aria-valuenow")).toBe("25");
  expect(screen.queryByText("Downloading qwen2.5:3b…")).toBeNull();
  expect(screen.getByRole("button", { name: "Download qwen2.5:3b" }).getAttribute("aria-describedby")).toBe(
    screen.getByText(/^Downloading qwen2.5:3b/).id,
  );

  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  const busy = await screen.findByRole("button", { name: "Cancelling…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(busy);
  expect(screen.getByRole("button", { name: "Cancelling…" })).toBe(busy);

  backend.set("job_status", finished({ cancelled: true }));
  newerOllama();
  cancelled.resolve(null);
  expect(await screen.findByText("Cancelled the download of qwen2.5:3b.")).toBeTruthy();
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(await screen.findByText("Ollama 0.13.0 is running.")).toBeTruthy();
});

test("returns focus to the Download button when the confirm is cancelled", async () => {
  renderCard();
  const button = await screen.findByRole("button", { name: "Download qwen2.5:3b" });
  fireEvent.click(button);
  const dialog = await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(document.activeElement).toBe(button);
  await settle();
  expect(screen.queryByRole("progressbar")).toBeNull();
});

test("shows the progress again when mounted mid-download, then the finished message", async () => {
  backend.set("job_status", downloading);
  renderCard();
  expect(await screen.findByRole("progressbar")).toBeTruthy();
  backend
    .set("job_status", finished({}))
    .set("ollama_status", { ...reachable, installed: [...reachable.installed, { name: "qwen2.5:3b", sizeBytes: 1929912432 }] })
    .set("ollama_settings", { ...settings, baseModel: "qwen2.5:3b" });
  expect(await screen.findByText("Downloaded qwen2.5:3b. It's now your base model.", {}, { timeout: 2000 })).toBeTruthy();
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Base model" }).textContent).toBe("qwen2.5:3b"));
});

test("doesn't show an old download outcome it didn't see running", async () => {
  backend.set("job_status", finished({}));
  renderCard();
  await screen.findByText("Ollama 0.12.6 is running.");
  expect(screen.queryByText(/Downloaded/)).toBeNull();
});

test("shows a failed download's Ollama message in an alert", async () => {
  backend.set("job_status", downloading);
  renderCard();
  await screen.findByRole("progressbar");
  backend.set("job_status", finished({ error: ollamaError.message }));
  const alert = await screen.findByRole("alert", {}, { timeout: 2000 });
  expect(within(alert).getByText("Couldn't download qwen2.5:3b")).toBeTruthy();
  expect(within(alert).getByText(ollamaError.message)).toBeTruthy();
});

test("shows a download start error in an alert", async () => {
  backend.fail("start_model_download", ollamaError);
  renderCard();
  fireEvent.click(await screen.findByRole("button", { name: "Download qwen2.5:3b" }));
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Download" }));
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't start the download")).toBeTruthy();
  expect(within(alert).getByText(ollamaError.message)).toBeTruthy();
});

test("shows a cancel error in an alert", async () => {
  backend.set("job_status", downloading);
  backend.fail("cancel_job", { kind: "Invoke", message: "not running in Tauri" });
  renderCard();
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't cancel the download")).toBeTruthy();
});

test("disables Download while another job runs and names it", async () => {
  backend.set("job_status", { running: { kind: "categorizeNow", label: "Categorize now", done: 3, total: 40 }, last: null });
  renderCard();
  expect(await screen.findByText("Categorizing…")).toBeTruthy();
  const button = screen.getByRole("button", { name: "Download qwen2.5:3b" });
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(button.getAttribute("aria-describedby")).toBeTruthy();
  fireEvent.click(button);
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.queryByRole("progressbar")).toBeNull();
});

test.each([
  ["settings", "ollama_settings", "Couldn't load Ollama settings"],
  ["status", "ollama_status", "Couldn't check Ollama"],
  ["job status", "job_status", "Couldn't check for a running download"],
])("shows a %s load error in an alert", async (_name, command, title) => {
  backend.fail(command, { kind: "Invoke", message: "not running in Tauri" });
  renderCard();
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText(title)).toBeTruthy();
  expect(within(alert).getByText("not running in Tauri")).toBeTruthy();
});

function groupOf(element: HTMLElement, other: HTMLElement) {
  let group = element;
  while (!group.contains(other)) group = group.parentElement!;
  return group;
}

test("groups the port and status apart from the base model and switch, both above the recommended models", async () => {
  renderCard();
  const status = await screen.findByText("Ollama 0.12.6 is running.");
  const port = screen.getByLabelText("Port");
  const checkAgain = screen.getByRole("button", { name: "Check again" });
  const model = screen.getByRole("combobox", { name: "Base model" });
  const autoSwitch = screen.getByText("auto-categorize switch");
  const left = groupOf(port, checkAgain);
  const right = groupOf(model, autoSwitch);
  expect(left.contains(status)).toBe(true);
  expect(left.contains(screen.getByRole("button", { name: "Save" }))).toBe(true);
  expect(left.contains(model)).toBe(false);
  expect(right.contains(port)).toBe(false);
  const recommendedModels = screen.getByRole("region", { name: "Recommended models" });
  expect(right.contains(recommendedModels)).toBe(false);
  expect(left.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(right.compareDocumentPosition(recommendedModels) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("the port has an info icon for the local-only note and keeps the default port inline", async () => {
  renderCard();
  const field = await screen.findByLabelText("Port");
  const icon = screen.getByRole("button", { name: "About Port" });
  const infoId = field.getAttribute("aria-describedby")!.split(" ").find((id) => id.endsWith("-info"))!;
  expect(document.getElementById(infoId)?.textContent).toBe("Zeni only talks to Ollama on this computer.");
  expect(icon.closest("[hidden]")).toBeNull();
  expect(screen.getByText("Default port: 11434.").closest("[hidden]")).toBeNull();
});

test("a picker saves the receipt model and the list downloads one", async () => {
  backend.set("ollama_status", { ...reachable, installed: [...reachable.installed, { name: "qwen3.5:4b", sizeBytes: 3400000000 }] });
  backend.set("start_model_download", { running: { kind: "download", label: "Download ministral-3:3b", done: 0, total: 3000000000 }, last: null, waiting: null });
  renderCard();
  await screen.findByText("Ollama 0.12.6 is running.");
  const picker = await screen.findByRole("combobox", { name: "Receipt model" });
  expect(picker.textContent).not.toContain("qwen3.5:4b");
  fireEvent.click(picker);
  fireEvent.keyDown(screen.getByRole("option", { name: "qwen3.5:4b" }), { key: "Enter" });
  await waitFor(() => expect((backend.get("ollama_settings") as OllamaSettings).receiptModel).toBe("qwen3.5:4b"));
  expect((backend.get("ollama_settings") as OllamaSettings).baseModel).toBe("phi4-mini");
  expect(screen.getByRole("combobox", { name: "Base model" }).textContent).toBe("phi4-mini:latest");

  const list = within(screen.getByRole("region", { name: "Recommended receipt models" }));
  expect(list.getByText("qwen3.5:4b")).toBeTruthy();
  expect(list.getByText("qwen3-vl:4b-instruct")).toBeTruthy();
  expect(list.getByText("ministral-3:3b")).toBeTruthy();
  fireEvent.click(list.getByRole("button", { name: "Download ministral-3:3b" }));
  const dialog = await screen.findByRole("alertdialog", { name: "Download ministral-3:3b (3.0 GB)?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Download" }));
  expect(await screen.findByRole("progressbar", { name: "Downloading ministral-3:3b (0.0 GB of 3.0 GB)" })).toBeTruthy();
});
