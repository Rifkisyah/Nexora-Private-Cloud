<?php

$port = getenv('NEXORA_LAN_PORT') ?: '443';
if (!in_array($port, ['443', '8443'], true)) {
    throw new RuntimeException('Invalid Nexora LAN port');
}
$authority = 'nexora.local' . ($port === '443' ? '' : ':8443');

$CONFIG = [
    'trusted_domains' => [
        'localhost:8443',
        '127.0.0.1:8443',
        $authority,
        'nextcloud-gateway.private-cloud.invalid:8443',
    ],
    'overwrite.cli.url' => 'https://' . $authority,
];
