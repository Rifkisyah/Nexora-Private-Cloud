#!/usr/bin/env python3
"""Record selected Docker metadata without exporting container environments."""

import hashlib
import ipaddress
import json
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
import subprocess
import sys
import tarfile


class BackupValidationError(ValueError):
    pass


def docker(*args):
    return json.loads(subprocess.check_output(['docker', *args], stderr=subprocess.DEVNULL))


def runtime():
    names = {'app': 'cloud-nextcloud', 'db': 'cloud-database', 'redis': 'private-cloud-redis-1',
             'cron': 'private-cloud-cron-1', 'nginx': 'private-cloud-nginx-1'}
    services = {}
    frontend_routing = False
    phase_c1_routing = False
    local_dns_routing = False
    for name, container in zip(names, docker('inspect', '--type', 'container', *names.values())):
        labels = container['Config']['Labels']
        if labels.get('com.docker.compose.project') != 'private-cloud' or labels.get('com.docker.compose.service') != name:
            raise BackupValidationError('Unexpected production container')
        if name == 'nginx':
            routing_sources = {
                Path(mount['Source']).name
                for mount in container['Mounts']
                if mount['Destination'] == '/etc/nginx/conf.d' and not mount['RW']
            }
            local_dns_routing = 'local-dns-tls.d' in routing_sources
            phase_c1_routing = local_dns_routing or 'frontend-c1-tls.d' in routing_sources
            frontend_routing = phase_c1_routing or 'frontend-tls.d' in routing_sources
        image = docker('image', 'inspect', container['Image'])[0]
        services[name] = {'id': container['Id'], 'image': container['Config']['Image'],
                          'image_id': container['Image'], 'digests': image.get('RepoDigests') or [],
                          'running': container['State']['Running'], 'health': container['State'].get('Health', {}).get('Status'),
                          'networks': sorted(container['NetworkSettings']['Networks']),
                          'ports': container['NetworkSettings']['Ports'] or {},
                          'mounts': [{k: m.get(k) for k in ('Type', 'Name', 'Destination', 'RW')} for m in container['Mounts']]}
    for name in ('app', 'db', 'nginx', 'redis'):
        if not services[name]['running'] or services[name]['health'] != 'healthy':
            raise BackupValidationError(f'Required service {name} is not running and healthy')
    for service, volume, mount in [('app', 'nextcloud_data', '/var/www/html'), ('db', 'db_data', '/var/lib/mysql')]:
        found = [m for m in services[service]['mounts'] if m['Type'] == 'volume']
        if found != [{'Type': 'volume', 'Name': f'private-cloud_{volume}', 'Destination': mount, 'RW': True}]:
            raise BackupValidationError('Production volume does not match baseline')
    for mount in services['app']['mounts']:
        destination = mount['Destination']
        known_bind = destination == '/run/secrets/redis_password' or (
            destination.startswith('/var/www/html/config/') and destination.endswith('.config.php'))
        if mount['Type'] != 'volume' and (mount['Type'] != 'bind' or mount['RW'] or not known_bind):
            raise BackupValidationError('App has an extra mount that requires a separate backup plan')
    if any(any(services[name]['ports'].values()) for name in ('app', 'db', 'redis', 'cron')):
        raise BackupValidationError('Unexpected published production port')
    ports = services['nginx']['ports']
    if ports.get('80/tcp') != [{'HostIp': '127.0.0.1', 'HostPort': '8080'}]:
        raise BackupValidationError('HTTP loopback does not match gateway baseline')
    https = ports.get('443/tcp') or []
    if any(port['HostPort'] != '8443' for port in https) or (https and not any(p['HostIp'] == '127.0.0.1' for p in https)):
        raise BackupValidationError('Unexpected HTTPS publication')
    lan = [p['HostIp'] for p in https if p['HostIp'] != '127.0.0.1']
    private_subnets = tuple(map(ipaddress.ip_network, ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')))
    if len(lan) > 1 or (lan and not any(ipaddress.ip_address(lan[0]) in network for network in private_subnets)):
        raise BackupValidationError('Unexpected LAN binding')
    files = ['docker-compose.yml', 'compose/redis.yml', 'compose/nginx.yml']
    if https:
        files.append('compose/https.yml')
    if lan:
        files.append('compose/lan.yml')
    if frontend_routing:
        if not https:
            raise BackupValidationError('Nexora routing requires the HTTPS overlay')
        files.append('compose/frontend.yml')
        if phase_c1_routing:
            files.append('compose/frontend-c1.yml')
    if local_dns_routing:
        if lan:
            raise BackupValidationError('Local DNS gateway must bind Docker to loopback only')
        files.append('compose/local-dns.yml')
    return {'project': 'private-cloud', 'services': services, 'compose_files': files,
            'url': 'https://localhost:8443' if https else 'http://localhost:8080', 'lan': lan[0] if lan else ''}


def manifest(stage, snapshot_tag, nextcloud_version, maintenance, downtime, db_version):
    stage = Path(stage)
    metadata = json.loads((stage / 'runtime.json').read_text())
    metadata.update({'format': 1, 'captured_at': datetime.now(timezone.utc).isoformat(), 'snapshot_tag': snapshot_tag,
                     'nextcloud_version': nextcloud_version, 'mariadb_version': db_version,
                     'initial_maintenance': maintenance == 'true', 'downtime_seconds': int(downtime)})
    files = ('nextcloud.tar', 'nextcloud.sql', 'infrastructure.tar')
    metadata['artifacts'] = {}
    for name in files:
        with (stage / name).open('rb') as source:
            metadata['artifacts'][name] = {'bytes': (stage / name).stat().st_size,
                                           'sha256': hashlib.file_digest(source, 'sha256').hexdigest()}
    with tarfile.open(stage / 'nextcloud.tar') as archive:
        for entry in archive:
            parts = PurePosixPath(entry.name).parts
            if entry.isfile() and len(parts) >= 4 and parts[0] == 'data' and parts[2] == 'files':
                with archive.extractfile(entry) as sample:
                    metadata['sample'] = {'path': entry.name, 'sha256': hashlib.file_digest(sample, 'sha256').hexdigest(),
                                          'uid': entry.uid, 'gid': entry.gid, 'mode': entry.mode & 0o7777}
                break
    (stage / 'manifest.json').write_text(json.dumps(metadata, indent=2)+'\n')


def verify(stage):
    stage = Path(stage)
    metadata = json.loads((stage / 'manifest.json').read_text())
    if metadata['format'] != 1 or metadata['project'] != 'private-cloud':
        raise BackupValidationError('Unexpected recovery manifest')
    for name in ('nextcloud.tar', 'nextcloud.sql', 'infrastructure.tar'):
        with (stage / name).open('rb') as source:
            if hashlib.file_digest(source, 'sha256').hexdigest() != metadata['artifacts'][name]['sha256']:
                raise BackupValidationError('Artifact checksum mismatch')
    print('PASS: recovered artifact checksums')


if __name__ == '__main__':
    try:
        command, *args = sys.argv[1:]
        if command == 'runtime':
            print(json.dumps(runtime(), indent=2))
        elif command == 'manifest':
            manifest(*args)
        elif command == 'verify':
            verify(*args)
        else:
            raise ValueError('Unknown metadata command')
    except BackupValidationError as exc:
        print(f'Backup metadata validation failed: {exc}.', file=sys.stderr)
        raise SystemExit(1)
    except (OSError, ValueError, KeyError, subprocess.SubprocessError, tarfile.TarError) as exc:
        print(f'Backup metadata validation failed ({type(exc).__name__}).', file=sys.stderr)
        raise SystemExit(1)
