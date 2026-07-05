#!/bin/sh
# TRS container entrypoint.
#
# Injects the deployment base path into index.html at container start, so a
# single image can be served at the domain root (BASE_PATH=/) or any subfolder
# (BASE_PATH=/trs/).
#
# For reverse-proxy (Coolify/Traefik/Caddy) subfolder deploys: nginx inside
# this container handles the prefix itself, so DO NOT strip the prefix at the
# proxy — forward the full /trs/... path. nginx rewrites the HTML asset URLs to
# the prefixed form AND routes both /trs/assets/x and /assets/x so the container
# is robust either way.
#
# BASE_PATH must start and end with "/". Default: "/".

set -e

BASE_PATH="${BASE_PATH:-/}"
# Normalize: ensure leading + trailing slash.
case "$BASE_PATH" in
    */) ;;
    *)  BASE_PATH="$BASE_PATH/" ;;
esac

INDEX="/usr/share/nginx/html/index.html"

if [ "$BASE_PATH" = "/" ]; then
    echo "TRS: serving at domain root (BASE_PATH=/)"
else
    echo "TRS: serving at subfolder (BASE_PATH=$BASE_PATH)"
    # Rewrite absolute asset/icon references to include the base path.
    # The build emits "/assets/...", "/favicon.svg", "/icons.svg".
    sed -i \
        -e "s|href=\"/favicon.svg|href=\"${BASE_PATH}favicon.svg|g" \
        -e "s|href=\"/icons.svg|href=\"${BASE_PATH}icons.svg|g" \
        -e "s|src=\"/assets/|src=\"${BASE_PATH}assets/|g" \
        -e "s|href=\"/assets/|href=\"${BASE_PATH}assets/|g" \
        "$INDEX"
fi

exec nginx -g 'daemon off;'
