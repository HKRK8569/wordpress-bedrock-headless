<?php

use Aws\CodePipeline\CodePipelineClient;
use Aws\CommandInterface;
use Aws\Exception\AwsException;
use Aws\MockHandler;
use Aws\Result;
use S3_Uploads\Plugin;

beforeEach(function () {
    global $wpdb, $wp_filter;

    $this->originalHooks = $wp_filter;
    $wp_filter = array_map(static fn (WP_Hook $hook): WP_Hook => clone $hook, $wp_filter);
    $wpdb->query('START TRANSACTION');

    $this->media = new MockHandler;
    Plugin::get_instance()->s3()->getHandlerList()->setHandler($this->media);

    $this->pipeline = new MockHandler;
    $client = new CodePipelineClient([
        'region' => 'ap-northeast-1',
        'version' => '2015-07-09',
        'credentials' => false,
        'retries' => 0,
        'handler' => $this->pipeline,
    ]);
    $this->rebuild = new HeadlessSiteRebuild('test-site', 'ap-northeast-1', $client);
    $this->publication = new HeadlessMediaPublication('test-uploads', 'test-public', WP_HOME.'/public-media', $this->rebuild);
    $this->publication->register();
});

afterEach(function () {
    global $wpdb, $wp_filter;

    $wp_filter = $this->originalHooks;
    $wpdb->query('ROLLBACK');
    wp_cache_flush();
});

it('公開・更新・非公開化を検知して最新の再ビルド要求を DB に保存する', function () {
    $id = wp_insert_post(['post_title' => '下書き', 'post_status' => 'draft']);
    expect($id)->toBeGreaterThan(0);
    expect($this->rebuild->pendingToken())->toBeNull();

    wp_publish_post($id);
    $published = $this->rebuild->pendingToken();
    expect($published)->not->toBeNull();

    wp_update_post(['ID' => $id, 'post_title' => '更新後']);
    $updated = $this->rebuild->pendingToken();
    expect($updated)->not->toBeNull()->not->toBe($published);

    wp_update_post(['ID' => $id, 'post_status' => 'private']);
    $private = $this->rebuild->pendingToken();
    expect($private)->not->toBeNull()->not->toBe($updated);

    wp_update_post(['ID' => $id, 'post_title' => '非公開のまま更新']);
    expect($this->rebuild->pendingToken())->toBe($private);
});

it('公開済み投稿を削除すると再ビルド要求を更新する', function (bool $forceDelete) {
    $id = wp_insert_post(['post_title' => '削除対象', 'post_status' => 'publish']);
    $published = $this->rebuild->pendingToken();
    expect($published)->not->toBeNull();

    $deleted = $forceDelete ? wp_delete_post($id, true) : wp_trash_post($id);
    expect($deleted)->toBeInstanceOf(WP_Post::class);
    expect($this->rebuild->pendingToken())->not->toBeNull()->not->toBe($published);
})->with([
    'ゴミ箱へ移動' => [false],
    '完全削除' => [true],
]);

it('メディアのコピー後に保存済みのトークンでパイプラインを起動する', function () {
    wp_insert_post([
        'post_title' => '画像付きの公開投稿',
        'post_status' => 'publish',
        'post_content' => '<img src="/media/uploads/example.jpg" alt="サンプル">',
    ]);
    $token = $this->rebuild->pendingToken();
    expect($token)->not->toBeNull();

    $this->media->append(
        new Result(['Contents' => [['Key' => 'media/uploads/example.jpg', 'ETag' => 'test-etag']]]),
        new Result,
        new Result,
    );
    $this->pipeline->append(function (CommandInterface $command) use ($token): Result {
        expect($this->media->getLastCommand()->getName())->toBe('CopyObject');
        expect($command->getName())->toBe('StartPipelineExecution');
        expect($command['name'])->toBe('test-site');
        expect($command['clientRequestToken'])->toBe($token);

        return new Result;
    });

    do_action('headless_sync_media');

    expect($this->pipeline->getLastCommand())->not->toBeNull();
    expect($this->rebuild->pendingToken())->toBeNull();
});

it('メディア同期に失敗するとパイプラインを起動せず要求を保持する', function () {
    wp_insert_post(['post_title' => '公開投稿', 'post_status' => 'publish']);
    $token = $this->rebuild->pendingToken();
    expect($token)->not->toBeNull();
    $this->media->append(static fn (CommandInterface $command) => new AwsException('S3 failed', $command));

    expect(fn () => do_action('headless_sync_media'))->toThrow(AwsException::class, 'S3 failed');

    expect($this->pipeline->getLastCommand())->toBeNull();
    expect($this->rebuild->pendingToken())->toBe($token);
});

it('パイプライン起動に失敗した要求を WP-Cron で同じトークンを使って再試行する', function () {
    $this->rebuild->enqueue();
    $token = $this->rebuild->pendingToken();
    expect($token)->not->toBeNull();
    $this->media->append(new Result, new Result, new Result, new Result);
    $this->pipeline->append(static fn (CommandInterface $command) => new AwsException('CodePipeline failed', $command), new Result);

    expect(fn () => do_action('headless_sync_media'))->toThrow(AwsException::class, 'CodePipeline failed');
    expect($this->pipeline->getLastCommand()['clientRequestToken'])->toBe($token);
    expect($this->rebuild->pendingToken())->toBe($token);

    $this->publication->scheduleRetry();
    expect(wp_get_schedule('headless_retry_site_rebuild'))->toBe('headless_every_five_minutes');
    do_action('headless_retry_site_rebuild');

    expect($this->pipeline->getLastCommand()['clientRequestToken'])->toBe($token);
    expect($this->rebuild->pendingToken())->toBeNull();
});

it('メディア同期中に投稿が更新されたときは最新のメディア同期を待って起動する', function () {
    $id = wp_insert_post(['post_title' => '公開投稿', 'post_status' => 'publish']);
    $token = $this->rebuild->pendingToken();
    expect($token)->not->toBeNull();
    $this->media->append(static function () use ($id): Result {
        wp_update_post(['ID' => $id, 'post_title' => 'メディア同期中の更新']);

        return new Result;
    }, new Result, new Result, new Result);
    $this->pipeline->append(new Result);

    do_action('headless_sync_media');

    $updated = $this->rebuild->pendingToken();
    expect($updated)->not->toBeNull()->not->toBe($token);
    expect($this->pipeline->getLastCommand())->toBeNull();

    do_action('headless_sync_media');

    expect($this->pipeline->getLastCommand()['clientRequestToken'])->toBe($updated);
    expect($this->rebuild->pendingToken())->toBeNull();
});

it('パイプラインの起動中に届いた新しい再ビルド要求を保持する', function () {
    $id = wp_insert_post(['post_title' => '公開投稿', 'post_status' => 'publish']);
    $token = $this->rebuild->pendingToken();
    expect($token)->not->toBeNull();
    $this->media->append(new Result, new Result);
    $this->pipeline->append(static function () use ($id): Result {
        wp_update_post(['ID' => $id, 'post_title' => 'パイプライン起動中の更新']);

        return new Result;
    });

    do_action('headless_sync_media');

    expect($this->pipeline->getLastCommand()['clientRequestToken'])->toBe($token);
    expect($this->rebuild->pendingToken())->not->toBeNull()->not->toBe($token);
});
