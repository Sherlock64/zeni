import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { routeTree } from "@/router";
import { backend, never, renderWithClient, settle } from "@/test-setup";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
beforeEach(() => {
  localStorage.clear();
  backend.on("app_info", never);
});

window.matchMedia = () => ({ addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
window.scrollTo = () => {};

const PAGES = ["Transactions", "Budget", "Review", "Transfers", "Nicknames", "Categories", "Accounts", "Settings"];

async function renderApp(path = "/transactions") {
  const history = createMemoryHistory({ initialEntries: [path] });
  const view = renderWithClient(
    <StrictMode>
      <RouterProvider router={createRouter({ routeTree, history })} />
    </StrictMode>,
  );
  await screen.findByRole("heading", { level: 1 });
  await settle();
  return { history, ...view };
}

const press = (modifier: object = { ctrlKey: true }) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "k", ...modifier });
const palette = () => screen.queryByRole("dialog", { name: "Command palette" });
const paletteGone = () => waitFor(() => expect(palette()).toBeNull());

async function openPalette() {
  press();
  return within(await screen.findByRole("dialog", { name: "Command palette" }));
}

const search = () => screen.getByRole("combobox");
const type = (value: string) => fireEvent.change(search(), { target: { value } });
const key = (name: string) => fireEvent.keyDown(search(), { key: name });

async function run(name: string) {
  const open = await openPalette();
  fireEvent.click(open.getByRole("option", { name }));
  await paletteGone();
}

const heading = (name: string) => screen.findByRole("heading", { level: 1, name });
const categorizeScopes = () => {
  const scopes: string[] = [];
  backend.on("start_categorize", (request: { scope: string }) => {
    scopes.push(request.scope);
    return backend.get("start_categorize");
  });
  return scopes;
};
const rail = () => within(document.querySelector<HTMLElement>('[data-slot="nav-rail"]')!);
const railButton = () => rail().queryByRole("button", { name: /^Command palette/ });

describe.each([
  ["Ctrl K", { ctrlKey: true }],
  ["Meta K", { metaKey: true }],
])("%s", (_, modifier) => {
  test.each(PAGES)("opens the palette on %s, and Escape closes it and returns focus", async (page) => {
    await renderApp(`/${page.toLowerCase()}`);
    await heading(page);
    const link = rail().getByRole("link", { name: new RegExp(`^${page}`) });
    act(() => link.focus());

    press(modifier);
    await screen.findByRole("dialog", { name: "Command palette" });
    await waitFor(() => expect(document.activeElement).toBe(search()));
    fireEvent.keyDown(search(), { key: "Escape" });
    await paletteGone();
    await waitFor(() => expect(document.activeElement).toBe(link));
  });
});

test("Ctrl K is ignored while another dialog or alert dialog is open", async () => {
  await renderApp("/settings?tab=security");
  await openPalette();
  key("Escape");
  await paletteGone();

  fireEvent.click(screen.getByRole("button", { name: "Generate new recovery codes" }));
  await screen.findByRole("alertdialog");
  press();
  await settle();
  expect(palette()).toBeNull();
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

  await run("Add a nickname");
  const dialog = await screen.findByRole("dialog", { name: "Add nickname" });
  press();
  await settle();
  expect(palette()).toBeNull();
  expect(screen.getByRole("dialog", { name: "Add nickname" })).toBe(dialog);
});

const pane = () => document.querySelector('[data-slot="sheet-content"]');
const openPane = {
  "the expand button": async () => fireEvent.click(rail().getByRole("button", { name: "Expand navigation" })),
  "hover-expand": async () => fireEvent.pointerEnter(document.querySelector('[data-slot="nav-rail"]')!),
};

describe.each(Object.entries(openPane))("with the pane opened by %s", (how, open) => {
  beforeEach(() => {
    vi.stubGlobal("CSS", { escape: (value: string) => value });
    const computed = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
      const styles = computed(element, pseudo);
      if (!element.matches('[data-slot="sheet-content"]')) return styles;
      return new Proxy(styles, {
        get(target, name) {
          if (name === "animationName") return element.getAttribute("data-state") === "closed" ? "exit" : "enter";
          const value = Reflect.get(target, name);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function renderWithPane() {
    localStorage.setItem("zeni.hoverExpand", String(how === "hover-expand"));
    await renderApp();
    const expand = rail().getByRole("button", { name: "Expand navigation" });
    const before = how === "hover-expand" ? rail().getByRole("link", { name: /^Transactions/ }) : expand;
    act(() => before.focus());
    await open();
    return { inPane: within(await screen.findByRole("dialog", { name: "Navigation" })), before };
  }

  async function paletteReplacesPane() {
    await screen.findByRole("dialog", { name: "Command palette" });
    await settle();
    const ended = Object.assign(new Event("animationend", { bubbles: true }), { animationName: "exit" });
    if (pane()) act(() => void pane()!.dispatchEvent(ended));
    await waitFor(() => expect(pane()).toBeNull());
    await settle();
    await waitFor(() => expect(document.activeElement).toBe(search()));
  }

  async function escapeReturnsFocus(to: HTMLElement) {
    key("Escape");
    await paletteGone();
    await settle();
    expect(document.activeElement).toBe(to);
  }

  test("its >_ button closes the pane and opens the palette, and Escape returns focus", async () => {
    const { inPane, before } = await renderWithPane();
    const button = inPane.getByRole("button", { name: /^Command palette/ });
    act(() => button.focus());
    fireEvent.click(button);
    await paletteReplacesPane();
    await escapeReturnsFocus(before);
  });

  test("Ctrl K closes the pane and opens the palette, and Escape returns focus", async () => {
    const { before } = await renderWithPane();
    press();
    await paletteReplacesPane();
    await escapeReturnsFocus(before);
  });
});

test("the rail's >_ button has its tooltip and opens the palette", async () => {
  await renderApp();
  const button = railButton()!;
  expect(button).not.toBeNull();

  act(() => button.focus());
  expect((await screen.findByRole("tooltip")).textContent).toBe("Command palette (Ctrl K)");

  fireEvent.click(button);
  await screen.findByRole("dialog", { name: "Command palette" });
  key("Escape");
  await paletteGone();
  await waitFor(() => expect(document.activeElement).toBe(button));
});

test("typing filters the list, arrows move the highlight and Enter runs it", async () => {
  await renderApp();
  const open = await openPalette();
  const options = () => open.queryAllByRole("option");
  const highlighted = () => options().filter((option) => option.getAttribute("aria-selected") === "true");

  type("CATEGOR");
  expect(options().map((option) => option.textContent).sort()).toEqual(
    ["Add a category", "Categories", "Categorize now", "Recategorize all"],
  );
  const [first, second] = options();
  expect(highlighted()).toEqual([first]);
  key("ArrowDown");
  expect(highlighted()).toEqual([second]);
  expect(search().getAttribute("aria-activedescendant")).toBe(second.id);
  key("ArrowUp");
  expect(highlighted()).toEqual([first]);

  type("zzz");
  expect(options()).toEqual([]);
  expect(open.getByText("No matches")).toBeTruthy();
  key("Enter");
  expect(palette()).not.toBeNull();

  type("transf");
  expect(options().map((option) => option.textContent)).toEqual(["Transfers"]);
  expect(highlighted()).toEqual(options());
  key("Enter");
  await paletteGone();
  const title = await heading("Transfers");
  await waitFor(() => expect(document.activeElement).toBe(title));
});

test("reaches all 7 pages", async () => {
  const { history } = await renderApp();
  for (const page of [...PAGES.slice(1), PAGES[0]]) {
    await run(page);
    await heading(page);
    expect(history.location.pathname).toBe(`/${page.toLowerCase()}`);
  }
});

test.each([
  ["Appearance", /\bAppearance\b/],
  ["Data", /\bData\b/],
  ["AI", /\bAI\b/],
  ["Security", /\bSecurity\b/],
  ["System", /\bSystem\b/],
])("reaches the %s settings tab and focuses its heading", async (tab, name) => {
  await renderApp();
  const open = await openPalette();
  fireEvent.click(open.getByRole("option", { name }));
  await paletteGone();
  await heading("Settings");
  await waitFor(() => expect(screen.getByRole("tab", { selected: true }).textContent).toBe(tab));
  await waitFor(() => expect(document.activeElement?.id).toMatch(/^setting-/));
  expect(screen.getByRole("tabpanel").contains(document.activeElement)).toBe(true);
});

test("Import a file opens the import dialog from another page", async () => {
  await renderApp("/review");
  await run("Import a file");
  await heading("Transactions");
  expect(await screen.findByRole("button", { name: "Choose file" })).toBeTruthy();
});

test("Categorize now starts one uncategorized run from another page", async () => {
  const scopes = categorizeScopes();
  await renderApp("/review");
  await run("Categorize now");
  await heading("Transactions");
  await waitFor(() => expect(scopes).toEqual(["uncategorized"]));
  await settle();
  expect(scopes).toEqual(["uncategorized"]);
});

test("Categorize now shows why it is blocked instead of starting", async () => {
  const scopes = categorizeScopes();
  backend.set("ollama_status", { reachable: false, version: null, installed: [], recommended: [], receiptRecommended: [] });
  await renderApp("/review");
  await run("Categorize now");
  await heading("Transactions");
  expect(await screen.findByText("Start Ollama to categorize.")).toBeTruthy();
  await settle();
  expect(scopes).toEqual([]);
});

test("Recategorize all asks first from another page", async () => {
  const scopes = categorizeScopes();
  await renderApp("/review");
  await run("Recategorize all");
  const confirm = within(await screen.findByRole("alertdialog", { name: "Recategorize all?" }));
  expect(scopes).toEqual([]);
  fireEvent.click(confirm.getByRole("button", { name: "Recategorize all" }));
  await waitFor(() => expect(scopes).toEqual(["notUserSet"]));
});

test.each(["Categorize now", "Recategorize all"])("%s on an empty ledger does not fire after a later import", async (action) => {
  const scopes = categorizeScopes();
  const ledger = backend.get("list_transactions");
  const step = backend.get("import_file");
  backend.set("list_transactions", { rows: [], total: 0 }).on("import_file", () => {
    backend.set("list_transactions", ledger);
    return step;
  });
  await renderApp("/review");
  await run(action);
  await heading("Transactions");
  await settle();

  fireEvent.click(screen.getByRole("button", { name: "Import file" }));
  fireEvent.click(await screen.findByRole("button", { name: "Choose file" }));
  await screen.findByRole("button", { name: "Categorize now" });
  await settle();
  expect(scopes).toEqual([]);
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("Back up now shows busy and then saved from another page", async () => {
  const release = backend.hold("back_up_now");
  await renderApp("/review");
  await run("Back up now");
  expect(await screen.findByRole("button", { name: "Backing up…" })).toBeTruthy();
  expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Data");
  await act(async () => release());
  expect(await screen.findByText("Backup saved")).toBeTruthy();
});

test("Back up now shows its error from another page", async () => {
  backend.fail("back_up_now", { kind: "Backup", message: "Folder missing." });
  await renderApp("/review");
  await run("Back up now");
  expect(await screen.findByText("Couldn't back up")).toBeTruthy();
  expect(screen.getByText("Folder missing.")).toBeTruthy();
});

test("Add a category opens Categories with Name focused", async () => {
  await renderApp("/review");
  await run("Add a category");
  await heading("Categories");
  const name = await screen.findByLabelText("Name");
  await waitFor(() => expect(document.activeElement).toBe(name));
});

test("Add a nickname opens its dialog from another page", async () => {
  await renderApp("/review");
  await run("Add a nickname");
  await heading("Nicknames");
  expect(await screen.findByRole("dialog", { name: "Add nickname" })).toBeTruthy();
});

test("the Command palette switch is on by default; off removes the button and Ctrl K, and stays off after a restart", async () => {
  const paletteSwitch = () => screen.findByRole("switch", { name: "Command palette" });
  const first = await renderApp("/settings");
  const control = await paletteSwitch();
  expect(control.getAttribute("aria-checked")).toBe("true");
  expect(railButton()).not.toBeNull();

  fireEvent.click(control);
  expect(control.getAttribute("aria-checked")).toBe("false");
  expect(localStorage.getItem("zeni.commandPalette")).toBe("false");
  expect(railButton()).toBeNull();
  press();
  await settle();
  expect(palette()).toBeNull();

  fireEvent.click(rail().getByRole("button", { name: "Expand navigation" }));
  const navigation = await screen.findByRole("dialog", { name: "Navigation" });
  expect(within(navigation).queryByRole("button", { name: /^Command palette/ })).toBeNull();

  first.unmount();
  await renderApp("/settings");
  expect((await paletteSwitch()).getAttribute("aria-checked")).toBe("false");
  expect(railButton()).toBeNull();
  press();
  await settle();
  expect(palette()).toBeNull();

  fireEvent.click(await paletteSwitch());
  expect(railButton()).not.toBeNull();
  await openPalette();
});
