# WordPress Headless

WordPress（Bedrock）でコンテンツを管理し、Astro でフロントエンドを開発するプロジェクトです。

## 起動手順

### 1. WordPress と MySQL を起動

`apps/.env` がなければ、[環境変数のひな形](apps/wordpress/.env.example) を `apps/.env` にコピーします。ポートや DB の設定を変更する場合は、この `.env` を編集します。

Docker Desktop を起動し、リポジトリのルートから次のコマンドを実行すると、`apps/.env` が自動で読み込まれます。

```bash
cd apps
docker compose up -d
```

初回は [WordPress 管理画面](http://localhost:8080/wp/wp-admin/) を開いてセットアップします。`WORDPRESS_PORT` を変更した場合は、設定したポートを使います。

### 2. Astro を起動

別のターミナルで Node.js `22.23.4` 以上と pnpm `12.18.0` を用意し、リポジトリのルートから実行します。

```bash
cd apps/astro
pnpm install --frozen-lockfile
pnpm dev
```

[Astro の開発ページ](http://localhost:4321/) を開きます。

### seeder実行

```bash
cd apps
docker compose up -d --build wordpress
docker compose exec -u www-data wordpress php scripts/seed-posts.php
```

### 投稿変更による公開サイトの再ビルド

公開メディア同期を設定した WordPress の ECS コンテナに `WP_REBUILD_PIPELINE_NAME` を設定し、ECS タスクロールに対象パイプラインへの `codepipeline:StartPipelineExecution` 権限を付与します。パイプラインは `AWS_REGION` のリージョンにあるものを指定します。`AWS_REGION` が空の場合は `WP_MEDIA_REGION` を使います。

投稿を公開・更新・非公開化・削除すると、WordPress は公開サイトに反映が必要な変更の再ビルド要求を DB に保存し、メディア同期の成功後にパイプラインの実行を要求します。保留中の変更は一つの要求にまとめます。

失敗時は次のログイン済みリクエストで再試行します。WP-Cron が動作する環境では、5 分間隔のイベントでも再試行します。手動で再試行する場合は WordPress コンテナのアプリケーションディレクトリで `php scripts/sync-media.php` を実行します。

