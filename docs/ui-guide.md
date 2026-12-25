# UI guide

For changes in `src/` pages, components, hooks or styles.

## Shape
- Routes live in `src/router.tsx` (hash history). Every top-level page gets a `NAV_ITEMS` entry in `lib/nav-items.ts`, with its path in `PagePath`, and renders inside `Page`.
- Props types in `src/types/ui.ts`, never inline.
- `AppShell` gates on `security_status` and handles `Database` errors. Pages show other errors with `CommandErrorAlert`. Every new `AppError` kind gets a `nextSteps` entry.
- Inputs use `TextField`. Client checks that mirror backend rules go in `src/lib/validation.ts`. The backend still validates.

## Data
- Backend only through `src/lib/commands.ts`, never `invoke`. `useQuery` reads, `useMutation` writes.
- Query keys live in `src/lib/query-keys.ts`. The leaf is the command name. Row-derived views go under `["ledger", ...]`.
- After a write, call `invalidate(queryClient, change)` only. Never call `invalidateQueries`.
  - A restore locks the backend until `security_status` loads the key again.
  - So `restore` refetches that query first, and the other queries after it.
  - If Zeni stays locked, the others are only marked stale. They load after the unlock.
- A query read in two components has one `queryOptions` object in `src/lib/queries.ts`. Every reader uses it.
- Write a hook in `src/hooks/` only where it hides real logic (polling, several queries, derived state). Don't write one to wrap a single `useQuery`. Never copy query data into state with an effect.
- Busy mutation → set `aria-disabled` on the button and guard the handler. Don't use `disabled`.
- A mutation that carries a secret sets `gcTime: 0`.
- Money only through `formatCents`.

## Look
The full list is [design-guide.md](design-guide.md). These are the code-level reminders.
- Every data view: loading (`Skeleton`), empty (`Empty`), error.
- Dark-only. Use theme tokens, never raw colours.
- shadcn: run `pnpm exec shadcn add <c>` and answer no to overwrites. A new npm package means stop and ask.
- Icons from `lucide-react`, `aria-hidden="true"` when decorative.
- A dialog opened without a trigger returns focus through `onCloseAutoFocus` (see `returnFocus` in `csv-layouts-card.tsx`).

## Tests
- Put `*.test.tsx` next to the file.
- Every test gets a fresh fake backend (`src/lib/fake-backend.ts`, installed by `src/test-setup.ts`).
  - It answers every command from the snapshot fixtures and keeps state, so a save shows up in the next list.
  - Never mock `@/lib/commands`. This is policy.
- Render with `renderWithClient` from `@/test-setup` (fresh query client, `retry: false`). Routed pages also need a fresh `createMemoryHistory` router.
- Change the backend only for the case at hand:
  - `backend.set(command, answer)` for data
  - `fail` or `failOnce` for errors
  - `hold` (returns a release) for a busy state
  - `on(command, never)` for a request that never settles
  - `backend.get(command)` to check what a write saved
- Assert what the user sees, or what the backend saved. Never assert which command ran or which query key went stale. The invalidation map has its own test.
- Call `settle()` before checking that something did not appear.
- Test a shared component's flow (a picker, a form, an error alert) once, in its own file. Don't test it again in each page that uses it.
- Query by role or text.
- Test loading, empty, error, retry, busy state and repeat presses.
- The setup stubs `ResizeObserver`, `scrollIntoView` and pointer capture for Radix. Open a `Select` with the keyboard (`ArrowDown` or `Enter`).

## Look at it
- With `pnpm dev` running, run `scripts/snapshot.sh 'snapshot.html#/<page>' snapshots/<name>/<state>.png`. Set `ZENI_VITE_PORT` for a port other than 1420.
- The fake backend answers, seeded from `src/lib/snapshot-fixtures.ts`. Pick states with `?fail=<command>`, `?<list>=empty` and `?click=<text>`.
- Open each PNG and check it against [design-guide.md](design-guide.md).
