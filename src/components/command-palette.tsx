import { useNavigate, useRouter } from "@tanstack/react-router";
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { requestPaletteAction } from "@/hooks/use-palette-action";
import { SETTINGS_TABS } from "@/lib/settings-tabs";
import type { CommandPaletteProps, PaletteEntry, PaletteListProps } from "@/types/ui";

const settingsEntries: PaletteEntry[] = SETTINGS_TABS.map((tab) => ({
  label: `Settings: ${tab.label}`,
  to: "/settings",
  search: { tab: tab.id, setting: tab.settings[0] },
}));

const actionEntries: PaletteEntry[] = [
  { label: "Import a file", to: "/transactions", action: "import" },
  { label: "Categorize now", to: "/transactions", action: "categorize" },
  { label: "Recategorize all", to: "/transactions", action: "recategorize" },
  { label: "Back up now", to: "/settings", search: { tab: "data", setting: "backups" }, action: "backup" },
  { label: "Add a category", to: "/categories", action: "addCategory" },
  { label: "Add a nickname", to: "/nicknames", action: "addNickname" },
];

export function CommandPalette({ pages, open, onOpenChange }: CommandPaletteProps) {
  const navigate = useNavigate();
  const router = useRouter();
  const opener = useRef<HTMLElement | null>(null);
  const outsideDialogs = useRef<HTMLElement | null>(null);
  const chosen = useRef<PaletteEntry | null>(null);
  const entries = [...pages.map(({ to, label }) => ({ to, label })), ...settingsEntries, ...actionEntries];

  useEffect(() => router.subscribe("onBeforeNavigate", () => requestPaletteAction(null)), [router]);

  useEffect(() => {
    function onFocusIn({ target }: FocusEvent) {
      if (target instanceof HTMLElement && !target.closest('[role="dialog"], [role="alertdialog"]')) outsideDialogs.current = target;
    }
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "k" || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      if (!document.querySelector('[role="dialog"]:not([data-nav-pane]), [role="alertdialog"]')) onOpenChange(true);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onOpenChange]);

  async function runChosen() {
    const entry = chosen.current;
    chosen.current = null;
    if (!entry) return;
    await (entry.search ? navigate({ to: "/settings", search: entry.search }) : navigate({ to: entry.to }));
    if (entry.action) requestPaletteAction(entry.action);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="gap-2 p-2"
        onOpenAutoFocus={() => {
          const active = document.activeElement as HTMLElement | null;
          opener.current = active?.closest("[data-nav-pane]") ? outsideDialogs.current : active;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const navigation = document.querySelector<HTMLElement>('[data-slot="nav-rail"] [aria-haspopup="dialog"], [data-slot="nav-bar"] a');
          (!opener.current || opener.current === document.body ? navigation : opener.current)?.focus();
          void runChosen();
        }}
      >
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <PaletteList
          entries={entries}
          onChoose={(entry) => {
            chosen.current = entry;
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function PaletteList({ entries, onChoose }: PaletteListProps) {
  const id = useId();
  const [filter, setFilter] = useState("");
  const [index, setIndex] = useState(0);
  const matches = entries.filter((entry) => entry.label.toLowerCase().includes(filter.toLowerCase()));
  const optionId = (at: number) => `${id}-${at}`;

  function onKeyDown(event: ReactKeyboardEvent) {
    if (event.key === "Enter") {
      event.preventDefault();
      if (matches[index]) onChoose(matches[index]);
      return;
    }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step || !matches.length) return;
    event.preventDefault();
    const next = (index + step + matches.length) % matches.length;
    setIndex(next);
    document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" });
  }

  return (
    <>
      <Input
        role="combobox"
        aria-label="Search commands"
        aria-expanded="true"
        aria-controls={id}
        aria-activedescendant={matches[index] ? optionId(index) : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder="Search pages and actions"
        value={filter}
        onChange={(event) => {
          setFilter(event.target.value);
          setIndex(0);
        }}
        onKeyDown={onKeyDown}
      />
      <ul id={id} role="listbox" aria-label="Commands" className="max-h-72 overflow-y-auto">
        {matches.map((entry, at) => (
          <li
            key={entry.label}
            id={optionId(at)}
            role="option"
            aria-selected={at === index}
            onPointerMove={() => setIndex(at)}
            onClick={() => onChoose(entry)}
            className="cursor-pointer rounded-md px-2.5 py-1.5 text-sm aria-selected:bg-accent aria-selected:text-accent-foreground"
          >
            {entry.label}
          </li>
        ))}
      </ul>
      <p role="status" className="px-2.5 py-1.5 text-sm text-muted-foreground empty:sr-only">
        {matches.length ? "" : "No matches"}
      </p>
    </>
  );
}
