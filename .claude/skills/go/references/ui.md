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
- A query read in two components has one `queryOptions` object in `src/lib/queries.ts`, and every reader uses it.
- Write a hook in `src/hooks/` only where it hides real logic (polling, several queries, derived state), not to wrap one `useQuery`. Never copy query data into state with an effect.
- Busy mutation: `aria-disabled` on the button and guard the handler; not `disabled`.
- A mutation carrying a secret sets `gcTime: 0`.
- Money only through `formatCents`.

## Look
The full list is `docs/design-guide.md`; these are the code-level reminders.
- Every data view: loading (`Skeleton`), empty (`Empty`), error.
- Dark-only; theme tokens, never raw colours.
- shadcn: `pnpm exec shadcn add <c>`; answer no to overwrites; a new npm package means stop and ask.
- Icons from `lucide-react`, `aria-hidden="true"` when decorative.
- A dialog opened without a trigger returns focus via `onCloseAutoFocus` (see `returnFocus` in `csv-layouts-card.tsx`).

## Tests
- `*.test.tsx` next to the file. Every test gets a fresh fake backend (`src/lib/fake-backend.ts`, installed by `src/test-setup.ts`): it answers every command from the snapshot fixtures and keeps state, so a save shows up in the next list. Never mock `@/lib/commands` (policy).
- Render with `renderWithClient` from `@/test-setup` (fresh query client, `retry: false`); routed pages also need a fresh `createMemoryHistory` router.
- Change the backend only for the case at hand: `backend.set(command, answer)` for data, `fail`/`failOnce` for errors, `hold` (returns a release) for a busy state, `on(command, never)` for a request that never settles, `backend.get(command)` to check what a write saved.
- Assert what the user sees, or what the backend saved; never which command ran or which query key went stale (the invalidation map has its own test). `settle()` before checking that something did not appear.
- A shared component's flow (a picker, a form, an error alert) is tested in its own file once, not again in each page that uses it.
- Query by role or text.
- Test loading, empty, error, retry, busy state and repeat presses.
- The setup stubs `ResizeObserver`, `scrollIntoView` and pointer capture for Radix; open a `Select` with the keyboard (`ArrowDown` or `Enter`).

## Look at it
- With `pnpm dev` running (`ZENI_VITE_PORT` for a port other than 1420): `scripts/snapshot.sh 'snapshot.html#/<page>' snapshots/t<n>/<state>.png`. Answers come from the fake backend, seeded from `src/lib/snapshot-fixtures.ts`; `?fail=<command>`, `?<list>=empty`, `?click=<text>` pick states.
- Open each PNG and check it against `docs/design-guide.md`.
