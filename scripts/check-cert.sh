#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
    printf 'Usage: %s {verified-windows-lan-ipv4|--loopback-only|--local-dns}\n' "$0" >&2
    exit 2
fi

project_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
tls_dir="$project_dir/secrets/tls"
[[ $1 != --local-dns ]] || tls_dir="$tls_dir/local-dns"
certificate="$tls_dir/server.pem"
key="$tls_dir/server-key.pem"
ca="$(mkcert -CAROOT)/rootCA.pem"

for file in "$certificate" "$key" "$ca"; do
    [[ -r "$file" && -f "$file" ]] || { printf 'Required certificate material is missing.\n' >&2; exit 1; }
done

key_mode=$(stat -c '%a' -- "$key")
if (( (8#$key_mode & 077) != 0 )); then
    printf 'Server key grants access to group or other users.\n' >&2
    exit 1
fi

certificate_public=$(openssl x509 -in "$certificate" -noout -pubkey | openssl pkey -pubin -outform DER | sha256sum)
key_public=$(openssl pkey -in "$key" -pubout -outform DER | sha256sum)
[[ "$certificate_public" == "$key_public" ]] || { printf 'Server key does not match the certificate.\n' >&2; exit 1; }

openssl verify -purpose sslserver -CAfile "$ca" -verify_hostname localhost "$certificate"
openssl verify -purpose sslserver -CAfile "$ca" -verify_ip 127.0.0.1 "$certificate"
if [[ $1 == --local-dns ]]; then
    for host in nexora.local nextcloud-gateway.private-cloud.invalid; do
        openssl verify -purpose sslserver -CAfile "$ca" -verify_hostname "$host" "$certificate"
    done
elif [[ $1 != --loopback-only ]]; then
    openssl verify -purpose sslserver -CAfile "$ca" -verify_ip "$1" "$certificate"
fi
openssl x509 -in "$certificate" -noout -dates -ext subjectAltName
openssl x509 -in "$ca" -noout -fingerprint -sha256
openssl x509 -in "$certificate" -noout -checkend "$((30 * 86400))"
