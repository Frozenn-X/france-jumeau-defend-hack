#!/usr/bin/env bash
# Real Nginx on a temporary loopback vhost; never use the machine's live config.
set -Eeuo pipefail
cd "$(dirname "$0")/../.."
repo="$PWD"
command -v nginx >/dev/null
[[ -s dist/index.html && -s dist/404.html ]]
tmp=$(mktemp -d)
pid=
cleanup() {
  [[ -z "$pid" ]] || { kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; }
  rm -rf -- "$tmp"
}
trap cleanup EXIT
cp -a dist "$tmp/dist"
sha=1234567890123456789012345678901234567890
index_sha=$(sha256sum "$tmp/dist/index.html" | awk '{print $1}')
printf '{"commit":"%s","index_sha256":"%s"}\n' "$sha" "$index_sha" > "$tmp/dist/release-info.json"
# Ask the kernel for an unused loopback port (small race before bind; bind
# failure is explicit). No system service and no privileged port is needed.
port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')
cat > "$tmp/nginx.conf" <<CONF
pid $tmp/nginx.pid;
error_log $tmp/error.log;
daemon off;
events {}
http {
  include /etc/nginx/mime.types;
  access_log off;
  client_body_temp_path $tmp/client;
  proxy_temp_path $tmp/proxy;
  fastcgi_temp_path $tmp/fastcgi;
  uwsgi_temp_path $tmp/uwsgi;
  scgi_temp_path $tmp/scgi;
  server {
    listen 127.0.0.1:$port;
    root $tmp/dist;
    include $repo/ops/nginx-francejumeau-static.conf;
    location = /api/health { default_type application/json; return 200 '{"status":"ok","commit":"$sha"}'; }
    location = /api/ready { default_type application/json; return 200 '{"status":"ready","commit":"$sha"}'; }
    location = /api/geojson/france-regions { default_type application/json; return 200 '{"type":"FeatureCollection","features":[{}]}'; }
    location ^~ /api/ { return 404; }
  }
}
CONF
nginx -p "$tmp" -c "$tmp/nginx.conf" -t
nginx -p "$tmp" -c "$tmp/nginx.conf" &
pid=$!
site="http://127.0.0.1:$port"
for _ in {1..20}; do
  curl -fsS --max-time 1 "$site/" >/dev/null && break
  sleep .2
done
bash ops/check-public-release.sh "$sha" "$site" "$index_sha"
echo 'Real isolated Nginx P0 SEO checks passed'
