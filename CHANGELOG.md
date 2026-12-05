# Changelog

## Unreleased

- Internal: a final test audit (`docs/test-audit.md`) compares the test suites and mutation scores with the Foundations baseline, and new tests close the gaps it found; nothing changes in the app (#222).
- Internal: the door label check no longer blocks a pull request opened with its label; nothing changes in the app (#284).
- Internal: the ledger's SQL is checked at compile time against the database schema; nothing changes in the app (#219).
- Internal: the rules after each Ollama reply in a categorize run (save, retry, couldn't categorize, stop) are pure functions the run loop applies; nothing changes in the app (#152).
- Internal: import decisions (duplicates, suspected duplicates, balance check) are a pure plan the database code applies; nothing changes in the app (#150).
- Internal: queries read in more than one component share one set of options, and the Nicknames and Transactions pages keep their data logic in a hook each; nothing changes in the app (#221).
- Internal: the update check and the Ollama client sit behind two traits, so their tests run against fakes; nothing changes in the app (#218).
- Internal: property tests with random inputs check amount parsing, ledger totals and the import plan; nothing changes in the app (#154).
- Internal: backups and the update check read the date and time from one clock instead of the database; nothing changes in the app (#217).
- Internal: transactions, spending, review, model builds and categorize runs read transactions through one ledger module; nothing changes in the app (#149).
- Internal: nickname matching and the stale check are pure functions the database code calls; nothing changes in the app (#151).
- Internal: UI tests and snapshots share one stateful fake backend, and UI tests check what the user sees instead of which command ran; nothing changes in the app (#220).
- Internal: Rust tests build their databases and raw rows with one shared test kit; nothing changes in the app (#148).
- Internal: CI builds the `.deb` on pushes to `main` too, so pull requests reuse its cached release dependencies instead of recompiling them; nothing changes in the app (#213).
- Internal: the factory digest reports exact cost per model, per role and per merged ticket, in tokens and API dollars; nothing changes in the app (#249).
- A stopped categorize run now lists Ollama's error in its summary, after the counts, instead of a separate alert; "Settings" in the larger-than-window hint is a link (#196).
- Internal: OFX and CSV amounts are now read by one shared parser into a checked money type; nothing changes in the app (#147).
- The factory's verifier can now drive the real app on a throwaway database seeded with 1,200 fake transactions (`verify-zeni`, #132).
- Internal: the verifier now runs the app on its own virtual display (Xvfb), so the desktop no longer asks to grant keyboard and mouse control during a run (#243).
- Internal: the nickname dialog tests no longer print React act(...) warnings (#202).
- Internal: the UI tests no longer print React act(...) warnings, and `scripts/check.sh` rejects `vi.waitFor` in them (#230).

## 7.2.1

- Internal: the backend's shared types are split into one file per domain; nothing changes in the app.
- Deleting a category now also refreshes the Review page and its count.
- Settings now marks each model build's issues (larger than Ollama's window, out of date) with a warning pill that opens the details, and suggests a rebuild.
- When Ollama doesn't answer within 2 minutes, categorizing stops at once with a hint to restart Ollama, and says when the active build is larger than Ollama's window.

## 7.2.0

- Ollama job messages are clearer, with a link to Settings and Try again on Transactions.
- Model builds now hold only as many examples as fit Ollama's context window, so categorizing no longer stalls on a large build; a new checkbox in Settings lets builds go past the window for larger Ollama setups.
- Release notes offer Try again when they fail to load.
- Progress bars and the note field now follow the app theme.
- Screen readers hear when a link opens your browser, and the update button now reads "Download Zeni <version>".
- "Select all like this" on Review shows on hover or focus.
- General hardening and test fixes.

## 7.1.0

- Screen readers now hear when an update is available and when release notes load.
- Settings > About offers Try again when the update status fails to load.
- On narrow windows the Transactions description tooltip shows category, balance and type.
- Settings no longer shows the Error handling test card.
- General hardening and test fixes.

## 7.0.0

- Zeni is now a `.deb` package you install from GitHub Releases, with a new green Z icon.
- Zeni tells you when an update is out, with Download and Dismiss on a banner. Settings > About checks on demand and turns the daily check off.
- Zeni backs up your data before a newer version changes it. Those "Before update" backups are never deleted.
- If that backup fails, Zeni stops and lets you retry or continue without it.
- Zeni refuses data from a newer Zeni, changes nothing and says which version to install.
- A "What's new" dialog shows these notes once after an update, and again from Settings > About.
- Removing the package never deletes your data, and purging tells you where it is.
