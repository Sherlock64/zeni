#!/usr/bin/env bash
set -uo pipefail
root=$(git rev-parse --show-toplevel) && cd "$root" || exit 2
mode=${1:-}; shift || true
[[ $mode == task || $mode == integration ]] || { echo "usage: $0 task|integration [args]" >&2; exit 2; }

targets() {
  local f m
  { git diff origin/main --name-only; git ls-files --others --exclude-standard; } | sort -u | while read -r f; do
    case $f in
      src-tauri/migrations/*) echo "--rust db::" ;;
      src-tauri/src/lib.rs | src-tauri/src/main.rs) ;;
      src-tauri/src/*.rs)
        m=${f#src-tauri/src/}; m=${m%.rs}; m=${m%/mod}; echo "--rust ${m//\//::}::" ;;
      src/types/*) ;;
      src/*.ts | src/*.tsx)
        m=${f%.*}; echo "--ts ${m%.test}" ;;
    esac
  done | sort -u
}

if [[ $mode == task && $# -eq 0 ]]; then
  # shellcheck disable=SC2046 # word-split "--flag value" pairs on purpose
  set -- $(targets)
fi

log=$(mktemp)
if scripts/check.sh "$mode" "$@" >"$log" 2>&1; then
  echo "PASS: check.sh $mode $*"
  rm -f "$log"
else
  code=$?
  echo "FAIL: check.sh $mode $* (exit $code). Last 40 lines; full log: $log"
  tail -n 40 "$log"
  exit "$code"
fi
