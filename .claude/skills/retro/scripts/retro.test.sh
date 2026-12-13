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
q="$tmp/q/-x-zeni"
mkdir -p "$q/s3/subagents"
{
  u 2026-12-01T09:00:00Z t7-thing '/go 7'
  a m1 2026-12-01T09:00:01Z t7-thing claude-sonnet-5-5 1 0 0 0 1
  printf '{"type":"assistant","requestId":"m2","timestamp":"2026-12-01T09:30:00Z","gitBranch":"t7-thing","message":{"model":"claude-sonnet-5-5","usage":{"input_tokens":1},"content":[{"type":"tool_use","id":"tu1","name":"Bash","input":{"command":"gh issue comment 7 --body No progress: same failure twice"}}]}}\n'
  printf '{"type":"assistant","requestId":"m3","timestamp":"2026-12-01T09:31:00Z","gitBranch":"t7-thing","message":{"model":"claude-sonnet-5-5","usage":{"input_tokens":1},"content":[{"type":"tool_use","id":"tu2","name":"Bash","input":{"command":"gh issue comment 7 --body ## /go plan notes: No progress: is quoted here"}},{"type":"tool_use","id":"tu3","name":"Edit","input":{"new_string":"No progress: mid-text"}}]}}\n'
} >"$q/s3.jsonl"
{
  u 2026-12-01T10:00:00Z t7-thing 'start'
  a i1 2026-12-01T10:00:10Z t7-thing claude-sonnet-5-5 1 0 1000 5000 1
  u 2026-12-01T10:02:00Z t7-thing 'again'
  a i2 2026-12-01T10:02:10Z t7-thing claude-sonnet-5-5 1 0 0 7000 1
  u 2026-12-01T10:09:00Z t7-thing 'later'
  a i3 2026-12-01T10:09:10Z t7-thing claude-sonnet-5-5 1 0 2000 0 1
} >"$q/s3/subagents/agent-a.jsonl"
{
  u 2026-12-01T10:20:00Z t7-thing 'second implementer'
  a i4 2026-12-01T10:20:10Z t7-thing claude-sonnet-5-5 1 0 0 0 1
} >"$q/s3/subagents/agent-b.jsonl"
{
  u 2026-12-01T09:50:00Z t7-thing 'tests'
  a t1 2026-12-01T09:50:10Z t7-thing claude-sonnet-5-5 1 0 0 0 1
} >"$q/s3/subagents/agent-c.jsonl"
printf '{"agentType":"implementer"}\n' >"$q/s3/subagents/agent-a.meta.json"
printf '{"agentType":"implementer"}\n' >"$q/s3/subagents/agent-b.meta.json"
printf '{"agentType":"test-writer"}\n' >"$q/s3/subagents/agent-c.meta.json"
python3 -I "$here/retro.py" --since 2026-12-01 --until 2026-12-02 --projects "$tmp/q" --data "$tmp/q.json" >/dev/null
python3 -I "$here/retro.py" --since x --data "$tmp/q.json" --html "$tmp/q.html" >/dev/null
python3 -I - "$tmp/q.json" "$tmp/q.html" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
html = open(sys.argv[2]).read()
t = d["total"]
def check(ok, what):
    if not ok:
        sys.exit(f"FAIL: {what}\n{json.dumps(t, indent=1)}")
agents = t["by_agent"]
check(agents["implementer"]["fresh"] == 2 and agents["implementer"]["resumes"] == 2, "agents_per_role_counts_fresh_and_resumes")
check(agents["test-writer"] == {"fresh": 1, "resumes": 0, "cold": 0, "cache_write": 0, "cache_read": 0}, "agents_per_role_counts_fresh_and_resumes: a lone agent has no resumes")
check(agents["implementer"]["cold"] == 1, "agents_per_role_counts_cold_restarts: only the 7-minute gap counts")
check(agents["implementer"]["cache_write"] == 3000 and agents["implementer"]["cache_read"] == 12000, "agents_per_role_sums_cache_writes_and_reads")
check(t["by_ticket_flow"] == {"7": {"later_rounds": 2, "no_progress": 1}}, "ticket_counts_later_rounds_and_no_progress_stops")
check("By agent" in html and "Later rounds" in html and "Cold restarts" in html, "page_shows_agent_and_ticket_tables: headings")
check(json.dumps(t["by_agent"]) in html and json.dumps(t["by_ticket_flow"]) in html, "page_shows_agent_and_ticket_tables: rendered data holds the counts")
PY
echo "PASS: retro.test.sh"
