#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
a() {
  printf '{"type":"assistant","requestId":"%s","timestamp":"%s","gitBranch":"%s","message":{"model":"%s","usage":{"input_tokens":%s,"cache_creation_input_tokens":%s,"cache_creation":{"ephemeral_1h_input_tokens":%s,"ephemeral_5m_input_tokens":0},"cache_read_input_tokens":%s,"output_tokens":%s},"content":[]}}\n' "$@"
}
u() {
  printf '{"type":"user","timestamp":"%s","gitBranch":"%s","message":{"content":"%s"}}\n' "$@"
}
mkdir -p "$tmp/p/-x-zeni/s1/subagents" "$tmp/p/-x-zeni-wt"
{
  u 2026-12-01T10:00:00Z t42-thing '<system-reminder>hi</system-reminder>\n/ticket 42'
  a r1 2026-12-01T10:00:01Z t42-thing claude-opus-5-5 1000000 1000000 1000000 1000000 1000000
  a r1 2026-12-01T10:00:01Z t42-thing claude-opus-5-5 1000000 1000000 1000000 1000000 1000000
  a r2 2026-12-03T10:00:00Z t42-thing claude-opus-5-5 1000000 0 0 0 0
} >"$tmp/p/-x-zeni/s1.jsonl"
a r3 2026-12-01T11:00:00Z t42-thing claude-haiku-5-5 1000000 0 0 0 1000000 >"$tmp/p/-x-zeni/s1/subagents/agent-1.jsonl"
printf '{"agentType":"checker"}\n' >"$tmp/p/-x-zeni/s1/subagents/agent-1.meta.json"
{
  u 2026-12-01T12:00:00Z main 'hello there'
  a r4 2026-12-01T12:00:01Z main claude-sonnet-5-5 1000000 0 0 0 1000000
} >"$tmp/p/-x-zeni-wt/s2.jsonl"
python3 -I "$here/retro.py" --since 2026-12-01 --until 2026-12-02 --projects "$tmp/p" --data "$tmp/d.json" >/dev/null
python3 -I - "$tmp/d.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
t = d["total"]
def check(ok, what):
    if not ok:
        sys.exit(f"FAIL: {what}\n{json.dumps(d, indent=1)}")
check(t["sessions"] == 2, "two sessions in the window")
check(t["by_role"] == {"ticket": 32.8, "chat": 12.0}, "roles: /ticket past a reminder, chat otherwise; request logged twice counted once; out-of-window request dropped")
check(t["by_model"] == {"claude-opus-5-5": 32.2, "claude-sonnet-5-5": 12.0, "claude-haiku-5-5": 0.6}, "per-model dollars incl. subagent")
check(t["by_ticket"] == {"42": 32.8}, "ticket from the t<n>- branch")
check(d["sessions"][0]["subagents_usd"] == {"checker": 0.6}, "subagent type from meta")
PY
python3 -I "$here/retro.py" --since x --data "$tmp/d.json" --html "$tmp/r.html" >/dev/null
grep -q '"ticket": 32.8' "$tmp/r.html"
! grep -q '/\*RETRO\*/null' "$tmp/r.html"
echo "PASS: retro.test.sh"
