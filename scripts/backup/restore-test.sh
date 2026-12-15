#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
[[ $# == 2 ]] || { printf 'Invoke via restic.sh restore-test.\n' >&2; exit 2; }
payload=$(realpath -e -- "$1")
target=$(realpath -e -- "$2")
[[ $(basename -- "$target") == restore-test.* && $payload == "$target/"* && $(basename -- "$payload") == stage ]] || exit 2
project="private-cloud-recovery-$(openssl rand -hex 6)"
manifest="$payload/manifest.json"
started=$SECONDS
command -v docker >/dev/null

image_data() {
    python3 -c 'import json,sys; d=json.load(open(sys.argv[1]))["services"][sys.argv[2]]; print(d[sys.argv[3]])' "$manifest" "$1" "$2"
}
export RESTORE_APP_IMAGE=$(image_data app image)
export RESTORE_DB_IMAGE=$(image_data db image)
[[ $(docker image inspect --format '{{.Id}}' "$RESTORE_APP_IMAGE") == "$(image_data app image_id)" ]] || { printf 'Snapshot Nextcloud image unavailable.\n' >&2; exit 1; }
[[ $(docker image inspect --format '{{.Id}}' "$RESTORE_DB_IMAGE") == "$(image_data db image_id)" ]] || { printf 'Snapshot MariaDB image unavailable.\n' >&2; exit 1; }
[[ -z $(docker volume ls --quiet --filter "label=com.docker.compose.project=$project") ]] || exit 1
export RESTORE_ROOT_PASSWORD=$(openssl rand -hex 32)
export RESTORE_DB_PASSWORD=$(openssl rand -hex 32)
testing=(docker compose -p "$project" --env-file /dev/null -f "$root/compose/restore-test.yml")

finish() {
    local result=$?
    trap - EXIT
    if ! "${testing[@]}" stop --timeout 20 >/dev/null 2>&1; then result=1; fi
    rm -f -- "$target/restore-errors.log"
    if ((result)); then printf 'FAIL isolated recovery; inspect retained project %s.\n' "$project" >&2; fi
    exit "$result"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

printf 'Isolated Compose project: %s\n' "$project"
"${testing[@]}" config --quiet
"${testing[@]}" up -d --no-deps --no-build --pull never --wait --wait-timeout 90 db >/dev/null 2>"$target/restore-errors.log"
"${testing[@]}" exec -T db sh -ec 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb -uroot' < "$payload/nextcloud.sql" >/dev/null 2>"$target/restore-errors.log"
printf 'PASS: logical MariaDB dump imported into isolated database\n'
"${testing[@]}" create --no-build --pull never app >/dev/null 2>"$target/restore-errors.log"
volume="${project}_files"
[[ $(docker volume inspect --format '{{index .Labels "com.docker.compose.project"}}' "$volume") == "$project" ]] || exit 1
docker run --rm -i --pull never --network none --memory 192m \
    --mount "type=volume,src=$volume,dst=/target" --entrypoint tar "$RESTORE_APP_IMAGE" \
    --numeric-owner --same-owner --acls --xattrs --same-permissions -C /target -xpf - < "$payload/nextcloud.tar" 2>"$target/restore-errors.log"

docker run --rm -i --pull never --network none --memory 128m -e RESTORE_DB_PASSWORD \
    --mount "type=volume,src=$volume,dst=/target" --entrypoint php "$RESTORE_APP_IMAGE" -r '
$path = "/target/config/zz-recovery-test.config.php";
$settings = ["dbhost"=>"db", "dbname"=>"nextcloud", "dbuser"=>"nextcloud", "dbpassword"=>getenv("RESTORE_DB_PASSWORD"),
    "trusted_domains"=>["localhost","127.0.0.1"], "trusted_proxies"=>[], "overwrite.cli.url"=>"http://localhost",
    "memcache.distributed"=>"", "memcache.locking"=>"", "redis"=>[], "maintenance"=>true];
$file = fopen($path, "x");
if (!$file || !fwrite($file, "<?php\n\$CONFIG = " . var_export($settings, true) . ";\n")) exit(1);
fclose($file);
if (!chown($path, "www-data") || !chmod($path, 0600)) exit(1);
' > /dev/null 2>"$target/restore-errors.log"

sample=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("sample",{}).get("path",""))' "$manifest")
if [[ -n $sample ]]; then
    checksum=$(docker run --rm --pull never --network none --read-only --memory 128m \
        --mount "type=volume,src=$volume,dst=/target,readonly" --entrypoint php "$RESTORE_APP_IMAGE" \
        -r '$p=realpath("/target/".$argv[1]); if (!$p || !str_starts_with($p,"/target/data/")) exit(1); printf("%s %d %d %d",hash_file("sha256",$p),fileowner($p),filegroup($p),fileperms($p)&07777);' -- "$sample" 2>"$target/restore-errors.log")
    expected=$(python3 -c 'import json,sys; s=json.load(open(sys.argv[1]))["sample"]; print(s["sha256"],s["uid"],s["gid"],s["mode"])' "$manifest")
    [[ $checksum == "$expected" ]] || exit 1
    printf 'PASS: restored user sample checksum, owner and permissions match archived source\n'
else
    printf 'NOT TESTED: no regular user file sample in archive\n'
fi

"${testing[@]}" start app >/dev/null 2>"$target/restore-errors.log"
ready=0
for attempt in {1..30}; do
    if "${testing[@]}" exec -T -u www-data app php occ status --output=json \
        2>"$target/restore-errors.log" | python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(not (d["installed"] and not d["needsDbUpgrade"]))' 2>/dev/null; then
        ready=1
        break
    fi
    sleep 2
done
((ready)) || exit 1
"${testing[@]}" exec -T -u www-data app php occ maintenance:data-fingerprint >/dev/null 2>"$target/restore-errors.log"
# The clone override intentionally forces maintenance until import and the fingerprint are ready.
"${testing[@]}" exec -T app sed -i "/'maintenance' => true/d" /var/www/html/config/zz-recovery-test.config.php
"${testing[@]}" exec -T -u www-data app php occ maintenance:mode --off >/dev/null 2>"$target/restore-errors.log"
"${testing[@]}" exec -T -u www-data app php occ user:list --output=json \
    2>"$target/restore-errors.log" | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d; print("PASS: recovered accounts available; count="+str(len(d)))'
"${testing[@]}" exec -T app php -r '$r=json_decode(file_get_contents("http://127.0.0.1/status.php"),true); exit($r["installed"]&&!$r["maintenance"]&&!$r["needsDbUpgrade"]?0:1);' \
    2>"$target/restore-errors.log"
printf 'PASS: isolated Nextcloud recovery ready; duration_seconds=%s; no outbound route or published port\n' "$((SECONDS-started))"
