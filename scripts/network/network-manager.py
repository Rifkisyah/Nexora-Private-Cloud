import argparse
import asyncio
from collections import Counter
from datetime import datetime, timezone
import http.client
from ipaddress import IPv4Address, IPv4Network
import json
import logging
from logging.handlers import RotatingFileHandler
import os
from pathlib import Path
import socket
import ssl
import subprocess
from tempfile import NamedTemporaryFile
import time


HOSTNAME = 'nexora.local'
UPSTREAM = ('127.0.0.1', 8443)
PRIVATE = tuple(map(IPv4Network, ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')))
ROOT = Path(__file__).resolve().parent
POLL_SECONDS = 5
LOG = logging.getLogger('nexora')


def windows(action, **options):
    powershell = Path(os.environ['SystemRoot']) / 'System32/WindowsPowerShell/v1.0/powershell.exe'
    command = [str(powershell), '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-File',
               str(ROOT / 'windows-network.ps1'), '-Action', action]
    for name, value in options.items():
        command.extend(('-' + name, str(value)))
    timeout = 10 if action == 'Detect' else 45
    try:
        result = subprocess.run(command, capture_output=True, timeout=timeout, check=False)
    except subprocess.TimeoutExpired:
        LOG.warning('Windows network action %s exceeded %s seconds', action, timeout)
        raise
    if result.returncode:
        detail = result.stderr.decode(errors='replace').strip()
        if action == 'Detect' and detail:
            raise RuntimeError(f'Windows network action Detect failed:\n{detail}')
        if detail:
            LOG.error('Windows network action %s failed: %s', action, detail)
        raise RuntimeError(f'Windows network action {action} failed')
    return result.stdout.decode('ascii', errors='replace').strip()


def read_policy(path):
    if not path.exists():
        return []
    data = json.loads(path.read_text(encoding='utf-8'))
    if not isinstance(data, list):
        raise ValueError('Expected a list of network approvals')
    return data


def write_json(path, data):
    temporary = None
    try:
        with NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent,
                                prefix=path.name + '.', delete=False) as handle:
            temporary = Path(handle.name)
            json.dump(data, handle, indent=2)
        for attempt in range(4):
            try:
                temporary.replace(path)
                return
            except PermissionError:
                if attempt == 3:
                    raise
                time.sleep(0.05)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def choose(networks, policy):
    accepted = []
    for network in networks:
        if network.get('firewall_enforced') is not True:
            continue
        ip = IPv4Address(network['ip'])
        subnet = IPv4Network(f"{ip}/{network['prefix']}", strict=False)
        if not any(subnet.subnet_of(private) for private in PRIVATE):
            continue
        if subnet.prefixlen > 30 or ip in (subnet.network_address, subnet.broadcast_address):
            continue
        for rule in policy:
            if any(rule[key] != network[key] for key in ('network_id', 'adapter_id', 'profile')):
                continue
            if network['profile'] != 'Private' and not (
                network['profile'] == 'Public' and rule['allow_public'] is True
            ):
                continue
            remote = (subnet,) if rule['allow_subnet'] is True else tuple(
                IPv4Network(peer + '/32') for peer in rule['peers']
            )
            if not remote or any(not block.subnet_of(subnet) for block in remote):
                continue
            accepted.append((network, subnet, remote))
    return accepted[0] if len(accepted) == 1 else None


def https_status(context, destination, name, port):
    authority = name if port == 443 else f'{name}:{port}'
    result = []
    for path, fields in (
        ('/status.php', {'installed': True, 'maintenance': False, 'needsDbUpgrade': False}),
        ('/nexora-cloud/api/v1/server/status', {'available': True}),
    ):
        with socket.create_connection(destination, timeout=3) as raw:
            with context.wrap_socket(raw, server_hostname=name) as secure:
                message = f'GET {path} HTTP/1.1\r\nHost: {authority}\r\nConnection: close\r\n\r\n'
                secure.sendall(message.encode('ascii'))
                response = http.client.HTTPResponse(secure)
                response.begin()
                if response.status != 200:
                    result.append(False)
                    continue
                body = json.loads(response.read(8192))
                result.append(all(body.get(key) is value for key, value in fields.items()))
    return dict(zip(('nextcloud', 'nexora'), result))


class Relay:
    def __init__(self, address, port, remote, upstream):
        self.address = IPv4Address(address)
        self.remote = remote
        self.upstream = upstream
        self.connections = Counter()
        self.tasks = set()
        self.closing = False
        self.socket = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            self.socket.bind((address, port))
        except BaseException:
            self.socket.close()
            raise
        self.server = None

    async def start(self):
        self.server = await asyncio.start_server(self.accept, sock=self.socket, backlog=32)

    @staticmethod
    async def forward(reader, writer):
        while data := await asyncio.wait_for(reader.read(65536), timeout=300):
            writer.write(data)
            await asyncio.wait_for(writer.drain(), timeout=300)
        if writer.can_write_eof():
            writer.write_eof()

    async def accept(self, reader, writer):
        if self.closing:
            writer.close()
            return
        peer = IPv4Address(writer.get_extra_info('peername')[0])
        allowed = peer == self.address or any(peer in net for net in self.remote)
        if len(self.tasks) >= 32 or self.connections[peer] >= 8 or not allowed:
            writer.close()
            return
        task = asyncio.current_task()
        self.connections[peer] += 1
        self.tasks.add(task)
        upstream = None
        pumps = []
        try:
            source, upstream = await asyncio.wait_for(asyncio.open_connection(*self.upstream), timeout=3)
            pumps = [asyncio.create_task(self.forward(reader, upstream)),
                     asyncio.create_task(self.forward(source, writer))]
            await asyncio.gather(*pumps)
        except (OSError, TimeoutError):
            pass
        finally:
            for pump in pumps:
                pump.cancel()
            if upstream:
                upstream.close()
            writer.close()
            await asyncio.gather(*pumps, return_exceptions=True)
            self.tasks.discard(task)
            self.connections[peer] -= 1
            if self.connections[peer] == 0:
                del self.connections[peer]

    async def close(self):
        self.closing = True
        if self.server:
            self.server.close()
        else:
            self.socket.close()
        tasks = tuple(self.tasks)
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        if self.server:
            await self.server.wait_closed()


class Advertisement:
    def __init__(self, address, port):
        from zeroconf import DNSOutgoing, DNSQuestion, IPVersion, NonUniqueNameException, RecordUpdateListener, ServiceInfo
        from zeroconf.asyncio import AsyncZeroconf

        self.conflict = asyncio.Event()
        self.address = IPv4Address(address).packed
        self.zeroconf = AsyncZeroconf(interfaces=[address], ip_version=IPVersion.V4Only)
        self.service = ServiceInfo('_https._tcp.local.', 'Nexora Cloud._https._tcp.local.',
                                   port=port, server=HOSTNAME + '.', addresses=[self.address],
                                   host_ttl=30, other_ttl=30)
        self.registered = False
        self.outgoing = DNSOutgoing
        self.non_unique = NonUniqueNameException
        self.questions = [DNSQuestion(HOSTNAME + '.', kind, 1) for kind in (1, 28)]
        owner = self

        class ConflictListener(RecordUpdateListener):
            def async_update_records(self, zc, now, records):
                for update in records:
                    record = update.new
                    if (record.name.lower() == HOSTNAME + '.' and record.type in (1, 28)
                            and record.ttl > 0 and record.address != owner.address):
                        owner.conflict.set()

        self.listener = ConflictListener()

    async def start(self):
        zc = self.zeroconf.zeroconf
        await zc.async_wait_for_start()
        zc.async_add_listener(self.listener, self.questions)
        for _ in range(3):
            query = self.outgoing(0)
            for question in self.questions:
                query.add_question(question)
            zc.async_send(query)
            await asyncio.sleep(0.3)
            if self.conflict.is_set():
                raise RuntimeError('Hostname conflict before registration')
        try:
            announcement = await self.zeroconf.async_register_service(self.service, allow_name_change=False)
        except self.non_unique as error:
            self.conflict.set()
            raise RuntimeError('mDNS service name conflict') from error
        self.registered = True
        await announcement
        if self.conflict.is_set():
            raise RuntimeError('Hostname conflict during registration')

    async def close(self):
        try:
            if self.registered:
                goodbye = await self.zeroconf.async_unregister_service(self.service)
                await goodbye
        finally:
            await self.zeroconf.async_close()


async def test_from_client(args):
    from zeroconf import DNSOutgoing, DNSQuestion, IPVersion, RecordUpdateListener
    from zeroconf.asyncio import AsyncZeroconf

    answers = set()

    class AddressListener(RecordUpdateListener):
        def async_update_records(self, zc, now, records):
            for update in records:
                record = update.new
                if record.name.lower() == HOSTNAME + '.' and record.type == 1 and record.ttl > 0:
                    answers.add(IPv4Address(record.address))

    mdns = AsyncZeroconf(interfaces=[str(args.interface_ip)], ip_version=IPVersion.V4Only)
    try:
        zc = mdns.zeroconf
        await zc.async_wait_for_start()
        question = DNSQuestion(HOSTNAME + '.', 1, 1)
        zc.async_add_listener(AddressListener(), question)
        for _ in range(3):
            query = DNSOutgoing(0)
            query.add_question(question)
            zc.async_send(query)
            await asyncio.sleep(0.5)
    finally:
        await mdns.async_close()
    if answers != {args.expected_ip}:
        raise SystemExit(f'FAIL mDNS A record: expected {args.expected_ip}, received {sorted(answers)}')
    print(f'PASS mDNS {HOSTNAME} A {args.expected_ip}')
    context = ssl.create_default_context(cafile=str(args.ca))
    status = await asyncio.to_thread(https_status, context, (str(args.expected_ip), args.port), HOSTNAME, args.port)
    print(json.dumps(status))
    if not all(status.values()):
        raise SystemExit('FAIL HTTPS application status')


async def watch(args):
    context = ssl.create_default_context(cafile=str(args.ca))
    policy_path = args.state / 'approved-networks.json'
    state_path = args.state / 'status.json'
    previous = None
    conflict_network = None
    reason = 'initializing'
    relay = None
    advertisement = None
    local = {'nextcloud': False, 'nexora': False}
    seen = []
    await asyncio.to_thread(windows, 'Disable')

    async def deactivate():
        nonlocal relay, advertisement, previous
        try:
            if relay:
                await relay.close()
        finally:
            relay = None
            try:
                if advertisement:
                    await advertisement.close()
            finally:
                advertisement = None
                previous = None
                await asyncio.to_thread(windows, 'Disable')

    try:
        while True:
            if advertisement and advertisement.conflict.is_set():
                conflict_network = previous
                await deactivate()
            selection = None
            try:
                seen = json.loads(await asyncio.to_thread(windows, 'Detect'))
                selection = choose(seen, read_policy(policy_path))
            except (OSError, ValueError, TypeError, KeyError, RuntimeError, subprocess.TimeoutExpired):
                LOG.warning('Network detection or policy could not be read')
            if conflict_network is not None and conflict_network == selection:
                selection = None
            elif selection is not None and selection != conflict_network:
                conflict_network = None

            if previous != selection and relay:
                await deactivate()

            try:
                local = await asyncio.to_thread(https_status, context, UPSTREAM, 'localhost', 8443)
            except (OSError, ValueError, http.client.HTTPException):
                local = {'nextcloud': False, 'nexora': False}
            if not all(local.values()) and relay:
                await deactivate()

            if selection and not relay and all(local.values()):
                network, subnet, remote = selection
                try:
                    relay = Relay(network['ip'], args.port, remote, UPSTREAM)
                    await asyncio.to_thread(windows, 'Enable', AdapterId=network['adapter_id'],
                                            NetworkId=network['network_id'], Address=network['ip'],
                                            Profile=network['profile'], Port=args.port, RelayPid=os.getpid(),
                                            Subnet=subnet, Remote=','.join(map(str, remote)))
                    await relay.start()
                    lan = await asyncio.to_thread(https_status, context, (network['ip'], args.port), HOSTNAME, args.port)
                    if not all(lan.values()):
                        raise RuntimeError('LAN hostname HTTPS probe failed')
                    current_networks = json.loads(await asyncio.to_thread(windows, 'Detect'))
                    if choose(current_networks, read_policy(policy_path)) != selection:
                        raise RuntimeError('Network changed before mDNS registration')
                    advertisement = Advertisement(network['ip'], args.port)
                    await asyncio.wait_for(advertisement.start(), timeout=8)
                    previous = selection
                    LOG.info('Gateway and mDNS enabled on %s:%s (%s)', network['ip'], args.port, network['profile'])
                except (OSError, ValueError, RuntimeError, ImportError, http.client.HTTPException, subprocess.TimeoutExpired) as error:
                    LOG.warning('LAN enable failed: %s (%s)', type(error).__name__, getattr(error, 'winerror', None))
                    if advertisement and advertisement.conflict.is_set():
                        conflict_network = selection
                    await deactivate()
                    selection = None

            current = ('active' if relay else 'hostname-conflict' if conflict_network else
                       'localhost-unavailable' if not all(local.values()) else 'localhost-only')
            if current != reason:
                LOG.info('Network status %s', current)
                reason = current
            authority = HOSTNAME if args.port == 443 else f'{HOSTNAME}:{args.port}'
            write_json(state_path, {'updated_at': datetime.now(timezone.utc).isoformat(), 'hostname': HOSTNAME,
                       'status': reason, 'networks': seen, 'approved': previous[0] if previous else None,
                       'gateway': bool(relay), 'mdns': bool(advertisement), 'localhost': local,
                       'nextcloud_url': f'https://{authority}/' if relay else 'https://localhost:8443/',
                       'nexora_url': f'https://{authority}/nexora-cloud/' if relay else 'https://localhost:8443/nexora-cloud/'})
            if advertisement:
                try:
                    await asyncio.wait_for(advertisement.conflict.wait(), timeout=POLL_SECONDS)
                except TimeoutError:
                    pass
            else:
                await asyncio.sleep(POLL_SECONDS)
    finally:
        await deactivate()


def approve(args):
    networks = json.loads(windows('Detect'))
    selected = [row for row in networks if row['network_id'] == args.network_id and row['adapter_id'] == args.adapter_id]
    if len(selected) != 1:
        raise SystemExit('Exactly one connected physical adapter must match the supplied identifiers.')
    if args.subnet == bool(args.peer):
        raise SystemExit('Choose either --subnet or one or more --peer IPv4 options.')
    network = selected[0]
    rule = {key: network[key] for key in ('network_id', 'adapter_id', 'profile')}
    rule.update(kind=args.kind, allow_public=args.allow_public, allow_subnet=args.subnet, peers=args.peer)
    if not choose([network], [rule]):
        raise SystemExit('The selected profile, subnet or peer list is outside policy.')
    path = args.state / 'approved-networks.json'
    policy = [entry for entry in read_policy(path) if any(entry[key] != rule[key] for key in ('network_id', 'adapter_id'))]
    write_json(path, policy + [rule])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--state', type=Path, default=ROOT)
    commands = parser.add_subparsers(dest='action', required=True)
    commands.add_parser('detect')
    commands.add_parser('status')
    revocation = commands.add_parser('revoke')
    revocation.add_argument('network_id')
    revocation.add_argument('adapter_id')
    approval = commands.add_parser('approve')
    approval.add_argument('network_id')
    approval.add_argument('adapter_id')
    approval.add_argument('--kind', choices=('home', 'hotspot', 'shared'), required=True)
    approval.add_argument('--peer', action='append', default=[])
    approval.add_argument('--subnet', action='store_true')
    approval.add_argument('--allow-public', action='store_true')
    watcher = commands.add_parser('watch')
    watcher.add_argument('--ca', type=Path, required=True)
    watcher.add_argument('--port', type=int, choices=(443, 8443), default=443)
    test = commands.add_parser('test')
    test.add_argument('--interface-ip', type=IPv4Address, required=True)
    test.add_argument('--expected-ip', type=IPv4Address, required=True)
    test.add_argument('--ca', type=Path, required=True)
    test.add_argument('--port', type=int, choices=(443, 8443), default=443)
    args = parser.parse_args()
    if args.action == 'detect':
        print(windows('Detect'))
    elif args.action == 'status':
        path = args.state / 'status.json'
        if not path.exists() or time.time() - path.stat().st_mtime > 45:
            raise SystemExit('BLOCKED no recent network manager status')
        print(path.read_text(encoding='utf-8'))
    elif args.action == 'approve':
        approve(args)
    elif args.action == 'revoke':
        path = args.state / 'approved-networks.json'
        policy = [rule for rule in read_policy(path) if
                  (rule['network_id'], rule['adapter_id']) != (args.network_id, args.adapter_id)]
        write_json(path, policy)
    elif args.action == 'test':
        asyncio.run(test_from_client(args))
    else:
        import ctypes
        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        kernel.CreateMutexW.argtypes = (ctypes.c_void_p, ctypes.c_int, ctypes.c_wchar_p)
        kernel.CreateMutexW.restype = ctypes.c_void_p
        handle = kernel.CreateMutexW(None, False, r'Global\NexoraCloudLocalDns')
        if not handle or ctypes.get_last_error() == 183:
            raise SystemExit('Another network manager is active or the instance lock is unavailable.')
        kernel.CloseHandle.argtypes = (ctypes.c_void_p,)
        try:
            LOG.setLevel(logging.INFO)
            handler = RotatingFileHandler(args.state / 'network.log', maxBytes=1024 * 1024, backupCount=3)
            handler.setFormatter(logging.Formatter('%(asctime)s %(levelname)s %(message)s'))
            LOG.addHandler(handler)
            asyncio.run(watch(args))
        finally:
            kernel.CloseHandle(handle)


if __name__ == '__main__':
    main()
