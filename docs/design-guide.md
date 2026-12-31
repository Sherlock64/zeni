# Design guide

How Zeni should look and behave on screen. Check a UI change against the items that apply to it.

## Window and text size
- Page titles in `Page` are 36px (`text-4xl`), bold, with tight letter spacing; the description sits below, and nothing sits above or beside the title.
- Works at every window size from 1200x720 up to 1920x1080.
  - Nothing is clipped.
  - The page never scrolls sideways.
- Works at every text size the window allows.
  - A window 1200px wide or less, or 720px high or less, allows 90% and 100%.
  - A bigger window allows 90% to 150%.
- Pages sit in `Page`, which centres content and caps its width.
- Below the `lg` width, wide tables switch to a stacked list (see Transactions).
  - The Budget table switches on its own width, 60rem, with the `stacked` variant in `src/index.css`. So a large text size or an open navigation pane stacks it too.

## Colour and theme
- Dark only.
- Theme tokens only, never raw colours.
- Palette: near-black background (`#0a0a0a`), cards, popovers, the rail and the navigation pane one step lighter (`#141414`), hairline borders (white at 8%), a primary colour with dark text on it, and a focus ring in the primary colour.
- Primary colour: the user picks one of seven presets or a custom colour in Settings > Appearance. Emerald (`#10b981`) is the default.
  - The presets are in `src/hooks/use-primary-color.ts`.
  - Use the `primary` token, never a preset value.
  - Dark text reaches 4.5:1 on every preset.
  - Custom accepts any colour, with no contrast check or warning. The presets are the supported themes.
  - The Custom dialog recolours only its preview until the user presses "Use this colour".
- Primary buttons brighten on hover (`hover:brightness-110`), so the text stays readable.
  - This is a local edit to the shadcn-owned `src/components/ui/button.tsx`.
  - A shadcn CLI regenerate removes it. Apply it again.
- Aurora glow: one static glow in the primary colour (10% at its peak, about 80rem x 16rem) fades from the top centre of the content area into the background. It stays fixed while the page scrolls, sits behind everything, shows on every page and on the Setup, Unlock and startup-problem screens, never in the rail or the navigation pane, and never moves.
- Meaning colours: `destructive` for errors and deleting, `warning` for caution, `success` for done (always emerald, the default primary, so tell it from primary by its icon or wording, never by colour alone). Secondary text uses `muted-foreground`.
- Text and controls stay readable against their background.
- Tooltips use popover colours (`bg-popover text-popover-foreground` and a border, via `PopoverTooltipContent`), never the inverted default.

## Navigation
- A rail of icons sits beside every page, on the left (default) or right. The user picks in Settings > Appearance. Settings is at the bottom.
  - Each icon has a name for screen readers. Each page icon also has a tooltip.
- The command palette button (`>_`) sits below Settings in the rail, with the tooltip "Command palette (Ctrl K)".
  - The navigation pane has the same button, labelled "Command palette".
- The command palette is a dialog with a filter field and one list. An empty result says "No matches".
  - A palette action runs the handler of its on-page button, so busy, error and confirm states match.
- Position can also be Top or Bottom. One bar then replaces the rail and the navigation pane: the logo and the pages on the left, Settings and `>_` at the right end.
  - Each page shows its icon and name, with no tooltip. Below 68rem of bar width every page shows only its icon, with the rail's tooltip and count badge. The bar never scrolls.
  - The active page has the same highlight as in the rail.
  - The bar stays in view. Its height is `--nav-bar-height` in `src/index.css`. Anything that sticks to the top of a page sticks at `--page-top`, below the bar. `scroll-padding` keeps jumped-to and focused items clear of it. It is off while focus is in the bar, so moving through the bar never scrolls the page.
- The navigation pane opens over the page from the rail's side and never pushes it.
  - Expand on hover (off by default) also opens it when the pointer rests on the rail. Opened this way, it does not take focus.
  - A grip bar always shows on the pane's edge. Drag it, or use the arrow keys, to resize the pane between its longest name and 16rem.
  - The grip keeps its size while dragged. Only the grip turns primary, never the whole edge.
- Rail and bar tooltips open towards the page.
- Inset page (on by default) shows the page as a rounded, bordered pane on the rail colour. Off, a border separates the rail or the bar from the page.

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

## Rows and category pills
- A data-list row (Transactions, Review) is one line. Its cells use `py-1`.
- Rows highlight on hover (`hover:bg-muted/30`). Selected Review rows stay highlighted (`data-[state=selected]:bg-muted/50`).
- A Transactions row shows the nickname in bold, then the raw description in muted text. With no nickname it shows the description alone.
  - The memo is not shown in the row. It is in the row tooltip and in the text for screen readers.
- A category shows as a `CategoryPill`: a small outlined pill. Use it wherever a category name appears as a value.
  - A long name is cut with an ellipsis. The Categories page lets it wrap instead.
  - A plain pill carries the full name in its `title`. A Needs review pill has only its tooltip.
  - An unreviewed model pick (see Reviewed in `glossary.md`) gets a dashed warning border and a "Needs review" tooltip. Screen readers read "Needs review".
  - A row with no category shows plain muted "Uncategorized", not a pill.
- Each line of a split transaction has a visible Category label above its select, like Name and Amount.

## Components
- Build from `src/components/ui/` (shadcn) and the shared components before making new ones.
