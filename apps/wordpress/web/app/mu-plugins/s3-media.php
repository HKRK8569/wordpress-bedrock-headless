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
if (!is_string($media_bucket) || !is_string($media_url) || $media_url === '' || !is_string($media_region) || $media_region === '') {
    throw new RuntimeException('S3 media storage requires WP_MEDIA_BUCKET, WP_MEDIA_URL and WP_MEDIA_REGION.');
}

define('S3_UPLOADS_BUCKET', $media_bucket . '/media');
define('S3_UPLOADS_BUCKET_URL', rtrim($media_url, '/'));
define('S3_UPLOADS_REGION', $media_region);
define('S3_UPLOADS_USE_INSTANCE_PROFILE', true);
define('S3_UPLOADS_OBJECT_ACL', 'bucket-owner-full-control');

require_once dirname(__DIR__, 3) . '/vendor/humanmade/s3-uploads/s3-uploads.php';
