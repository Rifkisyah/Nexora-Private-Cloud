<?php

$gatewayAddresses = gethostbynamel('nextcloud-gateway.private-cloud.invalid') ?: [];
$gatewayAddresses = array_values(array_unique($gatewayAddresses));

$CONFIG = [
    'trusted_proxies' => count($gatewayAddresses) === 1 ? $gatewayAddresses : [],
    'forwarded_for_headers' => ['HTTP_X_FORWARDED_FOR'],
];
