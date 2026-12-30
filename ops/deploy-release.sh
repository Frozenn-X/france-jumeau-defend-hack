#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

# Install this script and release-gates.sh together in a fixed operator-owned
# directory. Do not execute arbitrary scripts directly from a fetched branch.
source "$(dirname "$(readlink -f "$0")")/release-gates.sh"
config=${1:-/home/frozen/.config/francejumeau-release.conf}
[[ -f "$config" && ! -L "$config" ]]
# The operator creates this trusted, private shell config; never fetch it from git.
[[ "$(stat -c '%u' "$config")" == "$(id -u)" && "$(stat -c '%a' "$config")" == 600 ]]
source "$config"
: "${REPO_DIR:?}" "${RELEASES_DIR:?}" "${SHARED_DIR:?}" "${PM2_NAME:?}" "${LEGACY_PM2_NAME:?}" "${LEGACY_JSON_DIR:?}" "${NODE_BIN:?}"
SITE_URL=https://francejumeau.trauchessec.fr
GITHUB_API=https://api.github.com/repos/Frozenn-X/france-jumeau-defend-hack
NODE_IMAGE=node:22-bookworm-slim@sha256:43ac6c60b8f89723f746e8a92ce91abd5017e627ce1ddfe4238355d3a30b772c
PORT=3001
PREFLIGHT_PORT=${PREFLIGHT_PORT:-13001}
READY_TIMEOUT_SECONDS=${READY_TIMEOUT_SECONDS:-180}
[[ "$READY_TIMEOUT_SECONDS" =~ ^[0-9]+$ && "$READY_TIMEOUT_SECONDS" -ge 20 && "$READY_TIMEOUT_SECONDS" -le 600 ]]
[[ "$PM2_NAME" != "$LEGACY_PM2_NAME" && "$PREFLIGHT_PORT" =~ ^[0-9]+$ && "$PREFLIGHT_PORT" != "$PORT" ]]
for path in "$REPO_DIR" "$RELEASES_DIR" "$SHARED_DIR" "$LEGACY_JSON_DIR" "$NODE_BIN"; do
  [[ "$path" =~ ^/[a-zA-Z0-9_./-]+$ && "$path" != / ]]
done
for tool in curl jq git docker pm2 sqlite3 flock sha256sum awk grep cmp; do command -v "$tool" >/dev/null; done
"$NODE_BIN" -e 'require("node:sqlite"); const [major, minor]=process.versions.node.split(".").map(Number); if(major!==22||minor<13) process.exit(1)'
[[ -d "$REPO_DIR/.git" && -L "$RELEASES_DIR/current" && -d "$RELEASES_DIR/current/dist" ]]
# The legacy cron explicitly used a dedicated Git deploy key. If configured,
# use that existing identity with normal SSH host verification (never disable it).
if [[ -n "${GIT_DEPLOY_KEY:-}" ]]; then
  [[ "$GIT_DEPLOY_KEY" =~ ^/[a-zA-Z0-9_./-]+$ && -r "$GIT_DEPLOY_KEY" ]]
  export GIT_SSH_COMMAND="ssh -i $GIT_DEPLOY_KEY -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes"
fi
if [[ -n "${PUBLIC_DIST_LINK:-}" ]]; then
  [[ -L "$PUBLIC_DIST_LINK" && "$(readlink -f "$PUBLIC_DIST_LINK")" == "$(readlink -f "$RELEASES_DIR/current/dist")" ]]
fi
mkdir -p "$SHARED_DIR/backups" "$SHARED_DIR/generations" "$RELEASES_DIR/.builds"
chmod 700 "$SHARED_DIR" "$SHARED_DIR/backups" "$SHARED_DIR/generations"
current="$RELEASES_DIR/current"
exec 9>"$RELEASES_DIR/.ci-deploy.lock"
flock -n 9 || exit 0
previous=$(readlink -f "$current")
[[ "$previous" == "$RELEASES_DIR/"* ]]

# Only run once the old cron has been disabled and the full release is explicitly enabled.
[[ -f "$SHARED_DIR/ENABLE_FULL_RELEASE" ]] || { echo "Full release not enabled"; exit 0; }

mode=${2:-}
if [[ "$mode" == --status ]]; then
  printf 'current=%s\n' "$(readlink -f "$current")"
  [[ ! -f "$SHARED_DIR/last-success" ]] || cat "$SHARED_DIR/last-success"
  exit 0
fi
[[ -z "$mode" ]]
git -C "$REPO_DIR" fetch --quiet origin refs/heads/main-prod:refs/remotes/origin/main-prod
target=$(git -C "$REPO_DIR" rev-parse 'refs/remotes/origin/main-prod^{commit}')
release_sha_valid "$target"
if [[ -f "$previous/RELEASE_SHA" ]] && [[ "$(cat "$previous/RELEASE_SHA")" == "$target" ]]; then exit 0; fi

github_json() {
  curl -fsS --retry 2 --retry-delay 2 --max-time 20 -H 'Accept: application/vnd.github+json' "$GITHUB_API/$1"
}
# Select the latest dispatch before checking status: never revive an older run.
active_dispatch() {
  local runs id
  runs=$(github_json "actions/workflows/release.yml/runs?head_sha=$target&event=workflow_dispatch&branch=main-prod&per_page=20") || return 1
  id=$(release_run_id "$target" workflow_dispatch .github/workflows/release.yml <<< "$runs") || return 1
  [[ "$id" =~ ^[0-9]+$ ]] || return 1
  jq -er --argjson id "$id" '.workflow_runs[] | select(.id==$id and .status=="in_progress" and .conclusion==null) | .id' <<< "$runs"
}
verification_pending() {
  local jobs
  jobs=$(github_json "actions/runs/$authorization_id/jobs?per_page=100") || return 1
  release_job_green authorize-release <<< "$jobs" || return 1
  jq -e 'any(.jobs[]; .name=="Verify published frontend and API" and
    .status=="in_progress" and .conclusion==null)' <<< "$jobs" >/dev/null
}

authorization_id=$(active_dispatch) || exit 0
# One trial per authorization: never loop failing migrations every three minutes.
attempt_file="$SHARED_DIR/attempt-$target-$authorization_id"
[[ ! -e "$attempt_file" ]] || exit 0
verification_pending || exit 0
quality_id=$(github_json "actions/workflows/quality.yml/runs?head_sha=$target&event=push&branch=main-prod&per_page=20" |
  release_run_id "$target" push .github/workflows/quality.yml)
[[ "$quality_id" =~ ^[0-9]+$ ]] || exit 0
github_json "actions/runs/$quality_id" | release_quality_green || exit 0
github_json "actions/runs/$quality_id/jobs?per_page=100" | release_job_green quality-full || exit 0
printf '%s\n' "$(date -u +%FT%TZ)" > "$attempt_file"

stamp=$(date -u +%Y%m%dT%H%M%SZ)-${target:0:12}-$$
build="$RELEASES_DIR/.builds/$stamp"
release="$RELEASES_DIR/site-$stamp"
generation="$SHARED_DIR/generations/$stamp"
backup="$SHARED_DIR/backups/$stamp"
next="$RELEASES_DIR/.current.next-$$"
old_name=$LEGACY_PM2_NAME
old_db=
old_full=0
if [[ -f "$previous/DB_PATH" && -f "$previous/RELEASE_SHA" ]]; then
  old_full=1
  old_name=$PM2_NAME
  old_db=$(cat "$previous/DB_PATH")
  [[ "$old_db" == "$SHARED_DIR/generations/"*/energy.sqlite && -f "$old_db" ]]
else
  [[ -f "$LEGACY_JSON_DIR/national.json" && -f "$LEGACY_JSON_DIR/regional.json" ]]
  # Distinguish the old process from the new deployment process.
  pm2 jlist | jq -e --arg name "$PM2_NAME" 'all(.[]; .name!=$name)' >/dev/null
fi
pm2 jlist | jq -e --arg name "$old_name" 'any(.[]; .name==$name and .pm2_env.status=="online")' >/dev/null
db="$generation/energy.sqlite"
mkdir -p "$generation" "$backup"
worktree_created=0
old_stopped=0
switched=0
new_attempted=0
preflight_pid=
atomic_link() {
  ln -s "$1" "$next"
  mv -Tf "$next" "$current"
}
start_full() {
  local dir=$1 db_path=$2 sha=$3
  NODE_ENV=production HOST=127.0.0.1 PORT=$PORT RELEASE_SHA=$sha \
    ENERGY_DB_PATH=$db_path ENERGY_SKIP_LEGACY=1 INGEST_ENABLED=1 UPSTREAM_ENABLED=1 \
    pm2 start "$dir/server/index.js" --name "$PM2_NAME" --cwd "$dir" \
      --interpreter "$NODE_BIN" --kill-timeout 10000 --time
}
wait_ready() {
  local url=$1 sha=$2
  local deadline=$((SECONDS + READY_TIMEOUT_SECONDS))
  while (( SECONDS < deadline )); do
    if curl -fsS --max-time 4 "$url/api/ready" | release_api_ready "$sha"; then return 0; fi
    sleep 1
  done
  return 1
}
cleanup() {
  local rc=$?
  trap - EXIT INT TERM
  set +e
  [[ -z "$preflight_pid" ]] || { kill "$preflight_pid" 2>/dev/null; wait "$preflight_pid" 2>/dev/null; }
  if (( rc != 0 && old_stopped == 1 )); then
    echo "Deployment failed. Restoring previous release $previous and previous database." >&2
    (( new_attempted == 0 )) || pm2 delete "$PM2_NAME"
    if (( switched == 1 )); then rm -f "$next"; atomic_link "$previous" || echo "CRITICAL: symlink rollback failed" >&2; fi
    if (( old_full == 1 )); then
      pm2 delete "$PM2_NAME" >/dev/null 2>&1 || true
      start_full "$previous" "$old_db" "$(cat "$previous/RELEASE_SHA")" || echo "CRITICAL: PM2 rollback failed" >&2
      wait_ready "http://127.0.0.1:$PORT" "$(cat "$previous/RELEASE_SHA")" || echo "CRITICAL: previous API not ready" >&2
    else
      pm2 restart "$LEGACY_PM2_NAME" || echo "CRITICAL: legacy PM2 rollback failed" >&2
    fi
    pm2 save || echo "WARNING: save PM2 state failed" >&2
    echo "Candidate data retained for recovery/reconciliation at $generation" >&2
  fi
  (( worktree_created == 0 )) || git -C "$REPO_DIR" worktree remove --force "$build"
  rm -f "$next"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
git -C "$REPO_DIR" worktree add --detach "$build" "$target"
worktree_created=1
# Build/tests precede all service interruption; same Node image as the legacy pipeline.
docker run --rm --user "$(id -u):$(id -g)" --cap-drop=ALL --security-opt=no-new-privileges \
  -e HOME=/tmp -e NPM_CONFIG_CACHE=/tmp/npm-cache \
  -v "$build:/app" -w /app "$NODE_IMAGE" \
  sh -c 'npm ci --no-audit --no-fund && npm run lint && npm test && npm run build && npm run test:seo-build && npm prune --omit=dev --no-audit --no-fund'
[[ -s "$build/dist/index.html" && -f "$build/server/index.js" ]]
mkdir "$release"
cp -a "$build/dist" "$build/server" "$build/src" "$build/package.json" "$build/package-lock.json" "$build/node_modules" "$release/"
printf '%s\n' "$target" > "$release/RELEASE_SHA"
printf '%s\n' "$db" > "$release/DB_PATH"
index_sha=$(sha256sum "$release/dist/index.html" | awk '{print $1}')
printf '{"commit":"%s","index_sha256":"%s","deployed_at_utc":"%s","quality_run":%s,"authorization_run":%s}\n' \
  "$target" "$index_sha" "$(date -u +%FT%TZ)" "$quality_id" "$authorization_id" > "$release/dist/release-info.json"
chmod 755 "$release"
chmod -R a+rX "$release/dist"
git -C "$REPO_DIR" worktree remove --force "$build"
worktree_created=0

# Final branch check before interrupting the service.
git -C "$REPO_DIR" fetch --quiet origin refs/heads/main-prod:refs/remotes/origin/main-prod
[[ "$(git -C "$REPO_DIR" rev-parse 'refs/remotes/origin/main-prod^{commit}')" == "$target" ]]
# The workflow may have timed out or been cancelled during the build.
if ! current_dispatch=$(active_dispatch) || [[ "$current_dispatch" != "$authorization_id" ]] || ! verification_pending; then
  echo "Release authorization no longer confirmed; leaving service unchanged." >&2
  exit 1
fi
# Stop old writer before copying migrateable data to a separate persistent generation.
old_stopped=1
pm2 stop "$old_name"
if (( old_full == 1 )); then
  sqlite3 -batch -bail "$old_db" ".backup '$backup/energy.sqlite'"
  [[ "$(sqlite3 -batch -bail "$backup/energy.sqlite" 'PRAGMA quick_check;')" == ok ]]
  cp "$backup/energy.sqlite" "$db"
  export ENERGY_SKIP_LEGACY=1
  unset ENERGY_LEGACY_DIR
else
  # The backup is from the actual legacy PM2 runtime directory, not git snapshots.
  cp "$LEGACY_JSON_DIR/national.json" "$LEGACY_JSON_DIR/regional.json" "$backup/"
  cmp "$LEGACY_JSON_DIR/national.json" "$backup/national.json"
  cmp "$LEGACY_JSON_DIR/regional.json" "$backup/regional.json"
  if [[ -f "$LEGACY_JSON_DIR/progress.json" ]]; then
    cp "$LEGACY_JSON_DIR/progress.json" "$backup/"
    cmp "$LEGACY_JSON_DIR/progress.json" "$backup/progress.json"
  fi
  (cd "$backup" && sha256sum -- *.json > SHA256SUMS)
  chmod a-w "$backup/"*.json "$backup/SHA256SUMS"
  export ENERGY_SKIP_LEGACY=0 ENERGY_LEGACY_DIR="$backup"
fi
# Migration/DB initialization happens at startup on the candidate database only.
(
  cd "$release"
  exec env NODE_ENV=production HOST=127.0.0.1 PORT="$PREFLIGHT_PORT" RELEASE_SHA="$target" \
    ENERGY_DB_PATH="$db" INGEST_ENABLED=0 UPSTREAM_ENABLED=0 "$NODE_BIN" server/index.js
) > "$backup/preflight.log" 2>&1 &
preflight_pid=$!
wait_ready "http://127.0.0.1:$PREFLIGHT_PORT" "$target"
curl -fsS --max-time 5 "http://127.0.0.1:$PREFLIGHT_PORT/api/geojson/france-regions" |
  jq -e '.type=="FeatureCollection" and (.features | length)>0' >/dev/null
kill "$preflight_pid"; wait "$preflight_pid" || true
preflight_pid=
[[ -f "$db" && "$(sqlite3 -batch -bail "$db" 'PRAGMA quick_check;')" == ok ]]
if (( old_full == 1 )); then
  "$NODE_BIN" "$(dirname "$(readlink -f "$0")")/verify-migration.mjs" sqlite "$backup/energy.sqlite" "$db"
else
  "$NODE_BIN" "$(dirname "$(readlink -f "$0")")/verify-migration.mjs" json "$backup" "$db"
fi
if (( old_full == 1 )); then pm2 delete "$PM2_NAME"; fi
# The static symlink changes atomically; the API restart is a short maintenance window.
atomic_link "$release"
switched=1
new_attempted=1
unset ENERGY_LEGACY_DIR
start_full "$release" "$db" "$target"
wait_ready "http://127.0.0.1:$PORT" "$target"
public_ok=0
for _ in {1..10}; do
  if bash "$(dirname "$(readlink -f "$0")")/check-public-release.sh" "$target" "$SITE_URL" "$index_sha"; then
    public_ok=1; break
  fi
  sleep 2
done
[[ "$public_ok" == 1 ]]
pm2 save
printf '%s\t%s\t%s\n' "$target" "$release" "$authorization_id" > "$SHARED_DIR/last-success.tmp"
mv -Tf "$SHARED_DIR/last-success.tmp" "$SHARED_DIR/last-success"
echo "Published frontend+API $target using data generation $generation"
