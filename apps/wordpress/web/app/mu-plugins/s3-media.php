<?php

/**
 * Plugin Name: S3 Media Storage
 */

use function Env\env;

$media_bucket = env('WP_MEDIA_BUCKET');
if ($media_bucket === null || $media_bucket === '') {
    return;
}

$media_url = env('WP_MEDIA_URL');
$media_region = env('WP_MEDIA_REGION');
$public_bucket = env('WP_PUBLIC_MEDIA_BUCKET');
if (!is_string($media_bucket) || !is_string($public_bucket) || $public_bucket === '' || $public_bucket === $media_bucket
    || !is_string($media_url) || $media_url === '' || !is_string($media_region) || $media_region === '') {
    throw new RuntimeException('S3 media storage requires separate WP_MEDIA_BUCKET and WP_PUBLIC_MEDIA_BUCKET values, WP_MEDIA_URL and WP_MEDIA_REGION.');
}

define('S3_UPLOADS_BUCKET', $media_bucket . '/media');
define('S3_UPLOADS_BUCKET_URL', rtrim(WP_HOME, '/') . '/media');
define('S3_UPLOADS_REGION', $media_region);
define('S3_UPLOADS_USE_INSTANCE_PROFILE', true);
define('S3_UPLOADS_OBJECT_ACL', 'bucket-owner-full-control');

require_once dirname(__DIR__, 3) . '/vendor/humanmade/s3-uploads/s3-uploads.php';
require_once __DIR__ . '/s3-media/publication.php';

$pipeline_name = getenv('WP_REBUILD_PIPELINE_NAME');
$rebuild = null;
if ($pipeline_name !== false && $pipeline_name !== '') {
    require_once __DIR__ . '/s3-media/site-rebuild.php';
    $rebuild = new HeadlessSiteRebuild($pipeline_name, getenv('AWS_REGION') ?: $media_region);
}

(new HeadlessMediaPublication($media_bucket, $public_bucket, rtrim($media_url, '/'), $rebuild))->register();
