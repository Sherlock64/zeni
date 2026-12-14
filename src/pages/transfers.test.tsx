import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { formatDate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { TRANSACTIONS_KEY } from "@/lib/query-keys";
import { TransfersPage } from "@/pages/transfers";
import { backend, renderWithClient, settle } from "@/test-setup";
import type { Transaction } from "@/types/bindings/Transaction";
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

const row = (id: number, amountCents: number, extra: Partial<Transaction> = {}): Transaction => ({
  id,
  importId: 1,
  accountId: amountCents < 0 ? 1 : 2,
  accountName: amountCents < 0 ? "Checking" : "Joint savings",
  postedDate: day(id),
  amountCents,
  description: `${amountCents < 0 ? "SENT" : "GOT"} ${id}`,
  memo: null,
  transactionType: null,
  runningBalanceCents: null,
  nickname: null,
  categoryId: null,
  category: null,
  setBy: null,
  reviewed: false,
  note: null,
  linkedAccount: null,
  lineCount: 0,
  attachmentCount: 0,
  discrepancyCents: 0,
  ...extra,
});
const seedRows = (...rows: Transaction[]) => {
  seed();
  backend.set("list_transactions", { rows, total: rows.length });
};
const half = (side: "Sent" | "Received") => screen.getByRole("button", { name: new RegExp(`^${side}`) });
const tableRows = () => within(screen.getByRole("table")).queryAllByRole("button");
const listed = () => tableRows().map((control) => /(SENT|GOT) \d+/.exec(control.getAttribute("aria-label") ?? control.textContent ?? "")?.[0]);
const rowButton = (description: string) =>
  within(screen.getByRole("table")).getByRole("button", { name: new RegExp(`${description}(?!\\d)`) });
const isOff = (control: HTMLElement) => control.hasAttribute("disabled") || control.getAttribute("aria-disabled") === "true";
const linkButton = () => screen.getByRole("button", { name: "Link as transfer" });
const openSearch = async () => {
  renderPage();
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Search" }), { button: 0 });
  await screen.findByRole("table");
};
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

test("search tab sits after dismissed with equal sent and received halves", async () => {
  seedRows(row(1, -5000), row(2, 4500), row(3, 0, { description: "SENT 3" }));
  await openSearch();

  const tabs = screen.getAllByRole("tab").map((element) => element.textContent);
  expect(tabs[3]).toMatch(/^Dismissed/);
  expect(tabs[4]).toBe("Search");
  expect(half("Sent").textContent).toContain("Nothing picked");
  expect(half("Received").textContent).toContain("Nothing picked");
  expect(half("Sent").getAttribute("aria-pressed")).toBe("true");
  expect(half("Received").getAttribute("aria-pressed")).not.toBe("true");
  expect(isOff(linkButton())).toBe(true);
  await waitFor(() => expect(listed()).toEqual(["SENT 1"]));

  fireEvent.click(half("Received"));
  expect(half("Received").getAttribute("aria-pressed")).toBe("true");
  expect(half("Sent").getAttribute("aria-pressed")).not.toBe("true");
  await waitFor(() => expect(listed()).toEqual(["GOT 2"]));
});

test("each filter narrows the search table and scrolling loads more", async () => {
  const sent = Array.from({ length: 30 }, (_, i) => row(i + 1, -(1000 + i + 1)));
  sent[1] = row(2, -99500, { accountId: 2, accountName: "Joint savings", description: "SENT 2 Wire" });
  sent[2] = row(3, -9950, { memo: "wire" });
  seedRows(...sent);
  await openSearch();
  const all = Array.from({ length: 30 }, (_, i) => `SENT ${30 - i}`);

  await waitFor(() => expect(listed()).toEqual(all.slice(0, 25)));
  await settle();
  await scrollToEnd();
  await waitFor(() => expect(listed()).toEqual(all));

  type(/^(search )?(name|description)/i, "wIrE");
  await waitFor(() => expect(listed()).toEqual(["SENT 2"]));
  type(/^(search )?(name|description)/i, "");

  type(/^(search )?amount/i, "99");
  await waitFor(() => expect(listed()).toEqual(["SENT 3", "SENT 2"]));
  type(/^(search )?amount/i, "");

  type(/^from/i, day(4));
  type(/^to\b/i, day(6));
  await waitFor(() => expect(listed()).toEqual(["SENT 6", "SENT 5", "SENT 4"]));
  type(/^from/i, "");
  type(/^to\b/i, "");

  fireEvent.keyDown(screen.getByRole("combobox", { name: /account/i }), { key: "ArrowDown" });
  const options = within(await screen.findByRole("listbox"));
  expect(options.getAllByRole("option").map((option) => option.textContent)).toEqual(["All accounts", "Checking", "Joint savings"]);
  fireEvent.click(options.getByRole("option", { name: "Joint savings" }));
  await waitFor(() => expect(listed()).toEqual(["SENT 2"]));
});

test("linked rows show greyed with a Linked label and cannot be picked", async () => {
  seedRows(row(1, -5000), row(2, -6000, { linkedAccount: "Joint savings" }));
  await openSearch();
  await waitFor(() => expect(listed()).toEqual(["SENT 2", "SENT 1"]));

  const linked = rowButton("SENT 2");
  expect(within(linked.closest("tr")!).getByText("Linked")).toBeTruthy();
  expect(within(rowButton("SENT 1").closest("tr")!).queryByText("Linked")).toBeNull();
  expect(linked.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(linked);
  await settle();
  expect(half("Sent").textContent).toContain("Nothing picked");
  expect(half("Sent").getAttribute("aria-pressed")).toBe("true");
});

test("picking both halves then Link as transfer moves the pair to Linked", async () => {
  seedRows(row(1, -5000), row(4, 4500));
  await openSearch();

  fireEvent.click(await waitFor(() => rowButton("SENT 1")));
  for (const text of ["SENT 1", formatCents(5000).replace("-", ""), "Checking", formatDate(day(1))]) expect(half("Sent").textContent).toContain(text);
  expect(half("Received").getAttribute("aria-pressed")).toBe("true");
  expect(isOff(linkButton())).toBe(true);

  fireEvent.click(await waitFor(() => rowButton("GOT 4")));
  expect(half("Received").textContent).toContain("GOT 4");
  expect(screen.getByText(`3 days apart · amounts differ by ${formatCents(500)}`)).toBeTruthy();
  expect(isOff(linkButton())).toBe(false);

  fireEvent.click(rowButton("GOT 4"));
  expect(half("Received").textContent).toContain("Nothing picked");
  expect(isOff(linkButton())).toBe(true);
  fireEvent.click(rowButton("GOT 4"));
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  expect(half("Sent").textContent).toContain("Nothing picked");
  expect(half("Received").textContent).toContain("Nothing picked");

  fireEvent.click(half("Sent"));
  fireEvent.click(await waitFor(() => rowButton("SENT 1")));
  fireEvent.click(await waitFor(() => rowButton("GOT 4")));
  backend.failOnce("link_transfer_rows", { kind: "Validation", message: "That row no longer exists." });
  fireEvent.click(linkButton());
  expect(await screen.findByText("That row no longer exists.")).toBeTruthy();
  expect(half("Sent").textContent).toContain("SENT 1");

  fireEvent.click(linkButton());
  await waitFor(() => expect(half("Sent").textContent).toContain("Nothing picked"));
  expect(half("Received").textContent).toContain("Nothing picked");
  await waitFor(() => expect(within(rowButton("GOT 4").closest("tr")!).getByText("Linked")).toBeTruthy());
  fireEvent.click(half("Sent"));
  await waitFor(() => expect(within(rowButton("SENT 1").closest("tr")!).getByText("Linked")).toBeTruthy());

  await openTab("Linked", 1);
  expect(await screen.findByText("SENT 1")).toBeTruthy();
  expect(screen.getByText("GOT 4")).toBeTruthy();
});

test("search tab works from the keyboard", async () => {
  seedRows(row(1, -5000), row(2, 5000));
  await openSearch();
  const press = (control: HTMLElement) => {
    expect(control.tagName).toBe("BUTTON");
    expect(control.getAttribute("tabindex")).not.toBe("-1");
    act(() => control.focus());
    expect(document.activeElement).toBe(control);
    fireEvent.click(control);
  };

  press(half("Sent"));
  const first = await waitFor(() => rowButton("SENT 1"));
  for (const text of [formatCents(5000), "Checking", formatDate(day(1))]) {
    expect(first.getAttribute("aria-label") ?? first.textContent).toContain(text);
  }
  press(first);
  await settle();
  expect(document.activeElement).not.toBe(document.body);
  press(await waitFor(() => rowButton("GOT 2")));
  expect(screen.getByText(/same amount/)).toBeTruthy();

  press(linkButton());
  await waitFor(() => expect(half("Sent").textContent).toContain("Nothing picked"));
  await settle();
  expect(document.activeElement).not.toBe(document.body);
});

test("a nicknamed row shows its nickname in the search table and the picked half", async () => {
  seedRows(row(1, -5000, { nickname: "Rent share" }));
  await openSearch();

  const control = await waitFor(() => within(screen.getByRole("table")).getByRole("button"));
  expect(control.textContent).toBe("Rent share");
  expect(control.getAttribute("aria-label")).toMatch(/^Rent share, /);
  fireEvent.click(control);
  fireEvent.click(half("Sent"));
  expect(half("Sent").textContent).toContain("Rent share");
  expect(half("Sent").textContent).not.toContain("SENT 1");
});

test("the pair tooltip uses popover colours", async () => {
  const suggestion = pair(1, "suggested");
  seed(suggestion);
  renderPage();
  const control = await screen.findByRole("button", { name: names("Link", suggestion) });
  act(() => control.focus());
  await screen.findByRole("tooltip");
  const classes = document.querySelector('[data-slot="tooltip-content"]')!.className.split(/\s+/);
  expect(classes).toEqual(expect.arrayContaining(["bg-popover", "text-popover-foreground", "border"]));
  expect(classes).not.toContain("bg-foreground");
});
