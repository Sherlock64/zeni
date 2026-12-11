#!/usr/bin/env bash
set -uo pipefail
pr=${1:?usage: wait-turn.sh <pr> [minutes | --once]}
arg=${2:-240}
once=
[[ $arg == --once ]] && { once=1; arg=0; }
deadline=$((SECONDS + arg * 60))
query='query($owner:String!,$name:String!){repository(owner:$owner,name:$name){pullRequests(states:OPEN,baseRefName:"main",first:100){nodes{number isDraft closingIssuesReferences(first:5){nodes{labels(first:20){nodes{name}}}}}}}}'
ahead() {
  local json
  json=${WAIT_TURN_JSON:-$(gh api graphql -F owner='{owner}' -F name='{repo}' -f query="$query")} || return 1
  jq -r --argjson me "$pr" '.data.repository.pullRequests.nodes[]
    | select(.number < $me and (.isDraft | not))
    | select([.closingIssuesReferences.nodes[].labels.nodes[].name] | index("state:needs-human") | not)
    | .number' <<<"$json"
}
state="no answer from GitHub"
while :; do
  if list=$(ahead); then
    [[ -z $list ]] && { echo "TURN $pr"; exit 0; }
    state="behind "$(echo $list)
    [[ -n $once ]] && { echo "WAIT $pr $state"; exit 1; }
  fi
  ((SECONDS >= deadline)) && { echo "TIMEOUT $pr after $arg minutes, $state"; exit 2; }
  sleep 60
done
