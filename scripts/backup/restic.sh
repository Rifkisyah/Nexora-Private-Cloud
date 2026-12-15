#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
helper="$root/scripts/backup/runtime.py"
state=$(realpath -m -- "${BACKUP_STATE_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/private-cloud-backup}")
export RESTIC_REPOSITORY=$(realpath -m -- "${RESTIC_REPOSITORY:-$HOME/private-cloud-backup-repo}")
export RESTIC_PASSWORD_FILE=$(realpath -m -- "${RESTIC_PASSWORD_FILE:-$HOME/.config/private-cloud-backup/restic-password}")
unset RESTIC_PASSWORD RESTIC_PASSWORD_COMMAND
export RESTIC_HOST=private-cloud
export GOMAXPROCS=${BACKUP_GOMAXPROCS:-2}
export TZ=Asia/Jakarta
stage="$state/stage"
log="$state/operations.log"
command_name=${1:-help}
if (($#)); then shift; fi
compose=()
paused_app=0
paused_cron=0
owns_stage=0
run_started=$SECONDS

die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
note() { printf '%s %s\n' "$(date -Iseconds)" "$*" | tee -a "$log"; }

case "$command_name" in
    help) printf '%s\n' 'Usage: restic.sh {init|backup|list|check [--read-data]|retention|restore ID DIRECTORY|restore-test ID|status}'; exit 0 ;;
    init|backup|list|check|retention|restore|restore-test|status) ;;
    *) die 'Unknown command. Run restic.sh help.' ;;
esac

case "$RESTIC_REPOSITORY/" in "$root/"*) die 'Repository must be outside the project.' ;; esac
case "$RESTIC_PASSWORD_FILE" in "$RESTIC_REPOSITORY"|"$RESTIC_REPOSITORY/"*) die 'Password must be stored outside the repository.' ;; esac
case "$RESTIC_REPOSITORY/" in "$state/"*) die 'Repository must be outside the staging area.' ;; esac
case "$state/" in "$RESTIC_REPOSITORY/"*) die 'Staging must be outside the repository.' ;; esac
case "$RESTIC_PASSWORD_FILE" in "$stage/"*) die 'Password file must be outside staging.' ;; esac

mkdir -p -- "$state"
[[ -O $state && $(stat -c %a -- "$state") == 700 ]] || die 'Backup state directory must be owned by the current user and have mode 700.'
exec 9>"$state/run.lock"
flock -n 9 || die 'Another backup operation is in progress.'
if [[ -f $log ]] && (( $(stat -c %s -- "$log") > 1048576 )); then
    mv -f -- "$log" "$log.1"
fi

status_response() {
    if [[ $base_url == https:* ]]; then
        curl -fsS --noproxy '*' --max-time 5 --cacert "$ca_file" "$base_url/status.php"
    else
        curl -fsS --noproxy '*' --max-time 5 "$base_url/status.php"
    fi
}

resume() {
    local attempt response restored=0
    if ((paused_app)); then
        "${compose[@]}" start app >/dev/null 2>&1 || return 1
        for attempt in {1..30}; do
            if response=$(status_response 2>/dev/null) && python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(not(d["installed"] and not d["needsDbUpgrade"] and str(d["maintenance"]).lower()==sys.argv[1]))' "$maintenance" <<< "$response"; then
                restored=1
                break
            fi
            sleep 2
        done
        ((restored)) || return 1
        paused_app=0
    fi
    if ((paused_cron)); then
        "${compose[@]}" start cron >/dev/null 2>&1 || return 1
        paused_cron=0
    fi
}

finish() {
    local result=$?
    trap - EXIT
    if ! resume; then
        note 'FAIL: could not restore the original service state; inspect app and cron immediately.'
        result=1
    fi
    if ((owns_stage)); then
        rm -f -- "$stage"/{nextcloud.tar,nextcloud.sql,infrastructure.tar,runtime.json,manifest.json} "$state"/{restic-run.json,tool-errors.log}
    fi
    if ((result)); then note "FAIL command=$command_name exit=$result duration_seconds=$((SECONDS-run_started))"; fi
    exit "$result"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if [[ $command_name == status ]]; then
    printf 'Repository: %s\n' "$RESTIC_REPOSITORY"
    if [[ -f $log ]]; then tail -n 15 -- "$log"; fi
    if [[ -d $RESTIC_REPOSITORY ]]; then du -sh -- "$RESTIC_REPOSITORY"; fi
    exit 0
fi

command -v restic >/dev/null || die 'Restic is not installed.'

if [[ $command_name == init ]]; then
    if [[ -e $RESTIC_REPOSITORY/config ]]; then
        [[ -f $RESTIC_PASSWORD_FILE && -O $RESTIC_PASSWORD_FILE && $(stat -c %a -- "$RESTIC_PASSWORD_FILE") == 600 ]] || die 'Existing repository needs its original mode-600 password file.'
        restic cat config >/dev/null 2>&1 || die 'Existing repository could not be opened. No replacement was made.'
        note 'PASS existing encrypted repository opened; no reinitialization'
        exit 0
    fi
    mkdir -p -- "$RESTIC_REPOSITORY"
    [[ -O $RESTIC_REPOSITORY && $(stat -c %a -- "$RESTIC_REPOSITORY") == 700 ]] || die 'Repository directory must be owned by the current user and have mode 700.'
    available=$(df -B1 --output=avail -- "$RESTIC_REPOSITORY" | tail -n 1 | tr -d ' ')
    [[ $available =~ ^[0-9]+$ ]] && ((available >= 256*1024*1024)) || die 'Not enough space to initialize the repository safely.'
    [[ -z $(find "$RESTIC_REPOSITORY" -mindepth 1 -maxdepth 1 -print -quit) ]] || die 'Repository directory is not empty.'
    if [[ ! -e $RESTIC_PASSWORD_FILE ]]; then
        mkdir -p -- "$(dirname -- "$RESTIC_PASSWORD_FILE")"
        (set -o noclobber; openssl rand -hex 32 > "$RESTIC_PASSWORD_FILE")
    fi
    [[ -f $RESTIC_PASSWORD_FILE && -O $RESTIC_PASSWORD_FILE && $(stat -c %a -- "$RESTIC_PASSWORD_FILE") == 600 ]] || die 'Password file must be owned by the current user and have mode 600.'
    restic init >/dev/null 2>&1 || die 'Repository initialization failed.'
    restic cat config >/dev/null 2>&1 || die 'New repository could not be reopened.'
    note "PASS initialized encrypted repository ($(restic version | head -n 1))"
    exit 0
fi

[[ -f $RESTIC_PASSWORD_FILE && -O $RESTIC_PASSWORD_FILE && $(stat -c %a -- "$RESTIC_PASSWORD_FILE") == 600 ]] || die 'Password file must be owned by the current user and have mode 600.'
[[ -d $RESTIC_REPOSITORY && -O $RESTIC_REPOSITORY && $(stat -c %a -- "$RESTIC_REPOSITORY") == 700 ]] || die 'Repository directory must have mode 700 and be owned by the current user.'
restic cat config >/dev/null 2>&1 || die 'Repository access validation failed.'

case "$command_name" in
    list) restic snapshots --host "$RESTIC_HOST" --tag private-cloud,recovery-point ;;
    check)
        args=()
        case "${1:-}" in '') ;; --read-data) args+=(--read-data) ;; *) die 'Use check or check --read-data.' ;; esac
        (($# <= 1)) || die 'Unexpected check argument.'
        restic check "${args[@]}" || die 'Restic integrity verification failed.'
        note "PASS restic check ${args[*]} duration_seconds=$((SECONDS-run_started))"
        ;;
    retention)
        (($# == 0)) || die 'This command supports dry-run only.'
        restic forget --dry-run --host "$RESTIC_HOST" --tag private-cloud,recovery-point \
            --group-by host,paths --keep-daily 7 --keep-weekly 4 --keep-monthly 3 --keep-tag keep
        note 'PASS retention dry-run; no snapshots removed'
        ;;
    restore|restore-test)
        [[ ${1:-} =~ ^[0-9a-f]{8,64}$ ]] || die 'Select a recovery-point snapshot ID from list.'
        snapshot=$(restic snapshots --json --host "$RESTIC_HOST" --tag private-cloud,recovery-point | python3 -c '
import json,sys
rows=[s for s in json.load(sys.stdin) if s["id"].startswith(sys.argv[1])]
if len(rows)!=1 or len(rows[0]["paths"])!=1: raise SystemExit("Snapshot not found or ambiguous")
print(rows[0]["id"]+"\n"+rows[0]["paths"][0])' "$1")
        id=${snapshot%%$'\n'*}
        source_path=${snapshot#*$'\n'}
        [[ $source_path == /* && $(basename -- "$source_path") == stage ]] || die 'Unexpected recovery path.'
        if [[ $command_name == restore ]]; then
            (($# == 2)) || die 'Usage: restic.sh restore SNAPSHOT EMPTY_NEW_DIRECTORY.'
            destination=$(realpath -m -- "$2")
            [[ ! -e $destination ]] || die 'Restore destination must be new.'
            case "$destination/" in "$root/"*|"$RESTIC_REPOSITORY/"*|"$stage/"*) die 'Restore destination conflicts with protected paths.' ;; esac
            mkdir -m 700 -- "$destination"
        else
            (($# == 1)) || die 'Usage: restic.sh restore-test SNAPSHOT.'
            destination=$(mktemp -d "$state/restore-test.XXXXXXXX")
        fi
        restore_bytes=$(restic stats --mode restore-size --json "$id" | python3 -c 'import json,sys; n=json.load(sys.stdin)["total_size"]; assert type(n) is int and n>0; print(n)')
        available=$(df -B1 --output=avail -- "$destination" | tail -n 1 | tr -d ' ')
        [[ $available =~ ^[0-9]+$ ]] && ((available >= restore_bytes + 256*1024*1024)) || die 'Restore destination is too small.'
        if mountpoint -q /mnt/c; then
            available=$(df -B1 --output=avail -- /mnt/c | tail -n 1 | tr -d ' ')
            multiplier=1
            if [[ $command_name == restore-test ]]; then multiplier=2; fi
            [[ $available =~ ^[0-9]+$ ]] && ((available >= multiplier*restore_bytes + 256*1024*1024)) || die 'Windows host disk is too small for the planned restore.'
        fi
        payload="$destination$source_path"
        mkdir -p -- "$payload"
        restic restore "$id:$source_path" --target "$payload" --verify >/dev/null 2>&1 || die 'Restore failed; inspect the private target.'
        python3 "$helper" verify "$payload"
        note "PASS restore id=$id duration_seconds=$((SECONDS-run_started)) target=$destination"
        if [[ $command_name == restore-test ]]; then
            "$root/scripts/backup/restore-test.sh" "$payload" "$destination"
            note "PASS isolated restore id=$id duration_seconds=$((SECONDS-run_started))"
        fi
        ;;
    backup)
        (($# == 0)) || die 'Backup does not accept positional arguments.'
        for tool in docker curl tar python3 openssl sha256sum; do command -v "$tool" >/dev/null || die "Missing dependency: $tool"; done
        [[ ! -L $root/backups ]] || die 'Project backup lock directory must not be a symlink.'
        mkdir -p -- "$root/backups"
        exec 8>>"$root/backups/.restic-operation.lock"
        flock -n 8 || die 'Another backup of this application is in progress.'
        note 'START backup'
        cd -- "$root"
        mkdir -p -- "$stage"
        [[ ! -L $stage && -O $stage && $(stat -c %a -- "$stage") == 700 && -z $(find "$stage" -mindepth 1 -maxdepth 1 -print -quit) ]] || die 'Staging directory must be private and empty.'
        owns_stage=1
        python3 "$helper" runtime > "$stage/runtime.json"
        read_value() { python3 -c 'import json,sys; print(json.load(sys.stdin)[sys.argv[1]])' "$1" < "$stage/runtime.json"; }
        base_url=$(read_value url)
        ca_file=${BACKUP_CA_FILE:-}
        if [[ $base_url == https:* ]]; then
            if [[ -z $ca_file ]]; then ca_file="$(mkcert -CAROOT)/rootCA.pem"; fi
            [[ -r $ca_file ]] || die 'A readable public CA is required for HTTPS checks.'
        else
            note 'NOTICE: production baseline is HTTP; no HTTPS configuration will be changed.'
        fi
        export PRIVATE_CLOUD_LAN_IP=$(read_value lan)
        compose=(docker compose --project-directory "$root" -p private-cloud)
        layers=$(python3 -c 'import json,sys; print("\n".join(json.load(sys.stdin)["compose_files"]))' < "$stage/runtime.json")
        while IFS= read -r file; do compose+=(-f "$file"); done <<< "$layers"
        "${compose[@]}" config --quiet 2>"$state/tool-errors.log" || die 'Active Compose files did not validate.'
        source_info=$(status_response)
        read -r version maintenance <<< "$(python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["installed"] and not d["needsDbUpgrade"]; print(d["versionstring"],str(d["maintenance"]).lower())' <<< "$source_info")"
        [[ $("${compose[@]}" exec -T -u www-data app php occ config:system:get datadirectory 2>"$state/tool-errors.log") == /var/www/html/data ]] || die 'An external data directory requires a separate backup.'
        external_app=$("${compose[@]}" exec -T -u www-data app php occ app:list --output=json 2>"$state/tool-errors.log" | python3 -c 'import json,sys; print(int("files_external" in json.load(sys.stdin)["enabled"]))')
        if [[ $external_app == 1 ]]; then note 'NOTICE: external storage is enabled; data outside the named volume requires a separate recovery point.'; fi
        app_image=$(python3 -c 'import json,sys; print(json.load(sys.stdin)["services"]["app"]["image_id"])' < "$stage/runtime.json")
        cron_was_running=$(python3 -c 'import json,sys; print(int(json.load(sys.stdin)["services"]["cron"]["running"]))' < "$stage/runtime.json")
        db_version=$("${compose[@]}" exec -T db mariadbd --version 2>"$state/tool-errors.log")
        db_stats=$("${compose[@]}" exec -T db sh -ec 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb -uroot --batch --skip-column-names' 2>"$state/tool-errors.log" <<'SQL'
SELECT COALESCE(SUM(DATA_LENGTH+INDEX_LENGTH),0), COALESCE(SUM(ENGINE <> 'InnoDB'),0)
FROM information_schema.TABLES WHERE TABLE_SCHEMA='nextcloud' AND TABLE_TYPE='BASE TABLE';
SQL
)
        read -r db_bytes non_transactional <<< "$db_stats"
        [[ $db_bytes =~ ^[0-9]+$ && $non_transactional == 0 ]] || die 'Unexpected schema or non-transactional database tables.'
        source_bytes=$("${compose[@]}" exec -T app du -sbx /var/www/html 2>"$state/tool-errors.log" | awk '{print $1}')
        [[ $source_bytes =~ ^[0-9]+$ ]] || die 'Could not measure the application source.'
        required=$((source_bytes + 3*db_bytes + 256*1024*1024))
        for dir in "$stage" "$RESTIC_REPOSITORY"; do
            available=$(df -B1 --output=avail -- "$dir" | tail -n 1 | tr -d ' ')
            [[ $available =~ ^[0-9]+$ ]] && ((available >= required)) || die 'Not enough space for staging or repository.'
        done
        if mountpoint -q /mnt/c; then
            available=$(df -B1 --output=avail -- /mnt/c | tail -n 1 | tr -d ' ')
            [[ $available =~ ^[0-9]+$ ]] && ((available >= 2*required)) || die 'Windows host disk cannot accommodate initial staging and repository growth.'
        fi

        config_paths=(docker-compose.yml compose config scripts docs README.md AGENTS.md .gitignore .env.example .env secrets/redis_password)
        if [[ -f gateway/Dockerfile ]]; then
            config_paths+=(gateway/Dockerfile gateway/Dockerfile.dockerignore gateway/app gateway/requirements.txt
                frontend/package.json frontend/package-lock.json frontend/index.html frontend/tsconfig.json
                frontend/vite.config.ts frontend/src frontend/public)
        fi
        if [[ $base_url == https:* ]]; then
            config_paths+=(secrets/tls/server.pem secrets/tls/server-key.pem)
            if [[ " ${layers//$'\n'/ } " == *' compose/local-dns.yml '* ]]; then
                config_paths+=(secrets/tls/local-dns/server.pem secrets/tls/local-dns/server-key.pem)
            fi
            if [[ -f secrets/tls/private-cloud-rootCA.cer ]]; then config_paths+=(secrets/tls/private-cloud-rootCA.cer); fi
        fi
        tar -C "$root" --exclude='*/rootCA-key.pem' --exclude='*/.mkcert' --exclude='*/__pycache__' \
            --create --file "$stage/infrastructure.tar" -- "${config_paths[@]}" 2>"$state/tool-errors.log" || die 'Infrastructure archive failed.'

        downtime_started=$SECONDS
        if ((cron_was_running)); then
            paused_cron=1
            "${compose[@]}" stop --timeout 60 cron >/dev/null 2>"$state/tool-errors.log"
        fi
        paused_app=1
        "${compose[@]}" stop --timeout 60 app >/dev/null 2>"$state/tool-errors.log"
        for service in app cron; do
            [[ $("${compose[@]}" ps --status running --services "$service") != "$service" ]] || die 'Service did not stop safely.'
        done
        "${compose[@]}" exec -T db sh -ec 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb-dump -uroot --single-transaction --skip-lock-tables --skip-dump-date --default-character-set=utf8mb4 --routines --events --triggers --databases nextcloud' > "$stage/nextcloud.sql" 2>"$state/tool-errors.log" || die 'Database dump failed.'
        [[ -s $stage/nextcloud.sql ]] && grep -qm1 '^CREATE TABLE ' "$stage/nextcloud.sql" || die 'Database dump has no table schema.'
        docker run --rm --pull never --network none --read-only --memory 192m \
            --mount 'type=volume,src=private-cloud_nextcloud_data,dst=/source,readonly' --entrypoint tar "$app_image" \
            --numeric-owner --acls --xattrs --sparse -C /source -cpf - . > "$stage/nextcloud.tar" 2>"$state/tool-errors.log" || die 'Nextcloud volume archive failed.'
        [[ -s $stage/nextcloud.tar ]] || die 'Volume archive is empty.'
        resume || die 'Could not resume original services.'
        downtime=$((SECONDS-downtime_started))
        note "PASS service state restored maintenance=$maintenance cron_previously_running=$cron_was_running downtime_seconds=$downtime"

        tag="run-$(date -u +%Y%m%dT%H%M%S)-$(openssl rand -hex 4)"
        python3 "$helper" manifest "$stage" "$tag" "$version" "$maintenance" "$downtime" "$db_version"
        if ! restic backup --json --force --host "$RESTIC_HOST" --group-by host,paths --tag private-cloud --tag pending --tag "$tag" "$stage" > "$state/restic-run.json" 2>"$state/tool-errors.log"; then
            die 'Restic backup failed. Any pending snapshot remains outside the recovery-point list.'
        fi
        summary=$(python3 -c 'import json,sys; rows=[json.loads(line) for line in sys.stdin]; row=next(r for r in reversed(rows) if r["message_type"]=="summary" and r.get("snapshot_id")); print(row["snapshot_id"],row["total_bytes_processed"],row["data_added"])' < "$state/restic-run.json")
        read -r id processed added <<< "$summary"
        test "$(restic dump "$id" "$stage/manifest.json" | sha256sum | cut -d' ' -f1)" = "$(sha256sum "$stage/manifest.json" | cut -d' ' -f1)" || die 'Pending snapshot manifest does not match.'
        restic tag --remove pending --add recovery-point "$id" >/dev/null 2>"$state/tool-errors.log" || die 'Could not promote the pending snapshot.'
        id=$(restic snapshots --json --host "$RESTIC_HOST" --tag "private-cloud,recovery-point,$tag" | python3 -c 'import json,sys; s=json.load(sys.stdin); assert len(s)==1; print(s[0]["id"][:12])')
        note "PASS backup snapshot=$id duration_seconds=$((SECONDS-run_started)) processed_bytes=$processed added_bytes=$added db_bytes=$(stat -c %s -- "$stage/nextcloud.sql")"
        ;;
esac
