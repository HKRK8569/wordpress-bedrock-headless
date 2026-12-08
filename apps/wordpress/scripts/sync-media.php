<?php

if (PHP_SAPI !== 'cli') {
    exit(1);
}

require dirname(__DIR__) . '/web/wp/wp-load.php';

if (!has_action('headless_sync_media')) {
    fwrite(STDERR, "S3 media publication is not configured.\n");
    exit(1);
}

try {
    do_action('headless_sync_media');
} catch (Throwable $error) {
    fwrite(STDERR, $error->getMessage() . "\n");
    exit(1);
}

fwrite(STDOUT, "Public media synchronized.\n");
