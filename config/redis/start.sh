#!/bin/sh
set -eu

password=$(cat /run/secrets/redis_password)
case "$password" in
    ''|*[!a-f0-9]*) echo 'Invalid Redis secret format' >&2; exit 1 ;;
esac
if [ "${#password}" -ne 64 ]; then
    echo 'Invalid Redis secret length' >&2
    exit 1
fi

digest=$(printf '%s' "$password" | sha256sum)
unset password
umask 077
printf 'user default on #%s ~* &* +@all\n' "${digest%% *}" > /run/private-cloud/users.acl
chown redis:redis /run/private-cloud/users.acl

exec docker-entrypoint.sh redis-server /usr/local/etc/redis/redis.conf
