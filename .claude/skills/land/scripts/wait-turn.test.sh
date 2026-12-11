#!/usr/bin/env bash
set -uo pipefail
here=$(dirname "$0")
fails=0
pr() { printf '{"number":%s,"isDraft":%s,"closingIssuesReferences":{"nodes":[{"labels":{"nodes":[%s]}}]}}' "$1" "$2" "$3"; }
check() {
  local want=$1 me=$2 json=$3 mode=${4:---once} got
  got=$(WAIT_TURN_JSON="{\"data\":{\"repository\":{\"pullRequests\":{\"nodes\":[$json]}}}}" "$here/wait-turn.sh" "$me" "$mode")
  [[ $got == "$want" ]] && echo "ok: $want" || { echo "FAIL: want '$want', got '$got'"; fails=1; }
}
check "TURN 12" 12 "$(pr 12 false '')"
check "WAIT 12 behind 10" 12 "$(pr 10 false '{"name":"state:landing"}'),$(pr 12 false '')"
check "TURN 12" 12 "$(pr 10 true ''),$(pr 12 false '')"
check "TURN 12" 12 "$(pr 10 false '{"name":"state:landing"},{"name":"state:needs-human"}'),$(pr 12 false '')"
check "TURN 10" 10 "$(pr 10 false ''),$(pr 12 false '')"
check "WAIT 12 behind 7 10" 12 "$(pr 7 false ''),$(pr 10 false ''),$(pr 12 false '')"
check "TURN 12" 12 "$(pr 12 false '')" 0
check "TIMEOUT 12 after 0 minutes, behind 10" 12 "$(pr 10 false ''),$(pr 12 false '')" 0
exit $fails
