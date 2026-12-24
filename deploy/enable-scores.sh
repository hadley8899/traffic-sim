#!/usr/bin/env bash
# Lets the website reach the scoreboard. Run once with sudo. Running it again changes nothing.
set -euo pipefail

SITE=/etc/nginx/sites-available/traffic.rh-development.co.uk.conf
SNIPPET=/etc/nginx/snippets/traffic-scores.conf

[ "$(id -u)" = 0 ] || { echo "Run this with sudo."; exit 1; }
[ -f "$SITE" ] || { echo "Cannot find $SITE."; exit 1; }

mkdir -p "$(dirname "$SNIPPET")"
cat > "$SNIPPET" <<'NGINX'
location = /api/daily {
    proxy_pass http://127.0.0.1:18790;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_connect_timeout 3s;
    proxy_read_timeout 10s;
    client_max_body_size 2k;
}
NGINX

if ! grep -q "snippets/traffic-scores.conf" "$SITE"; then
    BACKUP=$(mktemp)
    cp "$SITE" "$BACKUP"
    # Only the first "location / {", which is the one for https.
    sed -i '0,/^[[:space:]]*location \/ {/s//    include snippets\/traffic-scores.conf;\n\n    location \/ {/' "$SITE"
    if ! nginx -t; then
        cat "$BACKUP" > "$SITE"
        rm -f "$BACKUP"
        echo "nginx did not like that, so the site is back as it was."
        exit 1
    fi
    rm -f "$BACKUP"
fi

nginx -t
systemctl reload nginx
echo "Done. The scoreboard is on."
