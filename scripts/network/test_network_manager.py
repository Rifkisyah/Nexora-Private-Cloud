import asyncio
from datetime import datetime, timezone
import importlib.util
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, MagicMock, Mock, call, patch


spec = importlib.util.spec_from_file_location('network_manager', Path(__file__).with_name('network-manager.py'))
manager = importlib.util.module_from_spec(spec)
spec.loader.exec_module(manager)

NETWORK = dict(network_id='home', adapter_id='wifi', profile='Private', firewall_enforced=True,
               ip='192.168.1.10', prefix=24, gateway='192.168.1.1')
POLICY = dict(network_id='home', adapter_id='wifi', profile='Private',
              allow_public=False, allow_subnet=True, peers=[])


class PolicyTests(unittest.TestCase):
    def test_firewall_changes_have_more_time_than_detection(self):
        with (patch.dict(manager.os.environ, {'SystemRoot': 'C:/Windows'}),
              patch.object(manager.subprocess, 'run', return_value=SimpleNamespace(returncode=0, stdout=b'')) as run):
            manager.windows('Detect')
            manager.windows('Enable')
            manager.windows('Disable')
        timeouts = [invocation.kwargs['timeout'] for invocation in run.call_args_list]
        self.assertEqual(timeouts, [10, 45, 45])

    def test_dhcp_address_change_preserves_approved_network(self):
        for ip in ('192.168.1.11', '192.168.2.10'):
            with self.subTest(ip=ip):
                network, _, _ = manager.choose([dict(NETWORK, ip=ip)], [POLICY])
                self.assertEqual(network['ip'], ip)

    def test_ineligible_networks_stay_local(self):
        for change in ({'network_id': 'unknown'}, {'adapter_id': 'other'}, {'ip': '169.254.0.10'},
                       {'profile': 'Public'}, {'firewall_enforced': False}):
            with self.subTest(change=change):
                self.assertIsNone(manager.choose([dict(NETWORK, **change)], [POLICY]))
        self.assertIsNone(manager.choose([NETWORK, NETWORK], [POLICY]))
        self.assertIsNone(manager.choose([], [POLICY]))

    def test_public_requires_explicit_approval_and_in_scope_peer(self):
        network = dict(NETWORK, profile='Public')
        rule = dict(POLICY, profile='Public', allow_subnet=False, peers=['192.168.1.20'])
        self.assertIsNone(manager.choose([network], [rule]))
        rule['allow_public'] = True
        self.assertIsNotNone(manager.choose([network], [rule]))
        rule['peers'] = ['192.168.2.20']
        self.assertIsNone(manager.choose([network], [rule]))

    def test_status_write_recovers_from_transient_windows_sharing_failure(self):
        original_replace = Path.replace
        attempts = 0

        def temporarily_locked(source, destination):
            nonlocal attempts
            attempts += 1
            if attempts == 1:
                raise PermissionError('reader holds the file open')
            return original_replace(source, destination)

        with TemporaryDirectory() as directory:
            path = Path(directory) / 'status.json'
            payload = {'updated_at': datetime.now(timezone.utc).isoformat()}
            with patch.object(Path, 'replace', temporarily_locked):
                manager.write_json(path, payload)
            self.assertEqual(json.loads(path.read_text()), payload)
        self.assertEqual(attempts, 2)


class LifecycleTests(unittest.IsolatedAsyncioTestCase):
    async def test_unknown_network_withdraws_relay_and_advertisement(self):
        events = []
        snapshots = []
        detections = iter(([NETWORK], [NETWORK], [dict(NETWORK, network_id='unknown')]))

        def windows(action, **options):
            events.append(action)
            return json.dumps(next(detections)) if action == 'Detect' else ''

        def state(_, data):
            snapshots.append(data['status'])
            if len(snapshots) == 2:
                raise asyncio.CancelledError

        async def run_in_test_thread(function, *args, **kwargs):
            return function(*args, **kwargs)

        def https_probe(_, destination, name, port):
            if name == manager.HOSTNAME:
                self.assertEqual((destination, port), ((NETWORK['ip'], 443), 443))
                events.append('probe HTTPS LAN')
            return {'nextcloud': True, 'nexora': True}

        https_relay = SimpleNamespace(
            start=AsyncMock(), close=AsyncMock(side_effect=lambda: events.append('close HTTPS')),
        )
        advertisement = SimpleNamespace(
            start=AsyncMock(side_effect=lambda: events.append('advertise')), conflict=asyncio.Event(),
            close=AsyncMock(side_effect=lambda: events.append('goodbye')),
        )
        args = SimpleNamespace(state=Path('.'), ca=Path('test-ca.pem'), port=443)
        with (patch.object(manager, 'windows', windows), patch.object(manager, 'read_policy', return_value=[POLICY]),
              patch.object(manager, 'write_json', state),
              patch.object(manager, 'Relay', return_value=https_relay) as build_relay,
              patch.object(manager, 'Advertisement', return_value=advertisement),
              patch.object(manager, 'https_status', side_effect=https_probe),
              patch.object(manager.asyncio, 'to_thread', run_in_test_thread),
              patch.object(manager.ssl, 'create_default_context'), patch.object(manager, 'POLL_SECONDS', 0.001)):
            with self.assertRaises(asyncio.CancelledError):
                await manager.watch(args)
        self.assertEqual(snapshots, ['active', 'localhost-only'])
        _, _, peers = manager.choose([NETWORK], [POLICY])
        build_relay.assert_called_once_with(NETWORK['ip'], 443, peers, manager.UPSTREAM)
        https_relay.start.assert_awaited_once()
        advertisement.start.assert_awaited_once()
        https_relay.close.assert_awaited_once()
        advertisement.close.assert_awaited_once()
        self.assertEqual(events.count('Enable'), 1)
        self.assertLess(events.index('probe HTTPS LAN'), events.index('advertise'))
        self.assertLess(events.index('close HTTPS'), events.index('goodbye'))
        self.assertIn('Disable', events[events.index('goodbye') + 1:])

    async def test_relay_rejects_accept_after_shutdown_started(self):
        relay = object.__new__(manager.Relay)
        relay.address = manager.IPv4Address(NETWORK['ip'])
        relay.remote = (manager.IPv4Network('192.168.1.0/24'),)
        relay.connections = manager.Counter()
        relay.tasks = set()
        relay.closing = False
        relay.socket = Mock()
        relay.server = None
        await relay.close()
        writer = Mock()
        writer.get_extra_info.return_value = ('192.168.1.20', 12345)
        writer.can_write_eof.return_value = False
        with patch.object(manager.asyncio, 'open_connection', new_callable=AsyncMock) as upstream:
            upstream.side_effect = OSError
            await relay.accept(Mock(), writer)
            upstream.assert_not_awaited()
        writer.close.assert_called_once()


class HTTPSProbeTests(unittest.TestCase):
    def test_checks_nextcloud_and_nexora_with_lan_tls_authority(self):
        context = MagicMock()
        response = Mock(status=200)
        response.read.side_effect = [b'{"installed":true,"maintenance":false,"needsDbUpgrade":false}',
                                     b'{"available":true}']
        endpoint = (NETWORK['ip'], 443)
        with (patch.object(manager.socket, 'create_connection') as connect,
              patch.object(manager.http.client, 'HTTPResponse', return_value=response)):
            result = manager.https_status(context, endpoint, manager.HOSTNAME, 443)

        self.assertEqual(result, {'nextcloud': True, 'nexora': True})
        self.assertEqual(connect.call_args_list, [call(endpoint, timeout=3)] * 2)
        self.assertEqual(context.wrap_socket.call_args_list,
                         [call(connect.return_value.__enter__.return_value, server_hostname=manager.HOSTNAME)] * 2)
        secure = context.wrap_socket.return_value.__enter__.return_value
        self.assertEqual(secure.sendall.call_args_list, [
            call(b'GET /status.php HTTP/1.1\r\nHost: nexora.local\r\nConnection: close\r\n\r\n'),
            call(b'GET /nexora-cloud/api/v1/server/status HTTP/1.1\r\nHost: nexora.local\r\nConnection: close\r\n\r\n'),
        ])


if __name__ == '__main__':
    unittest.main()
