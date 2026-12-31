import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { NicknamesPage } from "@/pages/nicknames";
import type { Category } from "@/types/bindings/Category";
import type { Nickname } from "@/types/bindings/Nickname";
import { backend, never, renderWithClient, settle } from "@/test-setup";

const category = (id: number, name: string): Category => ({
  id,
  name,
  description: "",
  kind: "spending",
  sortOrder: id,
  rowCount: 0,
  nicknameCount: 0,
  budgetMonthCount: 0,
  builtIn: false,
  cardPayment: false,
});
const categories = [category(1, "Housing"), category(4, "Groceries")];
const rule = (id: number, nicknameId: number, pattern: string, matchCount: number, lastMatched: string | null) => ({
  id,
  nicknameId,
  mode: "exact" as const,
  field: "description" as const,
  pattern,
  matchCount,
  lastMatched,
});
const coffee: Nickname = {
  id: 1,
  name: "Coffee",
  enabled: true,
  staleExempt: false,
  matchCount: 9,
  lastMatched: "2026-10-31",
  stale: false,
  rules: [rule(11, 1, "CORNER COFFEE", 9, "2026-10-31")],
  defaultCategoryId: null,
};
const gym: Nickname = {
  ...coffee,
  id: 2,
  name: "Gym",
  matchCount: 0,
  lastMatched: null,
  stale: true,
  rules: [rule(21, 2, "IRONWORKS GYM", 0, null), { ...rule(22, 2, "gym", 0, null), mode: "contains", field: "memo" }],
};
const invokeError = { kind: "Invoke", message: "not running in Tauri" } as const;

beforeEach(() => backend.set("list_categories", categories).set("list_nicknames", [coffee, gym]).set("count_rule_matches", 3));

const renderPage = () =>
  renderWithClient(
    <main>
      <NicknamesPage />
    </main>,
  );
const saved = (name: string) => {
  const nickname = (backend.get("list_nicknames") as Nickname[]).find((n) => n.name === name);
  return (
    nickname && {
      enabled: nickname.enabled,
      staleExempt: nickname.staleExempt,
      defaultCategoryId: nickname.defaultCategoryId,
      rules: nickname.rules.map((r) => `${r.mode} ${r.field} ${r.pattern}`),
    }
  );
};
const coffeeSaved = { enabled: true, staleExempt: false, defaultCategoryId: null, rules: ["exact description CORNER COFFEE"] };
const gymSaved = { ...coffeeSaved, rules: ["exact description IRONWORKS GYM", "contains memo gym"] };

const row = (name: string) => screen.getByText(name, { selector: "span" }).closest("tr")!;
async function choose(menu: string, item: string | RegExp) {
  const trigger = screen.getByRole("button", { name: menu });
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
  return trigger;
}
const pageStatus = () => screen.getAllByRole("status")[0];
async function defaultOption(nickname: string, option: string) {
  fireEvent.keyDown(await screen.findByRole("combobox", { name: `${nickname} default category` }), { key: "ArrowDown" });
  return within(screen.getByRole("listbox")).getByRole("option", { name: option });
}

test("shows a loading status, then each nickname with its rules, counts, dates and stale badge", async () => {
  renderPage();
  expect(pageStatus().textContent).toBe("Loading nicknames…");
  await screen.findByRole("table", { name: "Nicknames" });
  expect(pageStatus().textContent).toBe("");

  expect(within(row("Coffee")).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(
    expect.arrayContaining(["Coffee", "Oct 31, 20269 matches"]),
  );
  expect(within(row("Coffee")).queryByText("Stale")).toBeNull();
  expect(within(row("Gym")).getByText("Stale")).toBeTruthy();
  expect(within(row("Gym")).getByText("Never matched")).toBeTruthy();
  const memoRule = screen.getByText("gym", { selector: "code" }).closest("tr")!;
  expect(memoRule.textContent).toContain("Contains · Memogym");
  expect(within(memoRule).getByText("Never matched")).toBeTruthy();
  const onlyRule = screen.getByText("CORNER COFFEE", { selector: "code" }).closest("tr")!;
  expect(onlyRule.textContent).toBe("Exact · DescriptionCORNER COFFEE");
});

test("shows a list error, retries once while busy, and announces a repeat failure", async () => {
  backend.failOnce("list_nicknames", invokeError);
  renderPage();
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Couldn't load nicknames");
  expect(alert.textContent).toContain("not running in Tauri");

  const retry = screen.getByRole("button", { name: "Try again" });
  retry.focus();
  fireEvent.click(retry);
  expect(retry.getAttribute("aria-disabled")).toBe("true");
  expect(retry.textContent).toBe("Trying again…");
  expect(document.activeElement).toBe(retry);
  backend.failOnce("list_nicknames", { kind: "Database", message: "gone" });
  fireEvent.click(retry);
  expect(pageStatus().textContent).toBe("Retrying…");
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("gone"));
  expect(screen.getByRole("alert")).not.toBe(alert);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Try again" }));

  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("table", { name: "Nicknames" })).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Nicknames" }));
});

test("shows the empty state with an Add nickname button", async () => {
  backend.set("list_nicknames", []);
  renderPage();
  expect(await screen.findByText("No nicknames yet.")).toBeTruthy();
  expect(screen.getByText("Right-click a transaction and choose Rename it, or add one here.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Add nickname" }));
  expect(screen.getByRole("dialog", { name: "Add nickname" })).toBeTruthy();
});

test("Show only stale filters the list and says when none are stale", async () => {
  renderPage();
  await screen.findByRole("table");
  const filter = screen.getByRole("button", { name: "Show only stale" });
  fireEvent.click(filter);
  expect(filter.getAttribute("aria-pressed")).toBe("true");
  expect(pageStatus().textContent).toBe("1 stale nickname shown.");
  expect(screen.queryByText("Coffee", { selector: "span" })).toBeNull();
  expect(screen.getByText("Gym", { selector: "span" })).toBeTruthy();
  fireEvent.click(filter);
  expect(pageStatus().textContent).toBe("");
  expect(screen.getByText("Coffee", { selector: "span" })).toBeTruthy();
});

test("counts several stale nicknames in the status", async () => {
  backend.set("list_nicknames", [coffee, gym, { ...gym, id: 3, name: "Pool" }]);
  renderPage();
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "Show only stale" }));
  expect(pageStatus().textContent).toBe("2 stale nicknames shown.");
});

test("says No stale nicknames when the filter leaves nothing, and Show all nicknames turns it off", async () => {
  backend.set("list_nicknames", [coffee]);
  renderPage();
  await screen.findByRole("table");
  const filter = screen.getByRole("button", { name: "Show only stale" });
  fireEvent.click(filter);
  expect(screen.getByText("No stale nicknames.")).toBeTruthy();
  expect(pageStatus().textContent).toBe("0 stale nicknames shown.");
  fireEvent.click(screen.getByRole("button", { name: "Show all nicknames" }));
  expect(filter.getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByText("Coffee", { selector: "span" })).toBeTruthy();
  expect(document.activeElement).toBe(filter);
});

test("the on/off switch saves at once", async () => {
  renderPage();
  const toggle = await screen.findByRole("switch", { name: "Coffee on" });
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
  await waitFor(() => expect(saved("Coffee")).toEqual({ ...coffeeSaved, enabled: false }));
  await waitFor(() => expect(toggle.getAttribute("aria-disabled")).toBe("false"));
  expect(toggle.getAttribute("aria-checked")).toBe("false");
});

test("Don't flag as stale saves at once", async () => {
  renderPage();
  const box = await screen.findByRole("checkbox", { name: "Don't flag Gym as stale" });
  fireEvent.click(box);
  await waitFor(() => expect(box.getAttribute("aria-checked")).toBe("true"));
  await waitFor(() => expect(saved("Gym")).toEqual({ ...gymSaved, staleExempt: true }));
});

test("a failed toggle goes back and shows the error", async () => {
  backend.fail("update_nickname", { kind: "NotFound", message: "That nickname no longer exists." });
  renderPage();
  const toggle = await screen.findByRole("switch", { name: "Coffee on" });
  fireEvent.click(toggle);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Couldn't change Coffee");
  expect(alert.textContent).toContain("The change was undone.");
  expect(screen.getByRole("switch", { name: "Coffee on" }).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Dismiss error" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});

test("toggles change at once, are busy while the change saves and ignore repeat presses", async () => {
  backend.on("update_nickname", never);
  renderPage();
  const toggle = await screen.findByRole("switch", { name: "Coffee on" });
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
  expect(toggle.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(toggle);
  const box = screen.getByRole("checkbox", { name: "Don't flag Gym as stale" });
  fireEvent.click(box);
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  expect(box.getAttribute("aria-checked")).toBe("false");
});

test("a default category picker saves the chosen default at once", async () => {
  renderPage();
  const picker = await screen.findByRole("combobox", { name: "Gym default category" });
  expect(picker.textContent).toBe("No default");
  expect(document.getElementById(picker.getAttribute("aria-describedby")!)?.textContent).toBe(
    "Default category: rows this nickname matches get this category without asking the model.",
  );
  fireEvent.click(await defaultOption("Gym", "Groceries"));
  await waitFor(() => expect(picker.textContent).toBe("Groceries"));
  await waitFor(() => expect(saved("Gym")).toEqual({ ...gymSaved, defaultCategoryId: 4 }));
});

test("No default clears the default", async () => {
  backend.set("list_nicknames", [{ ...coffee, defaultCategoryId: 1 }, gym]);
  renderPage();
  const picker = await screen.findByRole("combobox", { name: "Coffee default category" });
  expect(picker.textContent).toBe("Housing");
  fireEvent.click(await defaultOption("Coffee", "No default"));
  await waitFor(() => expect(picker.textContent).toBe("No default"));
  await waitFor(() => expect(saved("Coffee")).toEqual(coffeeSaved));
});

test("the picker is busy while a change saves and ignores changes meanwhile", async () => {
  backend.on("update_nickname", never);
  renderPage();
  const picker = await screen.findByRole("combobox", { name: "Gym default category" });
  fireEvent.click(screen.getByRole("switch", { name: "Coffee on" }));
  await waitFor(() => expect(picker.getAttribute("aria-disabled")).toBe("true"));
  fireEvent.click(await defaultOption("Gym", "Groceries"));
  expect(picker.textContent).toBe("No default");
});

test("switches, Rename and Add rule keep an unchanged default", async () => {
  const withDefault = { ...coffee, defaultCategoryId: 1 };
  backend.set("list_nicknames", [withDefault, gym]);
  renderPage();
  fireEvent.click(await screen.findByRole("switch", { name: "Coffee on" }));
  await waitFor(() => expect(saved("Coffee")).toEqual({ ...coffeeSaved, enabled: false, defaultCategoryId: 1 }));
  await waitFor(() => expect(screen.getByRole("switch", { name: "Coffee on" }).getAttribute("aria-disabled")).toBe("false"));

  await choose("Actions for Coffee", "Rename");
  let dialog = screen.getByRole("dialog", { name: "Rename Coffee" });
  fireEvent.change(within(dialog).getByLabelText("Nickname"), { target: { value: "Cafe" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save name" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(saved("Cafe")).toEqual({ ...coffeeSaved, enabled: false, defaultCategoryId: 1 });

  await choose("Actions for Cafe", "Add rule");
  dialog = screen.getByRole("dialog", { name: "Add a rule to Cafe" });
  fireEvent.change(within(dialog).getByLabelText("Pattern"), { target: { value: "CAFE" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save rule" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(saved("Cafe")).toEqual({ enabled: false, staleExempt: false, defaultCategoryId: 1, rules: [...coffeeSaved.rules, "exact description CAFE"] });
});

test("a deleted category shows the error and the picker goes back", async () => {
  backend.set("list_nicknames", [{ ...coffee, defaultCategoryId: 1 }, gym]);
  backend.fail("update_nickname", { kind: "NotFound", message: "That category no longer exists." });
  renderPage();
  fireEvent.click(await defaultOption("Coffee", "Groceries"));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Couldn't change Coffee");
  expect(alert.textContent).toContain("That category no longer exists.");
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Coffee default category" }).textContent).toBe("Housing"),
  );
});

test("adding a rule under an existing name keeps that nickname's default", async () => {
  backend.set("list_nicknames", [{ ...coffee, defaultCategoryId: 1 }, gym]);
  renderPage();
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "Add nickname" }));
  const dialog = screen.getByRole("dialog", { name: "Add nickname" });
  fireEvent.change(within(dialog).getByLabelText("Nickname"), { target: { value: "coffee" } });
  fireEvent.change(within(dialog).getByLabelText("Pattern"), { target: { value: "CAFE" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save nickname" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(saved("Coffee")).toEqual({ ...coffeeSaved, defaultCategoryId: 1, rules: [...coffeeSaved.rules, "exact description CAFE"] });
});

test("adds a rule to an existing nickname with the live count, closes and returns focus", async () => {
  renderPage();
  await screen.findByRole("table");
  const add = screen.getByRole("button", { name: "Add nickname" });
  fireEvent.click(add);
  const dialog = screen.getByRole("dialog", { name: "Add nickname" });
  const live = dialog.querySelector('[aria-live="polite"]')!;
  expect(live.textContent).toBe("");
  fireEvent.change(within(dialog).getByLabelText("Nickname"), { target: { value: "coffee" } });
  expect(live.textContent).toBe("Adds this rule to Coffee.");
  expect(within(dialog).getByLabelText("Nickname").getAttribute("aria-describedby")).toBeNull();
  fireEvent.change(within(dialog).getByLabelText("Pattern"), { target: { value: "roasters" } });
  expect(await within(dialog).findByText("Matches 3 transactions")).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: "Save nickname" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(await screen.findByText("roasters", { selector: "code" })).toBeTruthy();
  expect(saved("Coffee")).toEqual({ ...coffeeSaved, rules: [...coffeeSaved.rules, "exact description roasters"] });
  await waitFor(() => expect(document.activeElement).toBe(add));
});

test("a new nickname shows up in the list", async () => {
  renderPage();
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "Add nickname" }));
  const dialog = screen.getByRole("dialog", { name: "Add nickname" });
  fireEvent.change(within(dialog).getByLabelText("Nickname"), { target: { value: "Bakery" } });
  fireEvent.change(within(dialog).getByLabelText("Pattern"), { target: { value: "CORNER BAKERY" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save nickname" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(await screen.findByText("Bakery", { selector: "span" })).toBeTruthy();
  expect(screen.getByText("CORNER BAKERY", { selector: "code" })).toBeTruthy();
});

test("a name error shows on the Nickname field; Cancel closes without saving", async () => {
  backend.fail("save_nickname_rule", { kind: "Validation", message: "Enter a nickname." });
  renderPage();
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "Add nickname" }));
  const dialog = screen.getByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Save nickname" }));
  const name = within(dialog).getByLabelText("Nickname");
  await waitFor(() => expect(name.getAttribute("aria-invalid")).toBe("true"));
  expect(within(dialog).getByText("Enter a nickname.")).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(saved("Coffee")).toEqual(coffeeSaved);
});

test("a pattern error shows on the Pattern field and other errors in an alert", async () => {
  backend
    .fail("save_nickname_rule", { kind: "Validation", message: "That nickname already has this rule." })
    .failOnce("save_nickname_rule", { kind: "Validation", message: "Enter a pattern." });
  renderPage();
  await screen.findByRole("table");
  await choose("Actions for Coffee", "Add rule");
  const dialog = screen.getByRole("dialog", { name: "Add a rule to Coffee" });
  expect(within(dialog).queryByLabelText("Nickname")).toBeNull();
  fireEvent.click(within(dialog).getByRole("button", { name: "Save rule" }));
  await waitFor(() => expect(within(dialog).getByLabelText("Pattern").getAttribute("aria-invalid")).toBe("true"));

  fireEvent.change(within(dialog).getByLabelText("Pattern"), { target: { value: "CORNER COFFEE" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save rule" }));
  const alert = await within(dialog).findByRole("alert");
  expect(alert.textContent).toContain("That nickname already has this rule.");
});

test("Save is busy while saving and ignores repeat presses and closing", async () => {
  backend.on("save_nickname_rule", never);
  renderPage();
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "Add nickname" }));
  const dialog = screen.getByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Save nickname" }));
  const saving = await within(dialog).findByRole("button", { name: "Saving…" });
  expect(saving.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(saving);
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.getByRole("dialog")).toBeTruthy();
  expect(within(dialog).getByRole("button", { name: "Saving…" })).toBe(saving);
});

test("renames a nickname, keeping its switch and stale setting, and shows a duplicate name on the field", async () => {
  backend.set("list_nicknames", [{ ...coffee, enabled: false, staleExempt: true }, gym]);
  backend.failOnce("update_nickname", { kind: "Validation", message: 'A nickname named "Gym" already exists.' });
  renderPage();
  await screen.findByRole("table");
  const rename = await choose("Actions for Coffee", "Rename");
  const dialog = screen.getByRole("dialog", { name: "Rename Coffee" });
  expect(within(dialog).queryByLabelText("Pattern")).toBeNull();
  const name = within(dialog).getByLabelText("Nickname");
  expect((name as HTMLInputElement).value).toBe("Coffee");
  fireEvent.change(name, { target: { value: "Gym" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save name" }));
  expect(await within(dialog).findByText('A nickname named "Gym" already exists.')).toBeTruthy();

  fireEvent.change(name, { target: { value: "Cafe" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save name" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(saved("Cafe")).toEqual({ ...coffeeSaved, enabled: false, staleExempt: true });
  expect(await screen.findByText("Cafe", { selector: "span" })).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(rename));
});

test("edits a rule from its current values", async () => {
  renderPage();
  await screen.findByRole("table");
  await choose("Actions for rule gym", "Edit rule");
  const dialog = screen.getByRole("dialog", { name: "Edit a rule of Gym" });
  expect(dialog.textContent).toContain("Every transaction the changed rule matches, past and future, shows this nickname.");
  expect((within(dialog).getByLabelText("Pattern") as HTMLInputElement).value).toBe("gym");
  expect(within(dialog).getByRole("radio", { name: "Contains" }).getAttribute("aria-checked")).toBe("true");
  expect(within(dialog).getByRole("radio", { name: "Memo" }).getAttribute("aria-checked")).toBe("true");
  fireEvent.change(within(dialog).getByLabelText("Pattern"), { target: { value: "gym fee" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save rule" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(await screen.findByText("gym fee", { selector: "code" })).toBeTruthy();
  expect(saved("Gym")).toEqual({ ...gymSaved, rules: ["exact description IRONWORKS GYM", "contains memo gym fee"] });
});

test("a single-rule nickname has one menu, on its row, holding the rule's actions", async () => {
  renderPage();
  await screen.findByRole("table");
  expect(screen.queryByRole("button", { name: "Actions for rule CORNER COFFEE" })).toBeNull();
  expect(screen.getByRole("button", { name: "Actions for rule gym" })).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("button", { name: "Actions for Coffee" }), { key: "Enter" });
  const items = await screen.findAllByRole("menuitem");
  expect(items.map((item) => item.textContent)).toEqual([
    "Rename",
    "Add rule",
    "Edit rule",
    "Delete ruleA nickname needs at least one rule. Delete the nickname instead.",
    "Delete nickname",
  ]);
  fireEvent.click(screen.getByRole("menuitem", { name: "Edit rule" }));
  expect(await screen.findByRole("dialog", { name: "Edit a rule of Coffee" })).toBeTruthy();
});

test("the only rule can't be deleted, and the menu says why", async () => {
  renderPage();
  await screen.findByRole("table");
  const item = await (async () => {
    fireEvent.keyDown(screen.getByRole("button", { name: "Actions for Coffee" }), { key: "Enter" });
    return screen.findByRole("menuitem", {
      name: "Delete rule",
      description: "A nickname needs at least one rule. Delete the nickname instead.",
    });
  })();
  expect(item.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(item);
  expect(screen.queryByRole("alertdialog")).toBeNull();
  await settle();
  expect(saved("Coffee")).toEqual(coffeeSaved);
});

test("deletes one of several rules after confirming, then focuses the nickname's menu", async () => {
  renderPage();
  await screen.findByRole("table");
  fireEvent.keyDown(screen.getByRole("button", { name: "Actions for Gym" }), { key: "Enter" });
  const items = await screen.findAllByRole("menuitem");
  expect(items.map((item) => item.textContent)).toEqual(["Rename", "Add rule", "Delete nickname"]);
  fireEvent.keyDown(items[0], { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  await choose("Actions for rule gym", /^Delete rule/);
  const dialog = screen.getByRole("alertdialog", { name: "Delete this rule from Gym?" });
  expect(dialog.textContent).toContain("“gym” (Contains · Memo)");
  expect(dialog.textContent).toContain("show the bank's text again");
  await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Cancel" })));
  fireEvent.click(within(dialog).getByRole("button", { name: "Delete rule" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(saved("Gym")).toEqual({ ...gymSaved, rules: ["exact description IRONWORKS GYM"] });
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Actions for Gym" })));
  expect(screen.getByText("IRONWORKS GYM", { selector: "code" }).closest("tr")!.textContent).not.toContain("Never matched");
  expect(screen.queryByRole("button", { name: "Actions for rule IRONWORKS GYM" })).toBeNull();
  fireEvent.keyDown(screen.getByRole("button", { name: "Actions for Gym" }), { key: "Enter" });
  const after = await screen.findAllByRole("menuitem");
  expect(after.map((item) => [item.textContent, item.getAttribute("aria-disabled") === "true"])).toEqual([
    ["Rename", false],
    ["Add rule", false],
    ["Edit rule", false],
    ["Delete ruleA nickname needs at least one rule. Delete the nickname instead.", true],
    ["Delete nickname", false],
  ]);
});

test("a failed rule delete shows the error in the dialog; Cancel deletes nothing and returns focus", async () => {
  backend.fail("delete_nickname_rule", { kind: "NotFound", message: "That rule no longer exists." });
  renderPage();
  await screen.findByRole("table");
  const opener = await choose("Actions for rule gym", /^Delete rule/);
  const dialog = screen.getByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Delete rule" }));
  const alert = await within(dialog).findByRole("alert");
  expect(alert.textContent).toContain("Couldn't delete the rule");
  expect(alert.textContent).toContain("That rule no longer exists.");
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(opener));
});

test("marks the table busy while the list refetches", async () => {
  renderPage();
  const table = await screen.findByRole("table");
  backend.on("list_nicknames", never);
  fireEvent.click(screen.getByRole("switch", { name: "Coffee on" }));
  await waitFor(() => expect(table.closest("[aria-busy]")?.getAttribute("aria-busy")).toBe("true"));
});

test("deletes a nickname after confirming, then focuses Add nickname", async () => {
  renderPage();
  await screen.findByRole("table");
  await choose("Actions for Coffee", "Delete nickname");
  const dialog = screen.getByRole("alertdialog", { name: "Delete Coffee?" });
  expect(dialog.textContent).toContain("Its rules are deleted and its transactions show the bank's text again.");
  fireEvent.click(within(dialog).getByRole("button", { name: "Delete nickname" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await waitFor(() => expect(screen.queryByText("Coffee", { selector: "span" })).toBeNull());
  expect(saved("Coffee")).toBeUndefined();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add nickname" })));
});

test("a failed nickname delete shows the error in the dialog; Cancel returns focus", async () => {
  backend.fail("delete_nickname", invokeError);
  renderPage();
  await screen.findByRole("table");
  const opener = await choose("Actions for Coffee", "Delete nickname");
  const dialog = screen.getByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Delete nickname" }));
  expect((await within(dialog).findByRole("alert")).textContent).toContain("Couldn't delete the nickname");
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(opener));
});

test("Delete nickname is busy while deleting and ignores repeat presses", async () => {
  backend.on("delete_nickname", never);
  renderPage();
  await screen.findByRole("table");
  await choose("Actions for Coffee", "Delete nickname");
  const dialog = screen.getByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Delete nickname" }));
  const busy = await within(dialog).findByRole("button", { name: "Deleting…" });
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(busy);
  expect(within(dialog).getByRole("button", { name: "Deleting…" })).toBe(busy);
});

test("the Default category column header has an info icon and the pickers stay described by it", async () => {
  renderPage();
  const picker = await screen.findByRole("combobox", { name: "Gym default category" });
  const icon = screen.getByRole("button", { name: "About Default category" });
  expect(icon.closest("th")).toBeTruthy();
  expect(document.getElementById(picker.getAttribute("aria-describedby")!)?.textContent).toBe(
    "Default category: rows this nickname matches get this category without asking the model.",
  );
});
