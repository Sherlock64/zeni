# Test audit (Foundations, #222)

Where the Foundations epic (#133) ended, against [the baseline](test-baseline.md) (`9a255b2`, 2026-11-27). Measured on `t222-audit` (`main` at `372fc68` plus this ticket's tests) at `d67333e`, 2026-12-05, with the baseline's methods. Mutation runs are noted in their section.

## Suites

| Suite | Baseline tests | Final tests | Baseline time | Final time (3 runs) |
|---|---|---|---|---|
| `cargo test` (plus 98 ts-rs binding exports both times) | 317 | 326 | 8.5 s | 14.8 s, 15.7 s, 14.1 s of test run |
| `pnpm test` (vitest) | 526 in 37 files | 528 in 39 files | 14.1 s | 12.7 s, 12.7 s, 12.7 s |

The Rust test run grew by about 6 s. The property tests (#154) are the largest addition since the baseline, but nobody profiled them. The UI suite is about 1.4 s faster.

## Flake rate

Both suites ran 3 times in a row on the final head: 0 failed runs of 6. The run log (`runs.tsv`, 285 rows) records no flaky-test outcome, so the recorded rate is still 0 of 285. As at the baseline, it does not record reruns, so this is a floor.

## Rust, per module

Test lines are the `#[cfg(test)]` block to end of file. For `import_acceptance_tests` and `testkit` (whole file under `#[cfg(test)]`), they are the whole file. `types` counts only real tests. The baseline counted the test blocks of six `types` files. The final count uses all of them.

| Module | Tests before | Tests after | Lines before | Lines after |
|---|---|---|---|---|
| `accounts` | 4 | 4 | 106 | 106 |
| `backup` | 26 | 27 | 987 | 973 |
| `builds` | 19 | 21 | 625 | 559 |
| `categories` | 13 | 13 | 580 | 550 |
| `categorize` | 22 | 21 | 856 | 807 |
| `commands` | 6 | 6 | 95 | 98 |
| `crypto` | 5 | 5 | 114 | 114 |
| `csv_import` | 19 | 18 | 603 | 567 |
| `csv_layouts` | 6 | 6 | 367 | 348 |
| `db` | 9 | 9 | 533 | 533 |
| `import_acceptance_tests` | 11 | 9 | 934 | 853 |
| `imports` | 16 | 15 | 854 | 943 |
| `jobs` | 6 | 6 | 188 | 209 |
| `keyring` | 2 | 2 | 31 | 31 |
| `nicknames` | 23 | 22 | 948 | 986 |
| `ofx` | 10 | 9 | 249 | 224 |
| `ollama` | 17 | 22 | 825 | 911 |
| `overlay` | 13 | 13 | 348 | 328 |
| `release_notes` | 7 | 7 | 131 | 133 |
| `review` | 4 | 4 | 169 | 144 |
| `security` | 14 | 14 | 962 | 885 |
| `spending` | 10 | 5 | 258 | 129 |
| `startup` | 15 | 15 | 463 | 465 |
| `transactions` | 14 | 4 | 468 | 208 |
| `updates` | 14 | 17 | 388 | 438 |
| `version` | 4 | 4 | 44 | 44 |
| `types` | 8 | 10 | 458 | 500 |
| **Total (compared)** | **317** | **308** | **12,584** | **12,086** |

New since the baseline, not compared: `ledger` (10 tests, 775 lines; it owns what `transactions`, `spending` and `review` tested before), `money` (5, 129), `testkit` (3, 544, the shared kit itself), `clock` (no tests of its own; its fake `FixedClock` lives in `testkit`).

## UI, per test file

| File (under `src/`) | Tests before | Tests after | Lines before | Lines after |
|---|---|---|---|---|
| `components/about-card.test` | 16 | 16 | 275 | 249 |
| `components/app-shell.test` | 21 | 21 | 432 | 306 |
| `components/auto-categorize-switch.test` | 2 | 2 | 51 | 32 |
| `components/backup-card.test` | 25 | 25 | 433 | 387 |
| `components/categorize-actions.test` | 16 | 16 | 217 | 202 |
| `components/categorize-banner.test` | 21 | 20 | 293 | 295 |
| `components/categorize-dialog.test` | 9 | 8 | 162 | 136 |
| `components/category-delete-dialog.test` | 4 | 4 | 91 | 73 |
| `components/category-select.test` | 9 | 9 | 121 | 100 |
| `components/command-error-alert.test` | 8 | 8 | 40 | 40 |
| `components/csv-layouts-card.test` | 12 | 12 | 231 | 197 |
| `components/import-controls.test` | 38 | 38 | 736 | 694 |
| `components/model-builds-section.test` | 43 | 43 | 531 | 486 |
| `components/nickname-rule-fields.test` | 4 | 4 | 67 | 51 |
| `components/ollama-card.test` | 26 | 26 | 372 | 341 |
| `components/recovery-codes.test` | 3 | 3 | 42 | 42 |
| `components/release-notes-dialog.test` | 9 | 9 | 152 | 138 |
| `components/rename-dialog.test` | 29 | 28 | 530 | 461 |
| `components/text-size-card.test` | 3 | 3 | 40 | 40 |
| `components/update-banner.test` | 6 | 6 | 90 | 80 |
| `hooks/use-job-status.test` | 2 | 2 | 64 | 50 |
| `hooks/use-text-size.test` | 7 | 7 | 76 | 76 |
| `lib/backup-format.test` | 2 | 2 | 15 | 15 |
| `lib/commands.test` | 11 | 5 | 423 | 36 |
| `lib/job-label.test` | 9 | 9 | 20 | 20 |
| `lib/money.test` | 1 | 1 | 8 | 8 |
| `lib/nickname-errors.test` | 7 | 7 | 28 | 28 |
| `lib/query-keys.test` | 11 | 11 | 45 | 45 |
| `pages/accounts.test` | 9 | 9 | 118 | 97 |
| `pages/categories.test` | 21 | 21 | 322 | 287 |
| `pages/nicknames.test` | 30 | 31 | 600 | 550 |
| `pages/review.test` | 32 | 32 | 643 | 616 |
| `pages/settings.test` | 24 | 24 | 283 | 252 |
| `pages/setup.test` | 6 | 6 | 117 | 121 |
| `pages/startup-problem.test` | 8 | 8 | 107 | 121 |
| `pages/transactions.test` | 25 | 24 | 501 | 459 |
| `pages/unlock.test` | 17 | 17 | 236 | 232 |
| **Total (compared)** | **526** | **517** | **8,512** | **7,363** |

New since the baseline, not compared: `lib/fake-backend.test` (8 tests, 60 lines; #220) and `scripts/verify/xvfb.test` (3 tests, 39 lines; #243, outside `src/`). Removed: none.

## Mutation scores (`cargo-mutants` 27.1.0)

Same method as the baseline: `cargo mutants --in-place --file src/<module>.rs` in `src-tauri/`, one module at a time. **Score** = caught / (caught + missed); **strict** = caught / (caught + missed + timeout), the baseline table's "Score". Unviable mutants are left out. Full runs at `c91bfe0`. After the test commit (`d67333e`), the changed code ran again: all of `csv_import`, `ledger` and `categorize`, and the functions the new tests cover in `nicknames` (`days_from_iso`), `ollama` (`Ollama::json`), `startup` (`blocked_text`) and `updates` (`Checking`'s drop). `money` is `money.rs` plus `types/money.rs`, as in #238.

"Before" is the baseline row, or for a module without one the "after" row of its seam PR. `clock`, `backup` and `startup` had no score before (#283 did not run the tool), so they have no earlier score to compare against.

| Module | Before (caught / missed / timeout) | Before score (strict) | Mutants | Caught | Missed | Timeout | Unviable | Score (strict) |
|---|---|---|---|---|---|---|---|---|
| `ofx` | baseline 38 / 0 / 1 | 100 % (97.4 %) | 32 | 28 | 0 | 1 | 3 | 100 % (96.6 %) |
| `csv_import` | baseline 99 / 1 / 0 | 99.0 % (99.0 %) | 92 | 81 | 0 | 0 | 11 | 100 % (100 %) |
| `imports` | baseline 42 / 3 / 0 | 93.3 % (93.3 %) | 77 | 55 | 0 | 0 | 22 | 100 % (100 %) |
| `nicknames` | baseline 43 / 0 / 0 | 100 % (100 %) | 118 | 105 | 0 | 0 | 13 | 100 % (100 %) |
| `categorize` | baseline 44 / 1 / 8 | 97.8 % (83.0 %) | 70 | 45 | 0 | 6 | 19 | 100 % (88.2 %) |
| `spending` | baseline 3 / 0 / 0 | 100 % (100 %) | 5 | 4 | 0 | 0 | 1 | 100 % (100 %) |
| `transactions` | baseline 41 / 1 / 0 | 97.6 % (97.6 %) | 46 | 44 | 0 | 0 | 2 | 100 % (100 %) |
| `review` | baseline 7 / 0 / 0 | 100 % (100 %) | 11 | 10 | 0 | 0 | 1 | 100 % (100 %) |
| `ledger` | #279 10 / 0 / 4 | 100 % (71.4 %) | 16 | 8 | 0 | 4 | 4 | 100 % (66.7 %) |
| `money` | #238 33 / 0 / 0 | 100 % (100 %) | 33 | 33 | 0 | 0 | 0 | 100 % (100 %) |
| `builds` | #282 50 / 2 / 0 | 96.2 % (96.2 %) | 61 | 50 | 2 | 0 | 9 | 96.2 % (96.2 %) |
| `updates` | #282 38 / 4 / 0 | 90.5 % (90.5 %) | 57 | 39 | 1 | 0 | 17 | 97.5 % (97.5 %) |
| `ollama` | #282 45 / 2 / 1 | 95.7 % (93.8 %) | 66 | 45 | 2 | 1 | 18 | 95.7 % (93.8 %) |
| `clock` | none | | 3 | 3 | 0 | 0 | 0 | 100 % (100 %) |
| `backup` | none | | 76 | 55 | 6 | 0 | 15 | 90.2 % (90.2 %) |
| `startup` | none | | 25 | 19 | 0 | 0 | 6 | 100 % (100 %) |

No score is below its before score and no module has more timeouts than before. Strict scores for `ofx` and `ledger` are lower only because each has fewer mutants around the same timeouts. Amount parsing moved from `ofx` to `money`. `ledger` has two fewer caught mutants than in #279, because #219 moved its SQL to `query!`.

### Baseline misses

| Mutant | Now |
|---|---|
| `imports` `MAX_FILE_BYTES` `*` to `+`, twice | **Caught.** `import_path_checks_extension_size_and_readability` now writes literal 10 MiB and 10 MiB + 1 byte files: the first passes the size check, the second does not. |
| `imports` `>` to `>=` in `import_path` | **Caught**, by the same exactly-10-MiB file. |
| `csv_import` `>` to `>=` in `Records::line_at` (equivalent) | **Gone.** `line_at` now counts the possibly empty slice and keeps `counted` with `max`, so the equivalent comparison no longer exists. |
| `transactions` delete the leap-year arm in `is_date` | **Caught** since #279. |
| `categorize` `<` to `<=` in `user_prompt` | **Caught** since #287. |

### Surviving mutants since the baseline

Fixed with a test or a rewrite in this ticket:

| Mutant | Fix |
|---|---|
| `csv_import.rs` `<` to `<=` in `Row::amount` (equivalent: negating 0 is 0) | Rewritten as `checked_abs`; the comparison is gone. |
| `ollama.rs` `>` to `>=` in `Ollama::json` | `a_body_of_exactly_the_limit_is_read`: a body of exactly `MAX_BODY` bytes is read. |
| `startup.rs` `blocked_text` returns `String::new()` or `"xyzzy"` | `outcome_maps_each_startup_problem` now asserts the literal text instead of calling `blocked_text`. |
| `updates.rs` `==` to `!=` in `Checking`'s drop | `a_finished_check_unmarks_only_its_own_database`: two checks in flight, the first ends, only its database is unmarked. |
| `nicknames.rs` `-` to `/` in `days_from_iso` (timeout) | Its own test failed at once, but a `ledger` property test spent over 60 s shrinking. `testkit::proptest_config` now stops shrinking after 10 s, so the mutant is caught. |

Still open, each with its reason:

| Mutant | Reason |
|---|---|
| `builds.rs:168:44` `+` to `-` and to `*` in `build_plan` (from #279) | The summed message cost only matters at the window's edge; `fit` owns that decision and is tested with given costs, and the build tests' examples fit either way. |
| `ollama.rs:401:29` `>` to `==` and to `>=` in `Ollama::stream` | Zeni checks the line limit on the unterminated tail at each chunk edge. The TCP stack sets the edges, so no test can place one at exactly 1 MiB. One byte either side of 1 MiB is harmless. |
| `updates.rs:117:5` `launch_check` does nothing | The real-network entry point. By the ports rule, tests call `launch_with` with a fake `ReleaseSource`, never GitHub. |
| `backup.rs:148:23` match guard `AlreadyExists` to `false` | Equivalent: a name clash falls to the next arm, where the target exists, so the result is still `Ok(false)`. |
| `backup.rs:148:23` guard to `true`, `148:36` `==` to `!=`, `150:19` guard to `true` or `false`, delete `!` | Only differ when the filesystem refuses hard links (FAT). Tests run where hard links work, and the FAT fallback is a marked shortcut. |

### Timeouts

| Module | Timeouts | Which |
|---|---|---|
| `ofx` | 1 (baseline 1) | `ofx.rs:43:28` `+` to `-` in `parse`: stalls the parser, as at the baseline. |
| `categorize` | 6 (baseline 8) | `rows` returns `Ok(vec![])`; `categorize_rows` returns three `Ok((None, …))` forms; the `retried` match guard to `false` at `:218` and `:222` (endless retry). Job-level tests wait on the job instead of failing fast. |
| `ledger` | 4 (#279: 4) | `account_scope` returns `Ok(None)`, `Ok(Some(0))` or `Ok(Some(-1))`; `rows` returns `Ok(vec![])`. The job tests that read through them wait. |
| `ollama` | 1 (#282: 1) | `Ollama::client` returns a default client, which has no timeout, so the silent-server test waits forever. |
