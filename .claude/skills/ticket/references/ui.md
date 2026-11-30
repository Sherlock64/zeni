# UI

For changes in `src/` pages, components, hooks or styles.

## Shape
- Routes in `src/router.tsx` (hash history). Every top-level page gets a `navItems` entry in `components/app-shell.tsx` and renders inside `Page`.
- Props types in `src/types/ui.ts`, never inline.
- `AppShell` gates on `security_status` and handles `Database` errors; pages show other errors with `CommandErrorAlert`. Every new `AppError` kind gets a `nextSteps` entry.
- Inputs via `TextField`. Client checks that mirror backend rules go in `src/lib/validation.ts`; the backend still validates.

## Data
- Backend only through `src/lib/commands.ts`, never `invoke`. `useQuery` reads, `useMutation` writes.
- Query keys in `src/lib/query-keys.ts` (leaf = command name); row-derived views under `["ledger", ...]`.
- After a write: `invalidate(queryClient, change)` only, never `invalidateQueries`.
- A query used by two components becomes a hook in `src/hooks/`.
- Busy mutation: `aria-disabled` on the button and guard the handler; not `disabled`.
- A mutation carrying a secret sets `gcTime: 0`.
- Money only through `formatCents`.

## Look
- Every data view: loading (`Skeleton`), empty (`Empty`), error.
- Dark-only; theme tokens, never raw colours.
- shadcn: `pnpm exec shadcn add <c>`; answer no to overwrites; a new npm package means stop and ask.
- Icons from `lucide-react`, `aria-hidden="true"` when decorative.
- A dialog opened without a trigger returns focus via `onCloseAutoFocus` (see `returnFocus` in `csv-layouts-card.tsx`).

## Tests
- `*.test.tsx` next to the file. `vi.mock("@/lib/commands")`, `beforeEach(() => vi.resetAllMocks())`, fresh `QueryClientProvider` with `retry: false`, fresh `createMemoryHistory` router.
- Query by role or text; assert what the user sees.
- Test loading, empty, error, retry, busy state and repeat presses.
- Radix `Select`/`RadioGroup` need a `ResizeObserver` stub; `Select` can't open in jsdom.

## Look at it
- With `pnpm dev` running: `scripts/snapshot.sh 'snapshot.html#/<page>' snapshots/t<n>/<state>.png`. Fixtures in `src/lib/snapshot-fixtures.ts`; `?fail=<command>`, `?<list>=empty`, `?click=<text>` pick states.
- Open each PNG and check layout, overflow and contrast. Also 800x600 for pages with a table.
