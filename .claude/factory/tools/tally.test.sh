#!/usr/bin/env bash
# Self-test for tally.py: per-model tokens, weighted units and API dollars on a fake session.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

a() { # a <requestId> <model or ""> <input> <cache write 1h> <cache write 5m> <cache read> <output>
  local model=${2:+\"model\":\"$2\",}
  printf '{"type":"assistant","requestId":"%s","timestamp":"2026-11-29T10:00:00Z","message":{%s"usage":{"input_tokens":%s,"cache_creation_input_tokens":%s,"cache_creation":{"ephemeral_1h_input_tokens":%s,"ephemeral_5m_input_tokens":%s},"cache_read_input_tokens":%s,"output_tokens":%s},"content":[]}}\n' \
    "$1" "$model" "$3" $(($4 + $5)) "$4" "$5" "$6" "$7"
}
{
  a r1 claude-opus-5-5 1000000 0 0 0 0
  a r1 claude-opus-5-5 1000000 0 0 0 0 # same request logged twice: counted once
  a r2 claude-opus-5-5 0 1000000 1000000 1000000 1000000
  a r3 claude-sonnet-5-5 1000000 0 0 0 1000000
  a r4 "" 10 0 0 0 10
} >"$tmp/s.jsonl"
mkdir -p "$tmp/s/subagents"
a r5 claude-haiku-5-5 1000000 0 0 1000000 1000000 >"$tmp/s/subagents/agent-1.jsonl"

python3 -I "$here/tally.py" "$tmp/s.jsonl" >"$tmp/out.json"
python3 -I - "$tmp/out.json" <<'PY'
import json, sys
out = json.load(open(sys.argv[1]))
main, total = out["main"], out["total"]
fields = ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens", "weighted")
def check(cond, what):
    if not cond:
        sys.exit(f"FAIL: {what}\n{json.dumps(out, indent=1)}")
check(set(main["by_model"]) == {"claude-opus-5-5", "claude-sonnet-5-5", "unknown"}, "main models, unknown for a request without a model")
check(main["by_model"]["claude-opus-5-5"]["requests"] == 2, "a request logged twice counts once")
check(main["by_model"]["unknown"]["input_tokens"] == 10, "unknown not dropped")
for summary in (main, total):
    for f in fields:
        check(sum(m[f] for m in summary["by_model"].values()) == summary[f], f"per-model {f} sums to the total")
check(set(total["by_model"]) == {"claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "unknown"}, "subagent model in the total")
# Opus 5.5: 1M input 4 + 1M 1h write 8 + 1M 5m write 5 + 1M read 0.20 + 1M output 20
check(main["by_model"]["claude-opus-5-5"]["usd"] == 37.2, "Opus dollars from the models.md price table")
check(main["by_model"]["claude-sonnet-5-5"]["usd"] == 12.0, "Sonnet dollars")
check(total["by_model"]["claude-haiku-5-5"]["usd"] == 0.61, "Haiku dollars")
check(main["by_model"]["unknown"]["usd"] is None, "no price for an unknown model")
check(total["usd"] == 49.81 and total["unpriced"] == ["unknown"], "total dollars over priced models, unpriced listed")
PY
echo "tally self-test: pass"
