#!/usr/bin/env bash
set -uo pipefail
export LC_ALL=C
cd "$(git rev-parse --show-toplevel)" || exit 2
base=$(git merge-base HEAD origin/main) || { echo "no merge base with origin/main" >&2; exit 2; }

failed=0
results=()

step() {
  local label=$1 outcome=pass
  shift
  "$@" || { outcome=fail; failed=1; }
  echo "CHECK $label: $outcome"
  results+=("$outcome"$'\t'"$label")
}

untracked() { git ls-files -z --others --exclude-standard -- "$@" | sort -z; }

tree_sha() {
  {
    git diff --binary --no-color --no-ext-diff "$base" -- "$@"
    untracked "$@" | while IFS= read -r -d '' f; do printf '%s\0' "$f"; cat -- "$f"; done
  } | sha256sum | cut -d' ' -f1
}

dep_lines() {
  if [[ $1 == cargo ]]; then
    awk '/^[[:space:]]*\[/ { sec = ($0 ~ /dependencies/) ? $0 : ""; next }
         sec != "" && /^[[:space:]]*[^#[:space:]]/ { print sec "\t" $0 }'
  else
    awk '/^  "(dependencies|devDependencies)"[[:space:]]*:/ { if ($0 ~ /}/) { sub(/,[[:space:]]*$/, ""); print } else sec = $1; next }
         sec != "" && /^  [}\]]/ { sec = ""; next }
         sec != "" { sub(/,[[:space:]]*$/, ""); print sec "\t" $0 }'
  fi
}

policy() {
  local ok=0 f kind
  while IFS= read -r -d '' f; do
    echo "POLICY FAIL: applied migration changed $f"; ok=1
  done < <(git diff -z --no-renames --name-only --diff-filter=DMT "$base" -- src-tauri/migrations/)

  while IFS= read -r f; do
    echo "POLICY FAIL: duplicate migration number $f (renumber yours one past the highest)"; ok=1
  done < <(find src-tauri/migrations -maxdepth 1 -name '*.sql' -printf '%f\n' 2>/dev/null | grep -o '^[0-9]*' | sort | uniq -d)

  if [[ ${ZENI_DEPS_APPROVED:-} != 1 ]]; then
    for f in src-tauri/Cargo.toml package.json; do
      kind=npm; [[ $f == *.toml ]] && kind=cargo
      if [[ -n $(comm -3 <(git show "$base:$f" 2>/dev/null | dep_lines $kind | sort) \
                         <(cat -- "$f" 2>/dev/null | dep_lines $kind | sort)) ]]; then
        if [[ $mode == task ]]; then
          echo "POLICY NOTE: dependency change $f (gated in integration)"
        else
          echo "POLICY FAIL: dependency change $f"; ok=1
        fi
      fi
    done
  fi

  if [[ ${ZENI_SUPPRESSIONS_APPROVED:-} != 1 ]]; then
    while IFS= read -r f; do
      echo "POLICY FAIL: new suppression $f"; ok=1
    done < <({
      suppressions 'src-tauri/*.rs' -- '#[allow(' '#![allow(' '#[ignore'
      suppressions 'src/*.ts' 'src/*.tsx' ':!src/components/ui/' ':!src/types/bindings/' -- \
        'eslint-disable' '@ts-ignore' '@ts-expect-error' '@ts-nocheck' '.skip(' '.only(' 'it.todo('
    } | sort -u)
  fi

  while IFS= read -r f; do
    echo "POLICY FAIL: $f"; ok=1
  done < <(rules)

  while IFS= read -r f; do
    echo "POLICY FAIL: comment $f"; ok=1
  done < <(comments)
  return $ok
}

comments() {
  local keep='@ts-expect-error|@ts-ignore|eslint-disable|biome-ignore|prettier-ignore|/// <reference|@vitest-environment|float-ok'
  local ex=(':!src/types/bindings/' ':!src/components/ui/' ':!src/hooks/use-mobile.ts' ':!src-tauri/migrations/')
  {
    git grep --untracked -nIE -e '(^|[^:"'"'"'`])//|/\*' -- 'src-tauri/src/*.rs' 'src/*.ts' 'src/*.tsx' 'src/*.css' "${ex[@]}" |
      grep -vE '^[^:]+:[0-9]+:[[:space:]]*///([^/]|$)'
    git grep --untracked -nIE -e '^[[:space:]]*#' -- '*.sh' '*.yml' '*.toml' "${ex[@]}" |
      grep -vE '^[^:]+:[0-9]+:[[:space:]]*(#!|# shellcheck)'
  } | grep -vE "^[^:]+:[0-9]+:.*($keep)" | cut -d: -f1,2
  git ls-files -z --cached --others --exclude-standard -- 'src-tauri/src/*.rs' | xargs -0 -r awk '
    function flush(file, n, a, i) { n = split(held, a, " "); for (i = 1; i <= n; i++) print file ":" a[i]; held = "" }
    FNR == 1 { if (held != "") flush(prev); ts = it = at = 0; prev = FILENAME }
    END { if (held != "") flush(prev) }
    at { if (/\]$/) at = 0; next }
    /^[[:space:]]*\/\/\/([^\/]|$)/ { held = held " " FNR; next }
    /^#\[(derive\(.*TS|ts\()/ { it = 1; next }
    /^[[:space:]]*#\[/ { if (!/\]$/) at = 1; next }
    {
      top = /^[^[:space:]}]/
      if (held != "" && !(top ? it : ts)) flush(FILENAME)
      held = ""
      if (top) { ts = it; it = 0 }
    }'
}

rule() {
  local msg=$1 re=$2
  shift 2
  git grep --untracked -nIE -e "$re" -- "$@" | grep -v 'float-ok' | cut -d: -f1,2 | sed "s|^|$msg |"
}

rules() {
  rule "float type (money is integer cents)" '\bf(32|64)\b' 'src-tauri/src/*.rs'
  rule "amount parsing outside money.rs (use parse_amount)" 'checked_mul\(100\)' 'src-tauri/src/*.rs' ':!src-tauri/src/money.rs'
  rule "backend call outside src/lib/commands.ts" '@tauri-apps/api/core' 'src/*.ts' 'src/*.tsx' ':!src/lib/commands.ts'
  rule "commands module mocked in a test (use the fake backend)" 'vi\.mock\(["'"'"']@/lib/commands' 'src/*.ts' 'src/*.tsx'
  rule "raw colour (use theme tokens)" \
    '-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-[0-9]{2,3}\b|#[0-9a-fA-F]{6}\b' \
    'src/*.tsx' ':!src/components/ui/'
  rule "console.log" 'console\.log' 'src/*.ts' 'src/*.tsx'
  rule "vi.waitFor in a UI test (use waitFor from @testing-library/react)" 'vi\.waitFor\(' 'src/*.ts' 'src/*.tsx'
  rule "invalidateQueries outside src/lib (use invalidate(change))" 'invalidateQueries\(' 'src/*.ts' 'src/*.tsx' ':!src/lib/'
  rule "type outside the type modules" '^(export )?(declare )?(type [A-Za-z_][A-Za-z0-9_]*.*=|interface [A-Za-z_])|\}: \{' \
    'src/*.ts' 'src/*.tsx' ':!src/types/' ':!src/components/ui/' ':!src/hooks/use-mobile.ts' ':!*.test.ts' ':!*.test.tsx'
  rule "type outside the type modules" '^pub (struct|enum|type) ' 'src-tauri/src/*.rs' ':!src-tauri/src/types/' \
    ':!src-tauri/src/keyring.rs' ':!src-tauri/src/testkit.rs'
  rule "first-account guess (the import account comes from the user or the file)" 'MIN\(id\) FROM accounts' \
    'src-tauri/src/*.rs' ':!src-tauri/src/ledger.rs'
  rule "reqwest outside the network ports (use OllamaClient or ReleaseSource)" '\breqwest::' \
    'src-tauri/src/*.rs' ':!src-tauri/src/ollama.rs' ':!src-tauri/src/updates.rs'
  rule "SQL reads the clock (use the Clock port)" "'[Nn][Oo][Ww]'" 'src-tauri/src/*.rs'
  raw_rows_in_tests
}

raw_rows_in_tests() {
  local f all
  while IFS= read -r -d '' f; do
    all=0; [[ $f == */import_acceptance_tests.rs ]] && all=1
    awk -v f="$f" -v all=$all '
      /^#\[cfg\(test\)\]/ { t = 1 }
      match($0, /fn [a-z0-9_]+/) { name = substr($0, RSTART + 3, RLENGTH - 3) }
      (t || all) && /INSERT INTO raw_transactions/ && name != "imports_schema_protects_raw_rows" {
        print "raw row insert in a test (use the test kit) " f ":" NR }' "$f"
  done < <(git ls-files -z --cached --others --exclude-standard -- 'src-tauri/src/*.rs' \
             ':!src-tauri/src/testkit.rs' ':!src-tauri/src/db.rs')
}

suppressions() {
  local spec=() pats=() p
  while [[ $1 != -- ]]; do spec+=("$1"); shift; done
  shift
  for p; do pats+=(-e "$p"); done
  git diff -U0 --no-color --no-ext-diff --src-prefix=a/ --dst-prefix=b/ "$base" -- "${spec[@]}" | awk '
    /^\+\+\+ / { f = substr($0, 7); next }
    /^\+/ { print f "\t" substr($0, 2) }' | grep -F "${pats[@]}" | cut -f1
  untracked "${spec[@]}" | xargs -0 -r grep -lF "${pats[@]}" --
}

sqlx_check() (
  cd src-tauri || exit 1
  dir=$(mktemp -d) || exit 1
  trap 'rm -rf "$dir"' EXIT
  export DATABASE_URL="sqlite://$dir/sqlx.db"
  cargo sqlx database create && cargo sqlx migrate run >/dev/null && cargo sqlx prepare --check
)

fast() {
  step policy policy
  step "pnpm exec tsc" pnpm exec tsc
  step "cargo fmt --check" bash -c 'cd src-tauri && cargo fmt --check'
  step "cargo sqlx prepare --check" sqlx_check
  step "cargo clippy --locked --all-targets -- -D warnings" bash -c 'cd src-tauri && cargo clippy --locked --all-targets -- -D warnings'
  local board=(tools/factory-board/*.check.js)
  [[ -e ${board[0]} ]] && step "factory board self-checks" node --test "${board[@]}"
  [[ -e .claude/factory/tools/worktree-check.test.sh ]] && step "worktree check self-test" .claude/factory/tools/worktree-check.test.sh
  [[ -e .claude/factory/tools/runlog.test.sh ]] && step "run log self-test" .claude/factory/tools/runlog.test.sh
  [[ -e .claude/factory/tools/tally.test.sh ]] && step "tally self-test" .claude/factory/tools/tally.test.sh
  return 0
}

light_path() {
  case $1 in
    docs/* | plans/* | .claude/* | tools/factory-board/* | LICENSE) return 0 ;;
    CHANGELOG.md | */*) return 1 ;;
    *.md) return 0 ;;
  esac
  return 1
}

scope() {
  local f n=0 full=0 from=${1:-$base}
  while IFS= read -r -d '' f; do
    light_path "$f" || full=1
    n=$((n + 1))
  done < <(git diff -z --no-renames --name-only "$from" 2>/dev/null; untracked)
  ((n && !full)) && echo light || echo full
}

branch_ticket() {
  local b
  b=$(git symbolic-ref -q --short HEAD) ||
    b=$(git for-each-ref --points-at HEAD --format='%(refname:lstrip=3)' 'refs/remotes/origin/t[0-9]*' | head -1)
  [[ $b =~ (^|/)t([0-9]+)- ]] && echo "t${BASH_REMATCH[2]}"
}

usage() {
  cat >&2 <<'EOF'
Usage: scripts/check.sh fast
       scripts/check.sh task [--rust <cargo test filter>]... [--ts <vitest path or pattern>]...
       scripts/check.sh integration [--evidence snapshots/t<issue>/evidence.yaml]
       scripts/check.sh fresh snapshots/t<issue>/evidence.yaml
       scripts/check.sh scope [<commit>]
Overrides: ZENI_DEPS_APPROVED=1, ZENI_SUPPRESSIONS_APPROVED=1 (only for what the user approved).
EOF
  exit 2
}

q() { local s=${1//\'/\'\'}; printf "'%s'" "$s"; }

write_evidence() {
  local path=$1 tmp r f
  mkdir -p "$(dirname "$path")"
  tmp=$(mktemp "$path.XXXXXX")
  {
    echo "version: $(basename "$(dirname "$path")")"
    echo "base_ref: $base"
    echo "head_ref: $(git rev-parse HEAD)"
    echo "diff_sha256: $(tree_sha)"
    echo "generated_at: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
    echo "changed_files:"
    { git diff -z --no-renames --name-only "$base"; untracked; } | sort -zu |
      while IFS= read -r -d '' f; do echo "  - $(q "$f")"; done
    echo "test_results:"
    for r in "${results[@]}"; do
      echo "  - command: $(q "${r#*$'\t'}")"
      echo "    outcome: ${r%%$'\t'*}"
    done
    [[ -f $path ]] && sed -En '/^(runtime|review):/,$p' "$path"
  } >"$tmp"
  mv "$tmp" "$path"
  echo "evidence written: $path"
}

mode=${1:-}
shift || true
case $mode in
  fast) fast ;;
  scope) (($# <= 1)) || usage; scope "$@" ;;
  task)
    rust=() ts=()
    while (($#)); do
      case $1 in
        --rust) [[ -n ${2:-} ]] || usage; rust+=("$2"); shift 2 ;;
        --ts) [[ -n ${2:-} ]] || usage; ts+=("$2"); shift 2 ;;
        *) usage ;;
      esac
    done
    fast
    for r in "${rust[@]}"; do step "cargo test --locked $r" bash -c 'cd src-tauri && cargo test --locked "$1"' _ "$r"; done
    ((${#ts[@]})) && step "pnpm test ${ts[*]}" pnpm test "${ts[@]}"
    ((${#rust[@]} + ${#ts[@]})) || echo "no --rust or --ts filters given: ran fast checks only"
    ;;
  integration)
    evidence=
    if (($#)); then
      [[ $1 == --evidence && -n ${2:-} ]] || usage
      evidence=$2
    fi
    fast
    before=$(tree_sha src/types/bindings)
    step "cargo test --locked" bash -c 'cd src-tauri && cargo test --locked'
    step "pnpm test" pnpm test
    step "bindings freshness" test "$(tree_sha src/types/bindings)" = "$before"
    for t in scripts/check.test.sh scripts/release-check.test.sh scripts/verify/preflight.test.sh; do [[ -e $t ]] && step "$t" "$t"; done
    [[ -n $evidence ]] && write_evidence "$evidence"
    ;;
  fresh)
    [[ -n ${1:-} ]] || usage
    path=$1
    [[ -f $path ]] || { echo "STALE (no manifest at $path)"; exit 1; }
    ticket=$(sed -n 's/^version: *//p' "$path") mine=$(branch_ticket)
    [[ $ticket == "$mine" ]] || { echo "FAILED (manifest is for $ticket, branch is ${mine:-none})"; exit 1; }
    want=$(sed -n 's/^diff_sha256: *//p' "$path")
    [[ $want == "$(tree_sha)" ]] || { echo STALE; exit 1; }
    outcomes=$(sed -n '/^test_results:/,/^[^ ]/s/^ *outcome: *//p' "$path")
    [[ -n $outcomes && -z $(grep -vx pass <<<"$outcomes") ]] || { echo FAILED; exit 1; }
    while read -r c o; do
      case $o in
        pass) ;;
        open) echo "OPEN runtime criterion $c" ;;
        *) echo "FAILED runtime criterion $c ($o)"; exit 1 ;;
      esac
    done < <(awk '/^runtime:/ { r = 1; next } /^[^ ]/ { r = 0 } r && /criterion:/ { c = $NF } r && /outcome:/ { print c, $NF }' "$path")
    echo FRESH
    ;;
  *) usage ;;
esac
exit $failed
