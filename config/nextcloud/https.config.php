<?php

$lanAddress = getenv('PRIVATE_CLOUD_LAN_IP') ?: '';
$vpnHost = getenv('PRIVATE_CLOUD_VPN_HOST');
$vpnHost = $vpnHost === false ? '' : $vpnHost;
$trustedDomains = ['localhost:8443', '127.0.0.1:8443'];
$trustedDomains[] = 'nextcloud-gateway.private-cloud.invalid:8443';
$canonicalHost = 'localhost';

if ($lanAddress !== '') {
    if (!filter_var($lanAddress, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)
        || !preg_match('/\A(?:10\.|172\.(?:1[6-9]|2[0-9]|3[01])\.|192\.168\.)/', $lanAddress)) {
        throw new RuntimeException('Invalid private LAN IPv4 address');
    }
    $trustedDomains[] = $lanAddress . ':8443';
    $canonicalHost = $lanAddress;
}

if ($vpnHost !== '') {
    $label = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
    if (strlen($vpnHost) > 253 || !preg_match('/\A(?:' . $label . '\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?\z/', $vpnHost)
        || $vpnHost === 'nextcloud-gateway.private-cloud.invalid') {
        throw new RuntimeException('Invalid private VPN DNS hostname');
    }
    $trustedDomains[] = $vpnHost . ':8443';
    $canonicalHost = $vpnHost;
}

$CONFIG = [
    'trusted_domains' => $trustedDomains,
    'overwrite.cli.url' => 'https://' . $canonicalHost . ':8443',
];
