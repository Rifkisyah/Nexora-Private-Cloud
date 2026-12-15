#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ $# -lt 1 ]]; then
    printf 'Usage: %s {verified-windows-lan-ipv4|--loopback-only|--local-dns} [--vpn-host=hostname] [--allow-new-ca] [--replace]\n' "$0" >&2
    exit 2
fi

lan_mode=$1
lan_ip=$lan_mode
if [[ $lan_mode == --loopback-only || $lan_mode == --local-dns ]]; then
    lan_ip=
fi
shift
vpn_host=
allow_new_ca=false
replace=false
for option in "$@"; do
    case "$option" in
        --allow-new-ca) allow_new_ca=true ;;
        --replace) replace=true ;;
        --vpn-host=*) vpn_host=${option#*=} ;;
        *) printf 'Unknown option.\n' >&2; exit 2 ;;
    esac
done

if [[ $lan_mode == --local-dns && ( $allow_new_ca == true || -n $vpn_host ) ]]; then
    printf 'Local DNS requires the existing CA and the project hostnames.\n' >&2
    exit 2
fi

python3 - "$lan_mode" "$vpn_host" <<'PY'
import ipaddress
import re
import sys

lan_mode, vpn_host = sys.argv[1:]
if lan_mode not in ('--loopback-only', '--local-dns'):
    try:
        address = ipaddress.IPv4Address(lan_mode)
        if not any(address in ipaddress.IPv4Network(net) for net in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')):
            raise ValueError
    except ValueError:
        raise SystemExit('A verified private Windows LAN IPv4 address is required.')

label = r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'
final_label = r'[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?'
if vpn_host and (len(vpn_host) > 253 or vpn_host == 'nextcloud-gateway.private-cloud.invalid'
                 or not re.fullmatch(rf'(?:{label}\.)+{final_label}', vpn_host)):
    raise SystemExit('Invalid private VPN DNS hostname.')
PY

command -v mkcert >/dev/null || { printf 'mkcert is required.\n' >&2; exit 1; }
project_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
secrets_dir="$project_dir/secrets"
target="$secrets_dir/tls"
[[ ! -L "$secrets_dir" && ! -L "$target" ]] || { printf 'The certificate directory must not be a symlink.\n' >&2; exit 1; }
if [[ $lan_mode == --local-dns ]]; then
    target="$target/local-dns"
    [[ ! -L "$target" ]] || { printf 'The certificate directory must not be a symlink.\n' >&2; exit 1; }
fi

ca=$(mkcert -CAROOT)
if [[ -f "$ca/rootCA.pem" && -f "$ca/rootCA-key.pem" ]]; then
    printf 'Reusing the existing mkcert CA.\n'
elif [[ -e "$ca/rootCA.pem" || -e "$ca/rootCA-key.pem" || "$allow_new_ca" == false ]]; then
    printf 'A complete CA is missing. Creating a new CA requires explicit approval.\n' >&2
    exit 1
fi

certificate="$target/server.pem"
key="$target/server-key.pem"
[[ ! -L "$certificate" && ! -L "$key" ]] || { printf 'Certificate files must not be symlinks.\n' >&2; exit 1; }
if [[ -e "$certificate" || -e "$key" ]]; then
    [[ "$replace" == true && -f "$certificate" && -f "$key" ]] || { printf 'Replacing an existing complete pair requires --replace.\n' >&2; exit 1; }
fi

install -d -m 700 "$secrets_dir" "$target"
staging=$(mktemp -d "$target/.pending.XXXXXXXX")
dns_names=(localhost nextcloud-gateway.private-cloud.invalid)
[[ $lan_mode != --local-dns ]] || dns_names+=(nexora.local)
ip_addresses=(127.0.0.1)
[[ -z $lan_ip ]] || ip_addresses+=("$lan_ip")
[[ -z $vpn_host ]] || dns_names+=("$vpn_host")
mkcert -cert-file "$staging/server.pem" -key-file "$staging/server-key.pem" "${dns_names[@]}" "${ip_addresses[@]}"
chmod 644 -- "$staging/server.pem"
chmod 600 -- "$staging/server-key.pem"
for name in "${dns_names[@]}"; do
    openssl verify -purpose sslserver -CAfile "$ca/rootCA.pem" -verify_hostname "$name" "$staging/server.pem"
done
for address in "${ip_addresses[@]}"; do
    openssl verify -purpose sslserver -CAfile "$ca/rootCA.pem" -verify_ip "$address" "$staging/server.pem"
done
certificate_public=$(openssl x509 -in "$staging/server.pem" -noout -pubkey | openssl pkey -pubin -outform DER | sha256sum)
key_public=$(openssl pkey -in "$staging/server-key.pem" -pubout -outform DER | sha256sum)
[[ "$certificate_public" == "$key_public" ]] || { printf 'Generated key does not match the certificate.\n' >&2; exit 1; }
openssl x509 -in "$staging/server.pem" -noout -checkend "$((30 * 86400))"

if [[ -e "$certificate" ]]; then
    previous=$(mktemp -d "$target/previous.XXXXXXXX")
    cp -p -- "$certificate" "$key" "$previous/"
    printf 'Previous server pair saved in %s\n' "$previous"
fi

mv -- "$staging/server.pem" "$certificate"
mv -- "$staging/server-key.pem" "$key"
rmdir -- "$staging"
"$project_dir/scripts/check-cert.sh" "$lan_mode"
