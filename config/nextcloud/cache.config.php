<?php

$redisSecret = @file_get_contents('/run/secrets/redis_password');
if ($redisSecret === false || !preg_match('/\A[a-f0-9]{64}\z/', trim($redisSecret))) {
    throw new RuntimeException('Redis secret missing or invalid');
}

$CONFIG = [
    'memcache.local' => '\\OC\\Memcache\\APCu',
    'memcache.distributed' => '\\OC\\Memcache\\Redis',
    'memcache.locking' => '\\OC\\Memcache\\Redis',
    'filelocking.enabled' => true,
    'redis' => [
        'host' => 'redis',
        'port' => 6379,
        'password' => trim($redisSecret),
    ],
];
