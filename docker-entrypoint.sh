#!/bin/sh
# TRS container entrypoint.
#
# Injects the deployment base path into index.html at container start, so a
# single image can be served at the domain root (BASE_PATH=/) or any subfolder
# (BASE_PATH=/trs/). Coolify / your reverse proxy must forward requests to this
# container WITHOUT the subfolder prefix (nginx sees paths as if at "/").
#
# BASE_PATH must start and end with "/". Default: "/".

set -e

BASE_PATH="${BASE_PATH:-/}"
# Normalize: ensure leading + trailing slash, collapse duplicates.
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

# Hand off to nginx (runs in the foreground via the official image's entrypoint).
exec nginx -g 'daemon off;'
