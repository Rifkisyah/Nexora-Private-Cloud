#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
case "${1:-}" in
    ''|--bootstrap) ;;
    *) printf 'Usage: %s [--bootstrap]\n' "$0" >&2; exit 2 ;;
esac
(( $# <= 1 )) || exit 2

backup="$root/scripts/backup/restic.sh"
repository=${RESTIC_REPOSITORY:-$HOME/private-cloud-backup-repo}
password_file=${RESTIC_PASSWORD_FILE:-$HOME/.config/private-cloud-backup/restic-password}

if ! python3 "$root/scripts/backup/runtime.py" runtime >/dev/null; then
    printf 'BLOCKED: Docker production baseline could not be verified. No backup was started.\n' >&2
    exit 1
fi

if [[ ! -e "$repository/config" && ! -e "$password_file" && ${1:-} == --bootstrap ]]; then
    bash "$backup" init
elif [[ ! -r "$repository/config" || ! -r "$password_file" ]]; then
    printf 'BLOCKED: Locate the original repository and password file, or use --bootstrap for a new pair.\n' >&2
    exit 1
fi

printf 'Creating a production recovery point. Apache Nextcloud and Cron pause briefly during capture.\n'
backup_output=$(bash "$backup" backup) || { printf '%s\n' "$backup_output"; exit 1; }
printf '%s\n' "$backup_output"
snapshot=$(sed -nE 's/^.* PASS backup snapshot=([0-9a-f]{12}) duration_seconds=.*$/\1/p' <<< "$backup_output")
[[ $snapshot =~ ^[0-9a-f]{12}$ ]] || { printf 'Could not identify the recovery point from this backup.\n' >&2; exit 1; }
bash "$backup" check --read-data
bash "$backup" restore-test "$snapshot"
