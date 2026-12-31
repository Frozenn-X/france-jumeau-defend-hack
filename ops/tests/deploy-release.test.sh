#!/usr/bin/env bash
# Execute the actual release script in an isolated synthetic filesystem.
set -Eeuo pipefail
cd "$(dirname "$0")/../.."
script="$PWD/ops/deploy-release.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export TARGET=1234567890123456789012345678901234567890
export MOCKROOT="$tmp"
export MOCK_INDEX='<h1>Carte de l’électricité en France</h1><script src="/assets/main-a1.js"></script><link href="/assets/main-b2.css">'
mkdir "$tmp/bin"
cat > "$tmp/bin/mock" <<'MOCK'
#!/usr/bin/env bash
set -Eeuo pipefail
case "${0##*/}" in
  git)
    echo "$3" >> "$MOCKROOT/git.log"
    case "$3" in
      fetch) ;;
      rev-parse) printf '%s\n' "$TARGET" ;;
      worktree)
        if [[ "$4" == add ]]; then
          b=$6; mkdir -p "$b"/{dist,server,src,node_modules}
          echo "$MOCK_INDEX" > "$b/dist/index.html"
          echo '{}' > "$b/package.json"
          echo '{}' > "$b/package-lock.json"
          touch "$b/server/index.js"
        else rm -rf "$6"; fi ;;
      *) exit 92;;
    esac ;;
  docker) touch "$MOCKROOT/built" ;;
  pm2)
    echo "$*" >> "$MOCKROOT/pm2.log"
    case "$1" in
      jlist) echo '[{"name":"old-api","pm2_env":{"status":"online"}}]' ;;
      stop|restart|start|delete|save) ;;
      *) exit 93;;
    esac ;;
  sqlite3)
    [[ "$*" != *quick_check* ]] || echo ok ;;
  node)
    [[ "$1" != -e ]] || exit 0
    if [[ "$1" == *verify-migration.mjs ]]; then [[ "${FAIL_MIGRATION:-0}" == 0 ]]; exit; fi
    touch "$ENERGY_DB_PATH"
    trap 'exit 0' TERM INT
    while true; do /bin/sleep .05; done ;;
  sleep) /bin/sleep .02;;
  curl)
    url=${!#}
    out= headers=
    while (( $# > 0 )); do
      case "$1" in
        -o) out=$2; shift ;;
        -D) headers=$2; shift ;;
      esac
      shift
    done
    echo "$url" >> "$MOCKROOT/requests"
    scenario=${SCENARIO:-success}
    case "$url" in
      *quality.yml/runs*) printf '{"workflow_runs":[{"id":11,"run_number":1,"head_sha":"%s","head_branch":"main-prod","event":"push","path":".github/workflows/quality.yml"}]}\n' "$TARGET" ;;
      *release.yml/runs*)
        if [[ "$scenario" == absent ]]; then echo '{"workflow_runs":[]}'; exit 0; fi
        status=in_progress
        if [[ "$scenario" == cancelled || ( "$scenario" == cancel_build && -f "$MOCKROOT/built" ) ]]; then
          status=completed
        fi
        printf '{"workflow_runs":[{"id":12,"status":"%s","run_number":2,"head_sha":"%s","head_branch":"main-prod","event":"workflow_dispatch","path":".github/workflows/release.yml"}]}\n' "$status" "$TARGET" ;;
      */runs/11/jobs*) echo '{"jobs":[{"name":"quality-full","status":"completed","conclusion":"success"}]}' ;;
      */runs/12/jobs*)
        verify='{"name":"Verify published frontend and API","status":"in_progress","conclusion":null}'
        if [[ "$scenario" == expired || ( "$scenario" == expire_build && -f "$MOCKROOT/built" ) ]]; then
          verify='{"name":"Verify published frontend and API","status":"completed","conclusion":"timed_out"}'
        fi
        printf '{"jobs":[{"name":"authorize-release","status":"completed","conclusion":"success"},%s]}\n' "$verify" ;;
      */runs/11) echo '{"status":"completed","conclusion":"success"}' ;;
      *release-info.json*) [[ "${FAIL_PUBLIC:-0}" == 0 ]] || exit 22; printf 'Cache-Control: no-store\r\n' > "$headers"; printf '{"commit":"%s","index_sha256":"%s"}\n' "$TARGET" "$(printf '%s\n' "$MOCK_INDEX" | sha256sum | awk '{print $1}')" ;;
      */?sha=*) printf 'Cache-Control: no-cache\r\n' > "$headers"; printf '%s\n' "$MOCK_INDEX" ;;
      */api/ready*) /bin/sleep .05; printf '{"status":"ready","commit":"%s"}\n' "$TARGET" ;;
      */api/health*) printf '{"status":"ok","commit":"%s"}\n' "$TARGET" ;;
      */api/geojson/france-regions*) echo '{"type":"FeatureCollection","features":[{}]}' ;;
      */comprendre-electricite-en-france.html*) echo "<h1>Comprendre le parcours de l'électricité en France</h1>" ;;
      */robots.txt) echo 'Sitemap: https://francejumeau.trauchessec.fr/sitemap.xml' ;;
      */sitemap.xml)
        echo '<loc>https://francejumeau.trauchessec.fr/</loc>'
        for slug in production-electricite-france consommation-electricite-france mix-electrique-france intensite-carbone-electricite-france regions-electricite-france frequence-reseau-electrique-france; do
          printf '<loc>https://francejumeau.trauchessec.fr/%s.html</loc>\n' "$slug"
        done ;;
      */production-electricite-france.html|*/consommation-electricite-france.html|*/mix-electrique-france.html|*/intensite-carbone-electricite-france.html|*/regions-electricite-france.html|*/frequence-reseau-electrique-france.html)
        slug=${url##*/}
        printf '<link rel="canonical" href="https://francejumeau.trauchessec.fr/%s" /><section id="sources"></section>\n' "$slug" ;;
      *seo-ci-not-found-*) echo '<meta name="robots" content="noindex">' > "$out"; printf '%s' "${MOCK_NOT_FOUND:-404}" ;;
      */assets/main-*)
        printf 'Cache-Control: public, max-age=31536000, immutable\r\n' > "$headers"
        [[ "${FAIL_GZIP:-0}" == 1 ]] || printf 'Content-Encoding: gzip\r\n' >> "$headers"
        echo 'bundle' > "$out" ;;
      *) echo "Unexpected mocked URL $url" >&2; exit 94;;
    esac ;;
  *) exit 95;;
esac
MOCK
chmod +x "$tmp/bin/mock"
for cmd in curl git docker pm2 sqlite3 node sleep; do ln -s mock "$tmp/bin/$cmd"; done
export PATH="$tmp/bin:$PATH"

setup() {
  local scenario=$1
  mkdir -p "$tmp/$scenario"/{repo/.git,releases/legacy/dist,shared,legacy}
  ln -s "$tmp/$scenario/releases/legacy" "$tmp/$scenario/releases/current"
  touch "$tmp/$scenario/shared/ENABLE_FULL_RELEASE"
  echo '[]' > "$tmp/$scenario/legacy/national.json"
  echo '[]' > "$tmp/$scenario/legacy/regional.json"
  cat > "$tmp/$scenario/config" <<CONFIG
REPO_DIR=$tmp/$scenario/repo
RELEASES_DIR=$tmp/$scenario/releases
SHARED_DIR=$tmp/$scenario/shared
PM2_NAME=new-api
LEGACY_PM2_NAME=old-api
LEGACY_JSON_DIR=$tmp/$scenario/legacy
NODE_BIN=$tmp/bin/node
CONFIG
  chmod 600 "$tmp/$scenario/config"
}

for scenario in absent cancelled expired cancel_build expire_build; do
  setup "$scenario"
  : > "$tmp/requests"
  : > "$tmp/pm2.log"
  rm -f "$tmp/built"
  rc=0
  SCENARIO="$scenario" bash "$script" "$tmp/$scenario/config" || rc=$?
  [[ "$(readlink -f "$tmp/$scenario/releases/current")" == "$tmp/$scenario/releases/legacy" ]]
  if grep -Eq '^(stop|start|restart|delete) ' "$tmp/pm2.log"; then exit 1; fi
  if [[ "$scenario" == *_build ]]; then
    [[ "$rc" == 1 && -f "$tmp/built" ]]
    [[ $(grep -c 'release.yml/runs' "$tmp/requests") == 2 ]]
  else
    [[ "$rc" == 0 && ! -e "$tmp/built" && ! -e "$tmp/$scenario/shared/attempt-$TARGET-12" ]]
    expected=1
    if [[ "$scenario" == expired ]]; then expected=2; fi
    [[ $(wc -l < "$tmp/requests") == "$expected" ]]
    grep -q 'release.yml/runs' "$tmp/requests"
  fi
done
echo 'Authorization and request budget tests passed'

setup success
FAIL_PUBLIC=0 bash "$script" "$tmp/success/config"
[[ "$(cat "$tmp/success/releases/current/RELEASE_SHA")" == "$TARGET" ]]
[[ -f "$(cat "$tmp/success/releases/current/DB_PATH")" ]]
[[ -f "$tmp/success/shared/last-success" ]]
grep -q 'start .* --name new-api' "$tmp/pm2.log"
grep -q 'stop old-api' "$tmp/pm2.log"

# Repeating the same SHA must leave the published release untouched.
current="$tmp/success/releases/current"
shared="$tmp/success/shared"
published=$(readlink -f "$current")
db=$(cat "$current/DB_PATH")
# A rewrite or atomic replacement can preserve every byte of the marker.
cp "$shared/last-success" "$tmp/last-success.before"
last_success_state=$(stat -c '%i:%s:%y:%z' "$shared/last-success")
link_inode=$(stat -c '%i' "$current")
db_state=$(stat -c '%i:%s:%y' "$db")
inventory=$(find "$tmp/success/releases" "$shared" -mindepth 1 | sort)

: > "$tmp/requests"
: > "$tmp/pm2.log"
: > "$tmp/git.log"
rm -f "$tmp/built"

FAIL_PUBLIC=0 bash "$script" "$tmp/success/config"

[[ -L "$current" && "$(readlink -f "$current")" == "$published" ]]
[[ "$(stat -c '%i' "$current")" == "$link_inode" ]]
[[ "$(cat "$current/RELEASE_SHA")" == "$TARGET" ]]
[[ "$(cat "$current/DB_PATH")" == "$db" && -f "$db" ]]
[[ "$(stat -c '%i:%s:%y' "$db")" == "$db_state" ]]
cmp "$tmp/last-success.before" "$shared/last-success"
if [[ "$(stat -c '%i:%s:%y:%z' "$shared/last-success")" != "$last_success_state" ]]; then
  echo 'Same-SHA deployment changed last-success metadata' >&2
  exit 1
fi
[[ "$(find "$tmp/success/releases" "$shared" -mindepth 1 | sort)" == "$inventory" ]]
grep -Fxq fetch "$tmp/git.log"
grep -Fxq rev-parse "$tmp/git.log"
if grep -Fxq worktree "$tmp/git.log"; then
  echo 'Unexpected Git worktree operation on same-SHA deployment' >&2
  exit 1
fi
[[ ! -e "$tmp/built" ]]
[[ ! -s "$tmp/pm2.log" ]]
[[ ! -s "$tmp/requests" ]]
echo 'Repeated same-SHA deployment is idempotent'

setup rollback
: > "$tmp/pm2.log"
if FAIL_PUBLIC=1 bash "$script" "$tmp/rollback/config"; then echo "Expected failure" >&2; exit 1; fi
[[ "$(readlink -f "$tmp/rollback/releases/current")" == "$tmp/rollback/releases/legacy" ]]
[[ ! -e "$tmp/rollback/shared/last-success" ]]
grep -q 'delete new-api' "$tmp/pm2.log"
grep -q 'restart old-api' "$tmp/pm2.log"
[[ -s "$(find "$tmp/rollback/shared/backups" -name national.json -print -quit)" ]]
[[ -f "$(find "$tmp/rollback/shared/generations" -name energy.sqlite -print -quit)" ]]
setup migration
: > "$tmp/pm2.log"
if FAIL_MIGRATION=1 bash "$script" "$tmp/migration/config"; then echo "Expected migration verification failure" >&2; exit 1; fi
[[ "$(readlink -f "$tmp/migration/releases/current")" == "$tmp/migration/releases/legacy" ]]
grep -q 'restart old-api' "$tmp/pm2.log"
! grep -q '^start .* --name new-api' "$tmp/pm2.log"

setup gzip
: > "$tmp/pm2.log"
if FAIL_GZIP=1 bash "$script" "$tmp/gzip/config"; then echo "Expected gzip verification failure" >&2; exit 1; fi
[[ "$(readlink -f "$tmp/gzip/releases/current")" == "$tmp/gzip/releases/legacy" ]]
grep -q 'restart old-api' "$tmp/pm2.log"

setup soft404
: > "$tmp/pm2.log"
if MOCK_NOT_FOUND=200 bash "$script" "$tmp/soft404/config"; then echo "Expected soft 404 verification failure" >&2; exit 1; fi
[[ "$(readlink -f "$tmp/soft404/releases/current")" == "$tmp/soft404/releases/legacy" ]]
grep -q 'restart old-api' "$tmp/pm2.log"
echo 'Mock deployment and failed public/migration/gzip/soft404 rollback passed'
