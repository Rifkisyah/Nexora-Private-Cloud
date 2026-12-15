#!/usr/bin/env bash
set -euo pipefail

if [[ $# -gt 1 || ( $# -eq 1 && $1 != --apply ) ]]; then
    printf 'Usage: bash %s [--apply]\n' "$0" >&2
    exit 2
fi

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
cd -- "$root"

container=private-cloud-nginx-1
stack=(docker compose -p private-cloud -f docker-compose.yml -f compose/redis.yml
    -f compose/nginx.yml -f compose/https.yml -f compose/frontend.yml)

routing=$(docker inspect --type container --format \
    '{{range .Mounts}}{{if and (eq .Destination "/etc/nginx/conf.d") (not .RW)}}{{.Source}}{{end}}{{end}}' "$container")
case ${routing##*/} in
    frontend-c1-tls.d) stack+=(-f compose/frontend-c1.yml) ;;
    frontend-tls.d) ;;
    *) printf 'Periksa mount konfigurasi Nginx. Rute Nexora yang aktif belum dikenali.\n' >&2; exit 1 ;;
esac

"${stack[@]}" config --quiet
planned_image=$("${stack[@]}" config --images nginx)
active_image_id=$(docker inspect --type container --format '{{.Image}}' "$container")
planned_image_id=$(docker image inspect --format '{{.Id}}' "$planned_image")
if [[ $planned_image_id != "$active_image_id" ]]; then
    printf 'Image Nginx rencana berbeda dari image aktif. Periksa image sebelum melanjutkan.\n' >&2
    exit 1
fi

options=(up -d --no-deps --no-build --pull never)
"${stack[@]}" --dry-run "${options[@]}" nginx

if [[ ${1:-} == --apply ]]; then
    "${stack[@]}" "${options[@]}" --wait nginx
    docker port "$container" 443/tcp
    "${stack[@]}" exec -T nginx nginx -t
fi
