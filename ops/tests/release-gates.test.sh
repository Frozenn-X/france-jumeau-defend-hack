#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")/../.."
bash -n ops/deploy-release.sh ops/release-gates.sh ops/deploy-frontend.sh
# shellcheck source=ops/release-gates.sh
source ops/release-gates.sh
SHA=1234567890123456789012345678901234567890
OTHER=abcdefabcdefabcdefabcdefabcdefabcdefabcd
runs=$(jq -n --arg sha "$SHA" --arg other "$OTHER" '{workflow_runs:[
  {id: 1, run_number: 1, head_sha:$sha, head_branch:"main-prod", event:"push", path:".github/workflows/quality.yml"},
  {id: 2, run_number: 2, head_sha:$sha, head_branch:"feature", event:"push", path:".github/workflows/quality.yml"},
  {id: 3, run_number: 3, head_sha:$other, head_branch:"main-prod", event:"push", path:".github/workflows/quality.yml"},
  {id: 4, run_number: 4, head_sha:$sha, head_branch:"main-prod", event:"workflow_dispatch", path:".github/workflows/release.yml"},
  {id: 5, run_number: 5, head_sha:$sha, head_branch:"main-prod", event:"push", path:".github/workflows/quality.yml"}]}')
[[ $(release_run_id "$SHA" push .github/workflows/quality.yml <<< "$runs") == 5 ]]
[[ $(release_run_id "$SHA" workflow_dispatch .github/workflows/release.yml <<< "$runs") == 4 ]]
[[ -z $(release_run_id "$OTHER" workflow_dispatch .github/workflows/release.yml <<< "$runs") ]]
release_sha_valid "$SHA"
! release_sha_valid "main-prod"
release_quality_green <<< '{"status":"completed","conclusion":"success"}'
! release_quality_green <<< '{"status":"in_progress","conclusion":null}'
release_job_green authorize-release <<< '{"jobs":[{"name":"authorize-release","status":"completed","conclusion":"success"}]}'
! release_job_green authorize-release <<< '{"jobs":[{"name":"authorize-release","status":"completed","conclusion":"failure"}]}'
! release_job_green authorize-release <<< '{"jobs":[{"name":"quality-full","status":"completed","conclusion":"success"}]}'
release_api_ready "$SHA" <<< "{\"status\":\"ready\",\"commit\":\"$SHA\"}"
! release_api_ready "$SHA" <<< "{\"status\":\"ready\",\"commit\":\"$OTHER\"}"
! release_api_ready "$SHA" <<< "{\"status\":\"starting\",\"commit\":\"$SHA\"}"
release_frontend_matches "$SHA" <<< "{\"commit\":\"$SHA\"}"
! release_frontend_matches "$SHA" <<< "{\"commit\":\"$OTHER\"}"
echo "Release gate tests passed"
