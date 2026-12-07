import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { formatDate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { TRANSACTIONS_KEY } from "@/lib/query-keys";
import { TransfersPage } from "@/pages/transfers";
import { backend, renderWithClient, settle } from "@/test-setup";
import type { FakeTransfer, FakeTransferStatus } from "@/types/command";

let observers: { callback: IntersectionObserverCallback; targets: Set<Element> }[] = [];
beforeEach(() => {
  observers = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      targets = new Set<Element>();
      callback: IntersectionObserverCallback;
      constructor(callback: IntersectionObserverCallback) {
        this.callback = callback;
        observers.push(this);
      }
      observe(target: Element) {
        this.targets.add(target);
      }
      unobserve(target: Element) {
        this.targets.delete(target);
      }
      disconnect() {
        this.targets.clear();
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const scrollToEnd = () =>
  act(async () => {
    for (const observer of observers) {
      const entries = [...observer.targets].map((target) => ({ target, isIntersecting: true, intersectionRatio: 1 }) as IntersectionObserverEntry);
      if (entries.length) observer.callback(entries, observer as unknown as IntersectionObserver);
    }
  });

const day = (n: number) => new Date(Date.UTC(2026, 0, n)).toISOString().slice(0, 10);
const pair = (id: number, status: FakeTransferStatus, extra: Partial<FakeTransfer> = {}): FakeTransfer => ({
  id,
  status,
  outflowId: 1000 + id,
  inflowId: 2000 + id,
  amountCents: 10000 + id,
  from: { accountName: "Checking", postedDate: day(id), description: `OUT ${id}` },
  to: { accountName: "Savings", postedDate: day(id), description: `IN ${id}` },
  ...extra,
});
const many = (count: number, status: FakeTransferStatus) => Array.from({ length: count }, (_, i) => pair(i + 1, status));
const names = (verb: "Link" | "Unlink", p: FakeTransfer) =>
  `${verb} ${p.from.accountName} ${formatDate(p.from.postedDate)} to ${p.to.accountName} ${formatDate(p.to.postedDate)}`;
const button = (verb: "Link" | "Unlink", p: FakeTransfer) => screen.getByRole("button", { name: names(verb, p) });
const tab = (name: string, count: number) => screen.getByRole("tab", { name: new RegExp(`^${name}\\D*${count}\\D*$`) });
const openTab = async (name: string, count: number) => fireEvent.mouseDown(await waitFor(() => tab(name, count)), { button: 0 });
const seed = (...pairs: FakeTransfer[]) => backend.set("list_transfer_links", pairs);
const statusOf = (id: number) => (backend.get("list_transfer_links") as FakeTransfer[]).find((p) => p.id === id)!.status;
const bodyRows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);
const outflows = () => screen.queryAllByText(/^OUT \d+$/).map((element) => element.textContent);
const descending = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => `OUT ${from - i}`);

const renderPage = () =>
  renderWithClient(
    <TooltipProvider>
      <main>
        <TransfersPage />
      </main>
    </TooltipProvider>,
  ).client;

const scanning = (done: number) => ({ running: { kind: "transferScan", label: "Scan for transfers", done, total: 310 }, last: null, waiting: null });
const waiting = { running: { kind: "categorizeNow", label: "Categorize now", done: 3, total: 9 }, last: null, waiting: "transferScan" };
const scanned = { running: null, last: { kind: "transferScan", label: "Scan for transfers", cancelled: false, error: null, summary: null }, waiting: null };
const slowly = { timeout: 3000 };

test("an unfinished scan shows only its progress, then the tabs once it finishes", async () => {
  const start = vi.fn(() => backend.get("scan_answer"));
  backend.set("scan_answer", { finished: false }).on("start_transfer_scan", start).set("job_status", scanning(120));
  seed(pair(1, "suggested"));
  renderPage();

  expect(await screen.findByText("Scanning 120 of 310")).toBeTruthy();
  expect(screen.getByRole("progressbar")).toBeTruthy();
  expect(screen.queryByRole("tab")).toBeNull();
  expect(start).toHaveBeenCalled();

  backend.set("job_status", scanning(240));
  expect(await screen.findByText("Scanning 240 of 310", {}, slowly)).toBeTruthy();

  backend.set("scan_answer", { finished: true }).set("job_status", scanned);
  expect(await screen.findByRole("tab", { name: /^Suggested/ }, slowly)).toBeTruthy();
  expect(screen.queryByRole("progressbar")).toBeNull();
});

test("says it's waiting its turn while another job runs, then shows the scan's progress", async () => {
  backend.set("start_transfer_scan", { finished: false }).set("job_status", waiting);
  renderPage();

  expect(await screen.findByText("Waiting its turn")).toBeTruthy();
  expect(screen.getByRole("progressbar")).toBeTruthy();
  expect(screen.queryByText(/^Scanning/)).toBeNull();
  expect(screen.queryByRole("tab")).toBeNull();

  backend.set("job_status", scanning(5));
  expect(await screen.findByText("Scanning 5 of 310", {}, slowly)).toBeTruthy();
  expect(screen.queryByText("Waiting its turn")).toBeNull();
});

test("a finished scan opens on Suggested with a count on each tab and a card per pair", async () => {
  const suggestion = pair(2, "suggested");
  seed(suggestion, pair(1, "suggested", { outflowId: suggestion.outflowId }), pair(3, "linked"), pair(4, "dismissed"));
  renderPage();

  await waitFor(() => expect(tab("Suggested", 2).getAttribute("aria-selected")).toBe("true"));
  expect(tab("Linked", 1)).toBeTruthy();
  expect(tab("Unlinked", 0)).toBeTruthy();
  expect(tab("Dismissed", 1)).toBeTruthy();
  expect(await screen.findByText("OUT 2")).toBeTruthy();
  expect(outflows()).toEqual(["OUT 2", "OUT 1"]);
  expect(screen.getByText("IN 2")).toBeTruthy();
  expect(screen.getByText(formatCents(suggestion.amountCents))).toBeTruthy();
  expect(button("Link", suggestion)).toBeTruthy();
  expect(button("Unlink", suggestion)).toBeTruthy();
  expect(screen.queryByRole("progressbar")).toBeNull();
});

test("Link on a suggestion moves it to Linked and its competing suggestion to Dismissed", async () => {
  const chosen = pair(2, "suggested");
  seed(chosen, pair(1, "suggested", { outflowId: chosen.outflowId }));
  const client = renderPage();
  client.setQueryData(TRANSACTIONS_KEY, { rows: [], total: 0 });

  fireEvent.click(await screen.findByRole("button", { name: names("Link", chosen) }));

  await waitFor(() => expect(tab("Linked", 1)).toBeTruthy());
  expect(tab("Suggested", 0)).toBeTruthy();
  expect(tab("Dismissed", 1)).toBeTruthy();
  await waitFor(() => expect(outflows()).toEqual([]));
  expect(client.getQueryState(TRANSACTIONS_KEY)?.isInvalidated).toBe(true);

  await openTab("Dismissed", 1);
  expect(await screen.findByText("OUT 1")).toBeTruthy();
  expect(within(bodyRows()[0]).queryByRole("button")).toBeNull();
});

test("Unlink on a link, Unlink on a suggestion and Link on an unlinked pair move between tabs", async () => {
  const linked = pair(3, "linked");
  const dismissed = pair(2, "dismissed", { outflowId: linked.outflowId });
  seed(linked, dismissed);
  renderPage();

  await openTab("Linked", 1);
  await screen.findByText("OUT 3");
  expect(screen.queryByRole("button", { name: names("Link", linked) })).toBeNull();
  fireEvent.click(button("Unlink", linked));
  await waitFor(() => expect(tab("Unlinked", 1)).toBeTruthy());
  expect(tab("Linked", 0)).toBeTruthy();
  expect(tab("Suggested", 1)).toBeTruthy();

  await openTab("Suggested", 1);
  fireEvent.click(await screen.findByRole("button", { name: names("Unlink", dismissed) }));
  await waitFor(() => expect(tab("Unlinked", 2)).toBeTruthy());
  expect(statusOf(2)).toBe("unlinked");

  await openTab("Unlinked", 2);
  await screen.findByText("OUT 3");
  expect(screen.queryByRole("button", { name: names("Unlink", linked) })).toBeNull();
  fireEvent.click(button("Link", linked));
  await waitFor(() => expect(tab("Linked", 1)).toBeTruthy());
  expect(statusOf(3)).toBe("linked");
});

test("a refused Link shows why", async () => {
  const suggestion = pair(1, "suggested");
  seed(suggestion);
  backend.fail("link_transfer", { kind: "Validation", message: "One of these rows is already linked." });
  renderPage();

  fireEvent.click(await screen.findByRole("button", { name: names("Link", suggestion) }));
  expect(await screen.findByText("One of these rows is already linked.")).toBeTruthy();
});

test("Suggested loads 25 more pairs, newest first, each time the end scrolls into view", async () => {
  seed(...many(60, "suggested"));
  renderPage();

  await waitFor(() => expect(outflows()).toEqual(descending(60, 36)));
  await settle();
  await scrollToEnd();
  await waitFor(() => expect(outflows()).toEqual(descending(60, 11)));
  await settle();
  await scrollToEnd();
  await waitFor(() => expect(outflows()).toEqual(descending(60, 1)));
});

test("a table tab pages newest first, at 25, 50 or 100", async () => {
  seed(...many(120, "linked"));
  renderPage();
  await openTab("Linked", 120);

  await waitFor(() => expect(outflows()).toEqual(descending(120, 96)));
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await waitFor(() => expect(outflows()).toEqual(descending(95, 71)));
  fireEvent.click(screen.getByRole("button", { name: "Previous" }));
  await waitFor(() => expect(outflows()).toEqual(descending(120, 96)));

  for (const size of [50, 100]) {
    fireEvent.keyDown(screen.getByRole("combobox", { name: /per page|page size/i }), { key: "ArrowDown" });
    const options = within(await screen.findByRole("listbox")).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["25", "50", "100"]);
    fireEvent.click(options.find((option) => option.textContent === String(size))!);
    await waitFor(() => expect(outflows()).toEqual(descending(120, 121 - size)));
  }
});

test("the icon buttons are focusable, name the pair in a tooltip and ignore repeats while busy", async () => {
  const suggestion = pair(1, "suggested");
  seed(suggestion);
  const link = vi.fn(() => new Promise<never>(() => {}));
  backend.on("link_transfer", link);
  renderPage();

  const control = await screen.findByRole("button", { name: names("Link", suggestion) });
  expect(control.tagName).toBe("BUTTON");
  expect(control.getAttribute("tabindex")).not.toBe("-1");
  act(() => control.focus());
  expect(document.activeElement).toBe(control);
  expect((await screen.findByRole("tooltip")).textContent).toBe(names("Link", suggestion));

  fireEvent.click(control);
  await waitFor(() => expect(control.getAttribute("aria-disabled")).toBe("true"));
  expect(control.hasAttribute("disabled")).toBe(false);
  fireEvent.click(control);
  await settle();
  expect(link).toHaveBeenCalledTimes(1);
});

test.each(["Link", "Unlink"] as const)("%s from the keyboard on a suggestion leaves focus on the selected tab", async (verb) => {
  const chosen = pair(2, "suggested");
  seed(chosen, pair(1, "suggested"));
  renderPage();

  const control = await screen.findByRole("button", { name: names(verb, chosen) });
  act(() => control.focus());
  fireEvent.click(control);

  await waitFor(() => expect(outflows()).toEqual(["OUT 1"]));
  await settle();
  expect(document.activeElement).not.toBe(document.body);
  expect(document.activeElement).toBe(screen.getByRole("tab", { selected: true }));
});
