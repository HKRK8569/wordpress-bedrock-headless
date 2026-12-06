<?php

define('SHORTINIT', true);

header('Cache-Control: no-store');
http_response_code(503);

// Return only the health status, even if WordPress outputs a database error page.
ob_start(static fn (): string => '');
require __DIR__ . '/wp/wp-load.php';

if ($wpdb->ready && $wpdb->get_var('SELECT 1') === '1') {
    http_response_code(200);
}
