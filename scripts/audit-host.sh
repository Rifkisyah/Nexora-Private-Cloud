#!/usr/bin/env bash
set -uo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd) || exit 1
cd -- "$root" || exit 1

printf '\nDocker\n'
if docker version --format 'client={{.Client.Version}} server={{.Server.Version}}'; then
    docker ps -a --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
    docker ps -aq --filter label=com.docker.compose.project=private-cloud |
        xargs -r docker inspect --type container --format \
            '{{.Name}} image={{.Config.Image}} image_id={{.Image}} state={{.State.Status}} restart={{.HostConfig.RestartPolicy.Name}} {{range .Mounts}}{{.Type}} {{.Name}} {{.Source}} -> {{.Destination}} rw={{.RW}}; {{end}}{{range $net,$value := .NetworkSettings.Networks}}{{$net}} {{end}}'
    docker inspect --type container --format \
        '{{index .Config.Labels "com.docker.compose.project.config_files"}}' private-cloud-nginx-1
    docker exec private-cloud-nginx-1 nginx -t
    for setting in trusted_domains trusted_proxies overwrite.cli.url; do
        printf '%s\n' "$setting"
        docker exec -u www-data cloud-nextcloud php /var/www/html/occ config:system:get "$setting"
    done
else
    printf 'BLOCKED Docker Engine\n'
fi

printf '\nRestic\n'
repository=${RESTIC_REPOSITORY:-$HOME/private-cloud-backup-repo}
password_file=${RESTIC_PASSWORD_FILE:-$HOME/.config/private-cloud-backup/restic-password}
case "$repository" in
    *:*) printf 'BLOCKED non-local Restic repository outside this audit\n' ;;
    *)
        if [[ ! -r "$repository/config" ]]; then
            printf 'BLOCKED Restic repository metadata unavailable\n'
        fi
        if [[ ! -r "$password_file" ]]; then
            printf 'BLOCKED Restic password file unavailable\n'
        fi
        if [[ -r "$repository/config" && -r "$password_file" ]]; then
            if snapshots=$(env -u RESTIC_PASSWORD -u RESTIC_PASSWORD_COMMAND restic --no-lock \
                --repo "$repository" --password-file "$password_file" \
                snapshots --host private-cloud --tag private-cloud,recovery-point --json 2>/dev/null); then
                python3 -c 'import json, sys
rows = json.load(sys.stdin)
if rows:
    print("PASS latest Restic recovery point", max(row["time"] for row in rows))
else:
    print("BLOCKED no matching Restic recovery point")' <<< "$snapshots"
            else
                printf 'BLOCKED Restic could not list recovery points\n'
            fi
        fi
        ;;
esac

printf '\nWindows\n'
if ! powershell.exe -NoProfile -NonInteractive -Command '
    $ErrorActionPreference = "Stop"
    $principal = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
    "Administrator=$($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))"
    Get-NetAdapter -Physical | Select-Object Name,InterfaceIndex,Status | Format-Table -AutoSize
    Get-NetIPAddress -AddressFamily IPv4 | Select-Object InterfaceIndex,IPAddress,PrefixLength,PrefixOrigin | Format-Table -AutoSize
    Get-NetRoute -AddressFamily IPv4 -DestinationPrefix "0.0.0.0/0" -ErrorAction SilentlyContinue |
        Select-Object InterfaceIndex,NextHop | Format-Table -AutoSize
    Get-NetConnectionProfile | Select-Object InterfaceIndex,NetworkCategory,IPv4Connectivity | Format-Table -AutoSize
    Get-Service -Name iphlpsvc,Dnscache | Select-Object Name,Status,StartType | Format-Table -AutoSize
    netsh interface portproxy show all
    Get-NetTCPConnection -State Listen | Where-Object LocalPort -In 80,443,8443,8080,2375,2376,3306,6379,3000,9090 |
        Select-Object LocalAddress,LocalPort,OwningProcess | Format-Table -AutoSize
    Get-NetUDPEndpoint -LocalPort 5353 -ErrorAction SilentlyContinue |
        Select-Object LocalAddress,LocalPort,OwningProcess | Format-Table -AutoSize
    Get-ScheduledTask -TaskName "PrivateCloud-*","NexoraCloud-LocalDNS" -ErrorAction SilentlyContinue |
        Select-Object TaskName,State | Format-Table -AutoSize
    try {
        Get-NetFirewallProfile -PolicyStore ActiveStore |
            Select-Object Name,Enabled,DefaultInboundAction | Format-Table -AutoSize
        $rule = Get-NetFirewallRule -PolicyStore ActiveStore -Name "PrivateCloud-HTTPS-LAN*","NexoraCloud-LocalDNS-HTTPS","NexoraCloud-LocalDNS-mDNS" -ErrorAction SilentlyContinue
        if ($rule) {
            $rule | Select-Object Name,Enabled,Profile,Direction,Action | Format-Table -AutoSize
            $rule | Get-NetFirewallPortFilter | Select-Object Protocol,LocalPort | Format-Table -AutoSize
            $rule | Get-NetFirewallAddressFilter | Select-Object LocalAddress,RemoteAddress | Format-Table -AutoSize
            $rule | Get-NetFirewallInterfaceFilter | Select-Object InterfaceAlias | Format-Table -AutoSize
        }
    } catch {
        Write-Output "BLOCKED Windows Firewall ActiveStore"
    }
'; then
    printf 'BLOCKED Windows host audit\n'
fi
