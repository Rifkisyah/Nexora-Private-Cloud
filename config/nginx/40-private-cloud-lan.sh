#!/bin/sh
set -eu

lan_address=${PRIVATE_CLOUD_LAN_IP:-}
vpn_host=${PRIVATE_CLOUD_VPN_HOST:-}
nexora_port=${NEXORA_LAN_PORT:-}
map_file=/run/private-cloud-tls/lan-host.map

case "$nexora_port" in
    ''|443|8443) ;;
    *) echo 'Invalid Nexora LAN port' >&2; exit 1 ;;
esac

case "$lan_address" in
    *[!0-9.]*) echo 'Invalid private LAN IPv4 address' >&2; exit 1 ;;
esac

if [ -n "$lan_address" ] && ! printf '%s\n' "$lan_address" | awk -F. '
    NF != 4 { exit 1 }
    { for (i = 1; i <= 4; i++) if ($i !~ /^(0|[1-9][0-9]*)$/ || $i > 255) exit 1 }
    !($1 == 10 || ($1 == 172 && $2 >= 16 && $2 <= 31) || ($1 == 192 && $2 == 168)) { exit 1 }
'; then
    echo 'Invalid private LAN IPv4 address' >&2
    exit 1
fi

case "$vpn_host" in
    *[!a-z0-9.-]*) echo 'Invalid private VPN DNS hostname' >&2; exit 1 ;;
esac

if [ -n "$vpn_host" ] && ! printf '%s\n' "$vpn_host" | awk -F. '
    NF < 2 || length($0) > 253 || $0 == "nextcloud-gateway.private-cloud.invalid" { exit 1 }
    $NF !~ /^[a-z]/ { exit 1 }
    { for (i = 1; i <= NF; i++) if (length($i) > 63 || $i !~ /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/) exit 1 }
'; then
    echo 'Invalid private VPN DNS hostname' >&2
    exit 1
fi

{
    if [ -n "$lan_address" ]; then
        printf '443:%s:8443 %s:8443;\n' "$lan_address" "$lan_address"
    fi
    if [ -n "$vpn_host" ]; then
        printf '443:%s:8443 %s:8443;\n' "$vpn_host" "$vpn_host"
    fi
    case "$nexora_port" in
        443) printf '%s\n' '443:nexora.local nexora.local;' '443:nexora.local:443 nexora.local;' ;;
        8443) printf '%s\n' '443:nexora.local:8443 nexora.local:8443;' ;;
    esac
} > "$map_file"

case "$nexora_port" in
    443) authority=nexora.local ;;
    8443) authority=nexora.local:8443 ;;
esac
if [ -n "$nexora_port" ]; then
    printf 'nexora.local %s;\nnexora.local:80 %s;\n' "$authority" "$authority" \
        > /run/private-cloud-tls/nexora-http.map
fi
