---
name: verify-zeni
description: Drive the real Zeni debug build with tauri-driver and webdriverio on a throwaway, seeded data folder, and capture screenshots and page timings at 1200x720 and 1920x1080. Use as the /go verifier to check a ticket's runtime criteria in the real app.
---

# verify-zeni

From the worktree root:

```sh
node scripts/verify/run.ts <ticket>            # builds first: pnpm tauri build --debug --no-bundle
node scripts/verify/run.ts <ticket> --no-build # reuse src-tauri/target/debug/zeni
```

It does these steps in order:
1. Build the debug app. It embeds the frontend, so it needs no dev server and no port 1420.
2. Run `scripts/verify/preflight.sh`.
3. Write the seed file with `scripts/seed-dev.sh` (1,200 fake OFX rows, same bytes every run).
4. Start a private `Xvfb` display.
5. Start `tauri-driver` on port 4444 with `DISPLAY` set to that display, `XDG_DATA_HOME` pointing at a fresh temp folder and `GDK_BACKEND=x11`.
6. Complete setup with the dev password.
7. Click **Import file** and type the seed path into the native picker with `xdotool` (Ctrl+L, path, Enter).
8. Visit every page at 1200x720 and 1920x1080.

Output goes in `snapshots/t<ticket>/`:
- `<page>-<size>.png`
- `verify-report.json` (import summary and per-page timings)
- `failure.png` on a crash

It fails if the real database file's hash changed.

## Safety

- The binary must be `src-tauri/target/debug/zeni`: only debug builds use `dev/zeni.db` and the keyring item tagged `zeni-dev` (`db.rs`, `keyring.rs`).
- The data folder is a throwaway under the system temp dir, never `~/.local/share/com.sherlock64.zeni`.
  - The preflight refuses the real folder.
  - Setup does replace the `zeni-dev` keyring item (dev data only).
- The dev master password is `zeni-dev-verify-pw`. It is test-only, for the throwaway database. Never use a real password.
- Shortcut: the debug-binary guard protects the real keyring item. The run does not read it back, because no keyring tool is installed. Revisit if a read-only keyring check becomes available.

## Needs

`tauri-driver`, `WebKitWebDriver`, `xdotool`, `Xvfb` and `webdriverio` (installed by `pnpm install`). Install steps are in `docs/verify.md`.
- The preflight names each missing tool.
- Run one at a time (port 4444).
- The run uses its own `Xvfb` display and stops it at the end, so the user can keep using the keyboard and mouse.

## Beyond the built-in pages

For a ticket's own criteria, copy `scripts/verify/run.ts` into `snapshots/t<ticket>/` (gitignored), adjust the import paths, and add the steps after the import. Real-app screenshots stay local.
