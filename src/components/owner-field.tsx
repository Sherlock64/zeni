import { type KeyboardEvent, useId, useState } from "react";
import { TextField } from "@/components/text-field";
import type { OwnerFieldProps } from "@/types/ui";

export function OwnerField({ owners, value, onValueChange, ...props }: OwnerFieldProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);
  const typed = value.trim().toLowerCase();
  const matches = owners.filter((owner) => owner !== value && owner.toLowerCase().includes(typed));
  const shown = open && matches.length > 0;
  const optionId = (at: number) => `${id}-${at}`;

  function show(next: boolean) {
    setOpen(next);
    setIndex(-1);
  }

  function choose(owner: string) {
    onValueChange(owner);
    show(false);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") return show(false);
    if (event.key === "Enter" && shown && matches[index]) {
      event.preventDefault();
      return choose(matches[index]);
    }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step || !matches.length) return;
    event.preventDefault();
    const from = shown ? index : -1;
    const next = from < 0 && step < 0 ? matches.length - 1 : (from + step + matches.length) % matches.length;
    setOpen(true);
    setIndex(next);
    document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" });
  }

  return (
    <div className="relative">
      <TextField
        {...props}
        label="Owner"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={shown ? id : undefined}
        aria-activedescendant={shown && matches[index] ? optionId(index) : undefined}
        value={value}
        onChange={(event) => {
          onValueChange(event.target.value);
          show(event.target.value.trim() !== "");
        }}
        onKeyDown={onKeyDown}
        onBlur={() => show(false)}
      />
      {shown && (
        <ul
          id={id}
          role="listbox"
          aria-label="Owners"
          onMouseDown={(event) => event.preventDefault()}
          className="absolute inset-x-0 top-full z-50 mt-1 max-h-32 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {matches.map((owner, at) => (
            <li
              key={owner}
              id={optionId(at)}
              role="option"
              aria-selected={at === index}
              onPointerMove={(event) => {
                if (event.movementX || event.movementY) setIndex(at);
              }}
              onClick={() => choose(owner)}
              className="cursor-pointer rounded-md px-2.5 py-1.5 text-sm break-words aria-selected:bg-accent aria-selected:text-accent-foreground"
            >
              {owner}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
