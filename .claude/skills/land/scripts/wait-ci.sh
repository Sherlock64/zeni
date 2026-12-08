#!/usr/bin/env bash
set -uo pipefail
sha=${1:?usage: wait-ci.sh <sha> [minutes] [required check]}
minutes=${2:-45}
need=${3:-CI}
deadline=$((SECONDS + minutes * 60))
while ((SECONDS < deadline)); do
  runs=$(gh api "repos/{owner}/{repo}/commits/$sha/check-runs?per_page=100" --jq '.check_runs | group_by(.name) | map(max_by(.started_at))[] | [.name, .status, (.conclusion // "")] | @tsv') || runs=""
  if grep -q "^$need"$'\t' <<<"$runs" && ! awk -F'\t' '$2 != "completed" { found = 1 } END { exit !found }' <<<"$runs"; then
    failed=$(awk -F'\t' '$3 !~ /^(success|neutral|skipped)$/ { print $1 ": " $3 }' <<<"$runs")
    if [[ -n $failed ]]; then
      echo "RED $sha"
      echo "$failed"
      exit 1
    fi
    echo "GREEN $sha"
    exit 0
  fi
  sleep 30
done
echo "TIMEOUT $sha after $minutes minutes"
exit 2
