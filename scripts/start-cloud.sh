#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
cd -- "$root"

stack=(docker compose -p private-cloud -f docker-compose.yml -f compose/redis.yml
    -f compose/nginx.yml -f compose/https.yml)

nginx_https_bindings=$(docker inspect --type container --format \
    '{{range index .HostConfig.PortBindings "443/tcp"}}{{println .HostIp}}{{end}}' private-cloud-nginx-1)
while IFS= read -r address; do
    if [[ -n $address && $address != 127.0.0.1 ]]; then
        stack+=(-f compose/lan.yml)
        break
    fi
done <<< "$nginx_https_bindings"
stack+=(-f compose/frontend.yml)

nginx_routing=$(docker inspect --type container --format \
    '{{range .Mounts}}{{if eq .Destination "/etc/nginx/conf.d"}}{{.Source}}{{end}}{{end}}' private-cloud-nginx-1)
case ${nginx_routing##*/} in
    frontend-c1-tls.d) stack+=(-f compose/frontend-c1.yml) ;;
    local-dns-tls.d) stack+=(-f compose/frontend-c1.yml -f compose/local-dns.yml) ;;
esac

"${stack[@]}" config --quiet
"${stack[@]}" start --wait
"${stack[@]}" ps
