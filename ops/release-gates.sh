#!/usr/bin/env bash
# Pure JSON selectors shared by the deployer and mocked tests.
release_run_id() {
  local target=$1 event=$2 workflow=$3
  jq -r --arg sha "$target" --arg event "$event" --arg path "$workflow" '
    [.workflow_runs[] | select(.head_sha==$sha and .head_branch=="main-prod" and
      .event==$event and .path==$path)] | sort_by(.run_number) | last | .id // empty'
}
release_job_green() {
  local name=$1
  jq -e --arg name "$name" 'any(.jobs[]; .name==$name and .status=="completed" and .conclusion=="success")' >/dev/null
}
release_quality_green() {
  jq -e '.status=="completed" and .conclusion=="success"' >/dev/null
}
release_sha_valid() {
  [[ "$1" =~ ^[0-9a-f]{40}$ ]]
}
release_api_ready() {
  jq -e --arg sha "$1" '.status=="ready" and .commit==$sha' >/dev/null
}
release_frontend_matches() {
  jq -e --arg sha "$1" '.commit==$sha' >/dev/null
}
