<?php

final class HeadlessMediaPublication
{
    private const PREFIX = 'media/uploads/';
    private const PENDING = 'headless_media_sync_pending';
    private const SYNCED_BUCKET = 'headless_media_synced_bucket';
    private const REBUILD_RETRY = 'headless_retry_site_rebuild';
    private const REBUILD_RETRY_INTERVAL = 'headless_every_five_minutes';
    private bool $changed = false;

    public function __construct(
        private readonly string $uploadsBucket,
        private readonly string $publicBucket,
        private readonly string $publicUrl,
        private readonly ?HeadlessSiteRebuild $rebuild = null,
    ) {}

    public function register(): void
    {
        add_action('parse_request', $this->preview(...), 0);
        add_filter('rest_prepare_post', $this->postResponse(...), 10, 3);
        add_filter('rest_prepare_attachment', $this->attachmentResponse(...), 10, 3);
        add_filter('the_content', $this->previewContent(...), 99);
        add_action('wp_after_insert_post', $this->postChanged(...), 10, 4);
        add_action('deleted_post', $this->postDeleted(...), 10, 2);
        foreach (['added_post_meta', 'updated_post_meta', 'deleted_post_meta'] as $hook) {
            add_action($hook, $this->metaChanged(...), 10, 3);
        }
        add_action('shutdown', $this->syncPending(...), 5);
        add_action('headless_sync_media', $this->sync(...));
        if ($this->rebuild !== null) {
            add_filter('cron_schedules', $this->retrySchedule(...));
            add_action('init', $this->scheduleRetry(...));
            add_action(self::REBUILD_RETRY, $this->syncPending(...));
        }
    }

    public function retrySchedule(array $schedules): array
    {
        $schedules[self::REBUILD_RETRY_INTERVAL] = ['interval' => 5 * MINUTE_IN_SECONDS, 'display' => 'Every five minutes'];

        return $schedules;
    }

    public function scheduleRetry(): void
    {
        if (!wp_installing() && !wp_next_scheduled(self::REBUILD_RETRY)) {
            wp_schedule_event(time() + 5 * MINUTE_IN_SECONDS, self::REBUILD_RETRY_INTERVAL, self::REBUILD_RETRY);
        }
    }

    public function postChanged(int $id, WP_Post $post, bool $update, ?WP_Post $before): void
    {
        if ($this->isPublic($post) || ($before !== null && $this->isPublic($before))) {
            $this->markPending();
        }
        if ($this->isPublished($post) || ($before !== null && $this->isPublished($before))) {
            $this->enqueueRebuild();
        }
    }

    public function postDeleted(int $id, WP_Post $post): void
    {
        if ($post->post_type === 'post' || $post->post_type === 'attachment') {
            $this->markPending();
        }
        if ($this->isPublished($post)) {
            $this->enqueueRebuild();
        }
    }

    public function metaChanged(mixed $metaIds, int $postId, string $key): void
    {
        if (in_array($key, ['_wp_attached_file', '_wp_attachment_metadata'], true)) {
            $this->markPending();
        } elseif ($key === '_thumbnail_id' && ($post = get_post($postId)) && $this->isPublic($post)) {
            $this->markPending();
            $this->enqueueRebuild();
        }
    }

    private function isPublished(WP_Post $post): bool
    {
        return $post->post_type === 'post' && $post->post_status === 'publish';
    }

    private function isPublic(WP_Post $post): bool
    {
        return $this->isPublished($post) && $post->post_password === '';
    }

    private function enqueueRebuild(): void
    {
        if ($this->rebuild !== null) {
            $this->rebuild->enqueue();
            $this->changed = true;
        }
    }

    private function markPending(): void
    {
        $this->changed = true;
        update_option(self::PENDING, wp_generate_uuid4(), false);
    }

    public function syncPending(): void
    {
        try {
            $loggedIn = is_user_logged_in();
            if ($this->changed
                || ($loggedIn && (get_option(self::PENDING) || get_option(self::SYNCED_BUCKET) !== $this->publicBucket))
                || (($loggedIn || doing_action(self::REBUILD_RETRY)) && $this->rebuild?->pendingToken() !== null)) {
                $this->sync();
            }
        } catch (Throwable $error) {
            error_log('Media publication or site rebuild failed: ' . $error->getMessage());
        }
    }

    public function sync(): void
    {
        global $wpdb;

        $lock = 'headless-media-' . md5(DB_NAME . ':' . $wpdb->prefix);
        if ((string) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, 5)', $lock)) !== '1') {
            throw new RuntimeException('Could not acquire the media publication lock.');
        }

        try {
            // Read the marker after obtaining the lock. A concurrent edit can leave a newer marker.
            $rebuildToken = $this->rebuild?->pendingToken();
            $pending = $this->pendingMedia();
            $this->syncObjects();
            update_option(self::SYNCED_BUCKET, $this->publicBucket, false);
            if ($pending !== null) {
                $wpdb->delete($wpdb->options, ['option_name' => self::PENDING, 'option_value' => $pending]);
                wp_cache_delete(self::PENDING, 'options');
            }
            if ($rebuildToken !== null && $this->pendingMedia() === null) {
                $this->rebuild->startPending($rebuildToken);
            }
        } finally {
            $wpdb->get_var($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $lock));
        }
    }

    private function pendingMedia(): ?string
    {
        global $wpdb;

        $pending = $wpdb->get_var($wpdb->prepare(
            "SELECT option_value FROM {$wpdb->options} WHERE option_name = %s",
            self::PENDING,
        ));
        if ($wpdb->last_error !== '') {
            throw new RuntimeException('Could not read the media publication request.');
        }

        return $pending;
    }

    private function syncObjects(): void
    {
        $s3 = S3_Uploads\Plugin::get_instance()->s3();
        $desired = array_intersect_key($this->listObjects($s3, $this->uploadsBucket), $this->referencedKeys());
        $published = $this->listObjects($s3, $this->publicBucket);

        // Revoke access before attempting any copies so a failed copy cannot delay a revocation.
        foreach (array_chunk(array_keys(array_diff_key($published, $desired)), 1000) as $keys) {
            $result = $s3->deleteObjects([
                'Bucket' => $this->publicBucket,
                'Delete' => ['Objects' => array_map(static fn (string $key): array => ['Key' => $key], $keys)],
            ]);
            if ($result['Errors']) {
                throw new RuntimeException('S3 could not remove one or more public media objects.');
            }
        }

        foreach ($desired as $key => $etag) {
            if (($published[$key] ?? null) !== $etag) {
                $s3->copyObject([
                    'Bucket' => $this->publicBucket,
                    'Key' => $key,
                    'CopySource' => $this->uploadsBucket . '/' . implode('/', array_map('rawurlencode', explode('/', $key))),
                    'CopySourceIfMatch' => $etag,
                ]);
            }
        }
    }

    private function listObjects(Aws\S3\S3Client $s3, string $bucket): array
    {
        $objects = [];
        foreach ($s3->getPaginator('ListObjectsV2', ['Bucket' => $bucket, 'Prefix' => self::PREFIX]) as $page) {
            foreach ($page['Contents'] ?? [] as $object) {
                $objects[$object['Key']] = $object['ETag'];
            }
        }

        return $objects;
    }

    private function referencedKeys(): array
    {
        global $post, $wpdb;

        $keys = [];
        $featured = [];
        $previous = $post;
        $userId = get_current_user_id();
        $posts = get_posts([
            'post_type' => 'post', 'post_status' => 'publish', 'has_password' => false,
            'numberposts' => -1, 'cache_results' => false,
        ]);
        if ($wpdb->last_error !== '') {
            throw new RuntimeException('Could not read public posts for media publication.');
        }

        try {
            // Render the same public content that Astro fetches, even when an editor triggers the sync.
            wp_set_current_user(0);
            foreach ($posts as $post) {
                setup_postdata($post);
                $featured[(int) get_post_thumbnail_id($post)] = true;
                $html = new WP_HTML_Tag_Processor(apply_filters('the_content', $post->post_content));
                while ($html->next_tag()) {
                    $urls = [];
                    foreach (preg_split('/\s*,\s*/', (string) $html->get_attribute('srcset'), -1, PREG_SPLIT_NO_EMPTY) as $candidate) {
                        $urls[] = preg_split('/\s+/', trim($candidate), 2)[0];
                    }
                    foreach (['src', 'href', 'poster', 'data'] as $attr) {
                        $urls[] = $html->get_attribute($attr);
                    }
                    if (is_string($style = $html->get_attribute('style'))) {
                        preg_match_all('~url\(\s*[\'"]?([^\'")]+)[\'"]?\s*\)~i', $style, $matches);
                        array_push($urls, ...$matches[1]);
                    }
                    foreach ($urls as $url) {
                        if (is_string($url) && ($key = $this->keyForUrl(trim($url))) !== null) {
                            $keys[$key] = true;
                        }
                    }
                }
            }
        } finally {
            wp_set_current_user($userId);
            $post = $previous;
            if ($post instanceof WP_Post) {
                setup_postdata($post);
            }
        }

        // REST exposes the featured image and its registered sizes. Inline media is limited to the rendered URLs above.
        unset($featured[0]);
        foreach (array_keys($featured) as $attachmentId) {
            $keys += $this->featuredKeys($attachmentId);
        }

        return $keys;
    }

    private function featuredKeys(int $attachmentId): array
    {
        $key = $this->keyForUrl((string) wp_get_attachment_url($attachmentId));
        if ($key === null) {
            return [];
        }

        $metadata = wp_get_attachment_metadata($attachmentId);
        $names = array_column($metadata['sizes'] ?? [], 'file');
        $keys = [$key => true];
        foreach ($names as $name) {
            if ($name !== '' && $name === basename($name) && $name !== '.' && $name !== '..') {
                $keys[dirname($key) . '/' . $name] = true;
            }
        }

        return $keys;
    }

    private function keyForUrl(string $url): ?string
    {
        $path = substr($url, 0, strcspn($url, '?#'));
        foreach ([S3_UPLOADS_BUCKET_URL . '/uploads/', $this->publicUrl . '/uploads/', WP_CONTENT_URL . '/uploads/', '/media/uploads/', '/app/uploads/'] as $base) {
            if (str_starts_with($path, $base)) {
                $relative = rawurldecode(substr($path, strlen($base)));
                if (!preg_match('/[\x00-\x1f\x7f\\\\]/', $relative) && !array_intersect(explode('/', $relative), ['', '.', '..'])) {
                    return self::PREFIX . $relative;
                }
            }
        }

        return null;
    }

    public function preview(): void
    {
        $uri = $_SERVER['REQUEST_URI'] ?? '';
        if (!str_starts_with($uri, '/' . self::PREFIX)) {
            return;
        }

        nocache_headers();
        $method = $_SERVER['REQUEST_METHOD'] ?? '';
        $key = $this->keyForUrl($uri);
        if ($key === null || !current_user_can('upload_files') || !in_array($method, ['GET', 'HEAD'], true)) {
            status_header(404);
            exit;
        }

        $s3 = S3_Uploads\Plugin::get_instance()->s3();
        $command = $s3->getCommand($method === 'HEAD' ? 'HeadObject' : 'GetObject', [
            'Bucket' => $this->uploadsBucket, 'Key' => $key, 'ResponseCacheControl' => 'no-store',
        ]);
        wp_redirect((string) $s3->createPresignedRequest($command, '+5 minutes')->getUri());
        exit;
    }

    public function postResponse(WP_REST_Response $response, WP_Post $post, WP_REST_Request $request): WP_REST_Response
    {
        $data = $response->get_data();
        if ($request['context'] === 'edit' && current_user_can('edit_post', $post->ID)) {
            foreach (['raw', 'rendered'] as $field) {
                if (isset($data['content'][$field])) {
                    $data['content'][$field] = $this->replaceBase($data['content'][$field], S3_UPLOADS_BUCKET_URL);
                }
            }
        } elseif ($this->isPublic($post) && isset($data['content']['rendered'])) {
            $data['content']['rendered'] = $this->replaceBase($data['content']['rendered'], $this->publicUrl);
        }
        $response->set_data($data);

        return $response;
    }

    public function attachmentResponse(WP_REST_Response $response, WP_Post $post, WP_REST_Request $request): WP_REST_Response
    {
        if ($request['context'] !== 'edit' && !current_user_can('upload_files')) {
            $data = $response->get_data();
            if (isset($data['source_url'])) {
                $data['source_url'] = $this->replaceBase($data['source_url'], $this->publicUrl);
            }
            foreach ($data['media_details']['sizes'] ?? [] as $size => $details) {
                if (isset($details['source_url'])) {
                    $data['media_details']['sizes'][$size]['source_url'] = $this->replaceBase($details['source_url'], $this->publicUrl);
                }
            }
            $response->set_data($data);
        }

        return $response;
    }

    public function previewContent(string $content): string
    {
        return current_user_can('upload_files') && !wp_is_serving_rest_request()
            ? $this->replaceBase($content, S3_UPLOADS_BUCKET_URL)
            : $content;
    }

    private function replaceBase(string $value, string $base): string
    {
        return strtr($value, [
            S3_UPLOADS_BUCKET_URL . '/uploads/' => $base . '/uploads/',
            $this->publicUrl . '/uploads/' => $base . '/uploads/',
            WP_CONTENT_URL . '/uploads/' => $base . '/uploads/',
        ]);
    }
}
