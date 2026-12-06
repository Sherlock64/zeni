#!/usr/bin/env bash
set -uo pipefail
data_home=${1:-} binary=${2:-}
fail=0
bad() { echo "PREFLIGHT FAIL: $*" >&2; fail=1; }

for tool in tauri-driver WebKitWebDriver xdotool; do
  command -v "$tool" >/dev/null || bad "missing tool: $tool"
done
command -v Xvfb >/dev/null || bad "missing tool: Xvfb (apt install xvfb)"
[[ -d node_modules/webdriverio ]] || bad "missing tool: webdriverio (run pnpm install)"

real=${HOME:-/nonexistent}/.local/share
[[ -n $data_home ]] || bad "no data home given"
if [[ -n $data_home ]]; then
  [[ $(realpath -m "$data_home") != "$(realpath -m "$real")" && $(realpath -m "$data_home") != "$(realpath -m "$real/com.sherlock64.zeni")" ]] \
    || bad "data home $data_home is the real data folder"
  [[ ${data_home%/} == "${XDG_DATA_HOME:-$real}" ]] && bad "data home is the current XDG_DATA_HOME; use a throwaway folder"
fi
[[ $binary == */target/debug/* && -x $binary ]] || bad "app binary $binary is not an executable debug build (target/debug)"
exit $fail
