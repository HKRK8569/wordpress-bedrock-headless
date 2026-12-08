<?php

use Aws\MockHandler;

global $table_prefix, $wpdb;

$database = getenv('WP_TEST_DB_NAME');
$user = getenv('WP_TEST_DB_USER');
if (! $database || ! $user) {
    throw new RuntimeException('WP_TEST_DB_NAME と WP_TEST_DB_USER にテスト用の MySQL 接続先を指定してください。');
}

$wordpress = dirname(__DIR__);
define('ABSPATH', $wordpress.'/web/wp/');
define('DB_NAME', $database);
define('DB_USER', $user);
define('DB_PASSWORD', (string) getenv('WP_TEST_DB_PASSWORD'));
define('DB_HOST', getenv('WP_TEST_DB_HOST') ?: '127.0.0.1');
define('DB_CHARSET', 'utf8mb4');
define('DB_COLLATE', '');
define('WP_HOME', 'http://wordpress.test');
define('WP_SITEURL', WP_HOME.'/wp');
define('WP_CONTENT_DIR', $wordpress.'/web/app');
define('WP_CONTENT_URL', WP_HOME.'/app');
define('WPMU_PLUGIN_DIR', __DIR__.'/mu-plugins');
define('WP_INSTALLING', true);
define('DISABLE_WP_CRON', true);

$table_prefix = 'wp_rebuild_test_'.bin2hex(random_bytes(6)).'_';
require ABSPATH.'wp-settings.php';
require_once ABSPATH.'wp-admin/includes/upgrade.php';

// 今回のテスト実行で作成したテーブルを終了時に削除する。
register_shutdown_function(static function () use ($wpdb, $table_prefix): void {
    $tables = $wpdb->get_col($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table_prefix).'%'));
    foreach ($tables as $table) {
        $wpdb->query($wpdb->prepare('DROP TABLE %i', $table));
    }
});

add_filter('pre_wp_mail', '__return_true');
wp_install('WordPress テスト', 'testadmin', 'testadmin@example.test', false);
wp_installing(false);

define('S3_UPLOADS_BUCKET', 'test-uploads/media');
define('S3_UPLOADS_BUCKET_URL', WP_HOME.'/media');
define('S3_UPLOADS_REGION', 'ap-northeast-1');
add_filter('s3_uploads_s3_client_params', static fn (array $params): array => array_replace($params, [
    'credentials' => false,
    'retries' => 0,
    'handler' => new MockHandler,
]));

require_once $wordpress.'/web/app/mu-plugins/s3-media/publication.php';
require_once $wordpress.'/web/app/mu-plugins/s3-media/site-rebuild.php';
