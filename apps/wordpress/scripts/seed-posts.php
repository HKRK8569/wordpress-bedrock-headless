<?php

if (PHP_SAPI !== 'cli') {
    exit(1);
}

// Let the CLI report a missing installation instead of redirecting to the installer.
define('WP_INSTALLING', true);
require_once dirname(__DIR__) . '/web/wp/wp-load.php';
wp_installing(false);

if (!in_array(wp_get_environment_type(), ['local', 'development'], true)) {
    fwrite(STDERR, "シーダーはローカル環境と開発環境で実行できます。\n");
    exit(1);
}

if (!is_blog_installed()) {
    remove_action('shutdown', '_wp_cron');
    fwrite(STDERR, "先に WordPress 管理画面で初期セットアップを完了してください。\n");
    exit(1);
}

$lock = fopen(sys_get_temp_dir() . '/wordpress-headless-seed-posts.lock', 'c');
if ($lock === false || !flock($lock, LOCK_EX | LOCK_NB)) {
    fwrite(STDERR, "シーダーの実行ロックを取得できませんでした。\n");
    exit(1);
}

$authorIds = get_users([
    'role' => 'administrator',
    'fields' => 'ID',
    'orderby' => 'ID',
    'order' => 'ASC',
    'number' => 1,
]);

if (!$authorIds) {
    fwrite(STDERR, "投稿者に使える WordPress の管理者が見つかりませんでした。\n");
    exit(1);
}

$samples = [
    ['朝の散歩で見つけたもの', 'いつもの道を少し外れると、小さな公園にたどり着いた。'],
    ['机の上を整える', '毎日使うものだけを机の上に出しておくと、作業を始めやすくなった。'],
    ['読みかけの本をひらく', '最初から読み直さず、しおりを挟んだページから再開してみた。'],
    ['雨の日の過ごし方', '窓を開けて雨音を聞きながら、積んでいた雑誌をめくった。'],
    ['季節の野菜を選ぶ', '売り場で目に留まった野菜から、夕食の献立を決めた。'],
    ['使い切るための買い物メモ', '冷蔵庫にあるものを先に書き出したら、買い物が短く済んだ。'],
    ['夕暮れの写真を撮る', '陽が落ちる少し前に出かけると、街の色がゆっくり変わっていく。'],
    ['淹れ方を変えてみる', '同じ茶葉でも、お湯の温度を変えるだけで香りの違いが分かった。'],
    ['近所の図書館へ', '普段は通らない棚を見て回り、短いエッセイ集を借りた。'],
    ['週末の予定を立てる', '土曜の朝にやりたいことを一つ決めて、午後は空けておいた。'],
    ['手書きの地図を描く', '駅から店まで、目印になる建物を三つだけ書き込んだ。'],
    ['窓辺に植物を置く', '葉の向きが少しずつ変わるのを観察して、置き場所を調整した。'],
    ['古いノートを見返す', '数年前のメモに、最近また気になっていた本の名前があった。'],
    ['電車に乗って一駅先へ', '一駅先で降りてから、目的地を決めずに商店街を歩いた。'],
    ['昼休みに外へ出る', '短い時間でも外に出ると、午後の仕事に戻りやすくなった。'],
    ['コーヒー豆を少しずつ試す', '豆を少量ずつ買い、好みの味と淹れ方を記録した。'],
    ['夕食の仕込みを早めに', '野菜を切るところまで済ませておいたら、帰宅後は火を通すだけだった。'],
    ['一週間の写真を選ぶ', '撮った写真の中から、あとで見返したい一枚に印をつけた。'],
    ['小さな修理をする', '緩んだ椅子のねじを締め直し、ぐらつきが収まるか確かめた。'],
    ['いつもの道を歩いて帰る', '帰り道の植え込みに、新しい花が咲いていることに気づいた。'],
    ['台所の棚を拭く', '食器を全部出して棚を拭き、使う頻度に合わせて戻した。'],
    ['最近読んだ短編', '一編が短い本を持ち歩くと、待ち時間に少しずつ読み進められた。'],
    ['旅先で買った絵はがき', '引き出しから絵はがきを取り出して、写真に写る通りを地図で探した。'],
    ['道具を手入れする日', '使い終わった道具を拭いて乾かし、次に手に取りやすい場所へ戻した。'],
    ['月の終わりの振り返り', '続いたことを振り返り、来月も無理なく続けられそうなものを選んだ。'],
];

$bodySections = [
    '<h2>今回のメモ</h2><ul><li>印象に残ったことを一つ書き留めた。</li><li>次に試すことを一つ決めた。</li></ul>',
    '<h2>今日の一言</h2><blockquote><p>立ち止まってみると、普段は気づかないことが見えてくる。</p></blockquote>',
    '<h2>あとで見返すために</h2><p>次に同じことをするときは、気づいたことを日付と一緒に記録しておきたい。</p>',
];

$seedKey = '_wordpress_headless_seed_post';
$existing = [];
foreach (get_posts([
    'post_type' => 'post',
    'post_status' => array_values(get_post_stati()),
    'numberposts' => -1,
    'meta_key' => $seedKey,
]) as $post) {
    $existing[get_post_meta($post->ID, $seedKey, true)] = true;
}

$created = 0;
$now = current_datetime();
foreach ($samples as $index => [$title, $excerpt]) {
    $slug = sprintf('headless-sample-%02d', $index + 1);
    if (isset($existing[$slug])) {
        continue;
    }

    $date = $now->modify(sprintf('-%d days', $index + 1))->format('Y-m-d H:i:s');
    $body = '<p>' . esc_html($excerpt) . '</p>' . $bodySections[$index % count($bodySections)];
    $id = wp_insert_post(wp_slash([
        'post_type' => 'post',
        'post_status' => 'publish',
        'post_name' => $slug,
        'post_title' => $title,
        'post_excerpt' => $excerpt,
        'post_content' => $body,
        'post_date' => $date,
        'post_author' => (int) $authorIds[0],
        'meta_input' => [$seedKey => $slug],
    ]), true);

    if (is_wp_error($id) || !$id) {
        $message = is_wp_error($id) ? $id->get_error_message() : '投稿 ID が返りませんでした。';
        fwrite(STDERR, "投稿「{$title}」を作成できませんでした。{$message}\n");
        exit(1);
    }

    $created++;
}

printf("サンプル投稿を %d 件作成し、%d 件をスキップしました。\n", $created, count($samples) - $created);
