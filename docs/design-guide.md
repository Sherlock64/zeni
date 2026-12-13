# Design guide

How Zeni should look and behave on screen. The verifier and reviewer check a change against the items that apply to it.

## Window and text size
- Page titles in `Page` are 36px (`text-4xl`), bold, with tight letter spacing; the description sits below, and nothing sits above or beside the title.
- Works at every window size from 1200x720 up to 1920x1080.
  - Nothing is clipped.
  - The page never scrolls sideways.
- Works at every text size (90% to 150%), including 150% at the smallest window.
- Pages sit in `Page`, which centres content and caps its width.
- Below the `lg` width, wide tables switch to a stacked list (see Transactions).

## Colour and theme
- Dark only.
- Theme tokens only, never raw colours.
- Palette: near-black background (`#0a0a0a`), cards, popovers and the sidebar one step lighter (`#141414`), hairline borders (white at 8%), emerald primary (`#10b981`) with dark text on it, and an emerald focus ring.
- Meaning colours: `destructive` for errors and deleting, `warning` for caution, `success` for done (also emerald, so tell it from primary by its icon or wording, never by colour alone). Secondary text uses `muted-foreground`.
- Text and controls stay readable against their background.
- Tooltips use popover colours (`bg-popover text-popover-foreground` and a border, via `PopoverTooltipContent`), never the inverted default.

## Money and numbers
- Money only through `formatCents`.
- Amounts and other numbers line up: right-aligned in tables, `tabular-nums`.
- Account and routing numbers show masked, in `font-mono`.

## States
- Every data view has a loading state (`Skeleton`), an empty state (`Empty`) and an error state (`CommandErrorAlert`).
- A button that's working stays in place, shows it's busy and ignores repeat presses (`aria-disabled`, not `disabled`).

## Controls and focus
- Every input has a visible label (`TextField`).
- A hint you need to fill a field stays inline. An explanation of what something does or why goes in the info icon (`InfoHint`).
- Everything works from the keyboard.
- Focus is always visible.
- A dialog returns focus to what opened it.
- Deleting or anything that can't be undone asks first, in an `AlertDialog`.
- Decorative icons come from `lucide-react` and are hidden from screen readers.

## Components
- Build from `src/components/ui/` (shadcn) and the shared components before making new ones.
