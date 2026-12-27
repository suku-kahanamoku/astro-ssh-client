#!/bin/sh
set -eu
[ "$RENEWED_LINEAGE" = /etc/letsencrypt/live/sorry-jako.eu ] || exit 0
/usr/bin/docker exec astro-ssh-client-web nginx -t
/usr/bin/docker exec astro-ssh-client-web nginx -s reload
