# Driving the real app (verify-zeni)

For the verifier and anyone who wants to see the real debug build driven end to end. Linux only: Ubuntu 24.04 and Pop!_OS 24.04.

## Install the tools

```sh
sudo apt install webkit2gtk-driver xdotool xvfb
cargo install tauri-driver --locked
pnpm install   # brings webdriverio, a devDependency used only by scripts/verify
```

`tauri-driver` is a tool, not a project dependency.

- Each run starts its own virtual X server (`Xvfb`, on a free display it picks).
  - The app, its native file picker and `xdotool` run there.
  - The run stops the server at the end, also on error.
- `xdotool` types the seed file's path into that picker only.
  - Nothing reaches your desktop.
  - The desktop never asks to grant keyboard and mouse control.
  - You can keep working during a run.

## Run

```sh
node scripts/verify/run.ts <ticket>
```

The script does these steps:
- It builds the debug app.
- It makes a throwaway data folder.
- It completes setup with a test-only password.
- It imports the 1,200-row fake file from `scripts/seed-dev.sh`.
- It screenshots and times every page at 1200x720 and 1920x1080 into `snapshots/t<ticket>/`.

It never touches your real database or keyring item. See `.claude/skills/verify-zeni/SKILL.md` and `CONSTRAINTS.md`.

`scripts/verify/preflight.sh` lists any missing tool by name. Self-test: `scripts/verify/preflight.test.sh`.
