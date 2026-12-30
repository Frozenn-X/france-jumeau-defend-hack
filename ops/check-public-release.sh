#!/usr/bin/env bash
# One-shot verification of the deployed release; no writes to the remote service.
# Usage: check-public-release.sh SHA [SITE_URL] [EXPECTED_INDEX_SHA256]
set -Eeuo pipefail
source "$(dirname "$(readlink -f "$0")")/release-gates.sh"
target=${1:?expected commit required}
site=${2:-https://francejumeau.trauchessec.fr}
expected=${3:-}
release_sha_valid "$target"
[[ "$site" =~ ^https?://[[:alnum:].:-]+$ ]]
[[ -z "$expected" || "$expected" =~ ^[0-9a-f]{64}$ ]]
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
get() { curl -fsS --max-time 10 --compressed "$1"; }
fail() { echo "Public release validation failed: $*" >&2; exit 1; }
curl -fsS --max-time 10 --compressed -D "$tmp/marker-headers" "$site/release-info.json?sha=$target" > "$tmp/release.json"
grep -Eiq '^Cache-Control:.*no-store' "$tmp/marker-headers" || fail 'release marker must not be cached'
jq -e --arg sha "$target" '.commit==$sha and (.index_sha256 | test("^[0-9a-f]{64}$"))' "$tmp/release.json" >/dev/null
declared=$(jq -r '.index_sha256' "$tmp/release.json")
[[ -z "$expected" || "$expected" == "$declared" ]] || fail "marker hash does not match local build"
curl -fsS --max-time 10 --compressed -D "$tmp/index-headers" "$site/?sha=$target" > "$tmp/index.html"
grep -Eiq '^Cache-Control:.*(no-cache|no-store|max-age=0)' "$tmp/index-headers" || fail 'HTML must be revalidated'
[[ "$(sha256sum "$tmp/index.html" | awk '{print $1}')" == "$declared" ]] || fail "actual HTML hash differs from build"
grep -Fq 'Carte de l’électricité en France' "$tmp/index.html"
get "$site/api/ready?sha=$target" | release_api_ready "$target"
get "$site/api/health?sha=$target" | jq -e --arg sha "$target" '.status=="ok" and .commit==$sha' >/dev/null
get "$site/api/geojson/france-regions" | jq -e '.type=="FeatureCollection" and (.features | length)>0' >/dev/null
get "$site/comprendre-electricite-en-france.html" | grep -F "Comprendre le parcours de l'électricité en France" >/dev/null
get "$site/robots.txt" | grep -F "Sitemap: https://francejumeau.trauchessec.fr/sitemap.xml" >/dev/null
get "$site/sitemap.xml" > "$tmp/sitemap.xml"
grep -F "<loc>https://francejumeau.trauchessec.fr/</loc>" "$tmp/sitemap.xml" >/dev/null
# Each editorial document must be served, not silently redirected to the SPA.
for slug in production-electricite-france consommation-electricite-france mix-electrique-france intensite-carbone-electricite-france regions-electricite-france frequence-reseau-electrique-france; do
  canonical="https://francejumeau.trauchessec.fr/$slug.html"
  grep -F "<loc>$canonical</loc>" "$tmp/sitemap.xml" >/dev/null || fail "dossier absent du sitemap : $slug"
  get "$site/$slug.html" > "$tmp/editorial.html"
  grep -F "<link rel=\"canonical\" href=\"$canonical\"" "$tmp/editorial.html" >/dev/null || fail "canonical du dossier incorrect : $slug"
  grep -F 'id="sources"' "$tmp/editorial.html" >/dev/null || fail "sources du dossier absentes : $slug"
  ! grep -Eiq '<meta[^>]*name="robots"[^>]*content="[^"]*noindex' "$tmp/editorial.html" || fail "dossier non indexable : $slug"
done

# Check unknown content AND missing assets; a SPA fallback incorrectly returns 200.
for path in "/seo-ci-not-found-${target:0:12}" "/assets/seo-ci-not-found-${target:0:12}.js"; do
  code=$(curl -sS --max-time 10 -o "$tmp/not-found" -w '%{http_code}' "$site$path")
  [[ "$code" == 404 ]] || fail "$path returned $code, expected 404"
  grep -Eiq '<meta[^>]*name="robots"[^>]*content="[^"]*noindex' "$tmp/not-found" || fail "404 body lacks noindex"
done

# Verify compression from actual GET responses, not theoretical Vite sizes or HEAD.
for ext in js css; do
  asset=$(grep -oE "/assets/[A-Za-z0-9_.-]+[.]${ext}" "$tmp/index.html" | head -1)
  [[ -n "$asset" ]]
  curl -fsS --max-time 15 --compressed -H 'Accept-Encoding: gzip' -D "$tmp/headers" -o "$tmp/asset" "$site$asset"
  [[ -s "$tmp/asset" ]]
  grep -Eiq '^Content-Encoding:[[:space:]]*gzip[[:space:]]*$' "$tmp/headers" || fail "$asset not gzip-compressed"
  grep -Eiq '^Cache-Control:.*immutable' "$tmp/headers" || fail "$asset lacks immutable cache"
done
echo "Public frontend/API SHA, real HTML hash, SEO routes, gzip and cache verified: $target"
