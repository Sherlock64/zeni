#!/usr/bin/env bash
set -uo pipefail
pr=${1:?usage: wait-turn.sh <pr> [--once]}
once=${2:-}
query='query($owner:String!,$name:String!){repository(owner:$owner,name:$name){pullRequests(states:OPEN,baseRefName:"main",first:100){nodes{number isDraft closingIssuesReferences(first:5){nodes{labels(first:20){nodes{name}}}}}}}}'
ahead() {
  local json
  json=${WAIT_TURN_JSON:-$(gh api graphql -F owner='{owner}' -F name='{repo}' -f query="$query")} || return 1
  jq -r --argjson me "$pr" '.data.repository.pullRequests.nodes[]
    | select(.number < $me and (.isDraft | not))
    | select([.closingIssuesReferences.nodes[].labels.nodes[].name] | index("state:needs-human") | not)
    | .number' <<<"$json"
}
while :; do
  if list=$(ahead); then
    [[ -z $list ]] && { echo "TURN $pr"; exit 0; }
    [[ $once == --once ]] && { echo "WAIT $pr behind" $list; exit 1; }
  fi
  sleep 60
done
