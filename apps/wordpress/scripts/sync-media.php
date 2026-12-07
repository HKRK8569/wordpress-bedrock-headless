<?php

if (PHP_SAPI !== 'cli') {
    exit(1);
}

require dirname(__DIR__) . '/web/wp/wp-load.php';

if (!has_action('headless_sync_media')) {
    fwrite(STDERR, "S3 media publication is not configured.\n");
    exit(1);
}

do_action('headless_sync_media');
fwrite(STDOUT, "Public media synchronized.\n");
