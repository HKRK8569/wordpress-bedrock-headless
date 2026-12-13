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

Astro と infra で使う Node.js のバージョンは、ルートの `.node-version` と `package.json` の `volta.node` に記載しています。Node.js を更新するときは両方の値を揃えてください。

別のターミナルで、指定の Node.js と pnpm `12.18.0` を使い、リポジトリのルートから実行します。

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

## WordPress プラグインのテスト

```bash
cd apps
docker compose up -d --wait db
cd wordpress
composer install
WP_TEST_DB_HOST=127.0.0.1:3306 WP_TEST_DB_NAME=wordpress \
  WP_TEST_DB_USER=wordpress WP_TEST_DB_PASSWORD=wordpress-local composer test
```

## 参考画像

<img width="950" height="734" alt="スクリーンショット 2026-12-13 192506" src="https://github.com/user-attachments/assets/8c781711-b1d9-4d9f-bf87-8206f9be69ae" />

<img width="1276" height="597" alt="スクリーンショット 2026-12-13 191657" src="https://github.com/user-attachments/assets/60eafaf3-be23-4cc2-a4f9-7359270d3e49" />

<img width="939" height="913" alt="スクリーンショット 2026-12-13 192510" src="https://github.com/user-attachments/assets/639b3e55-d513-4a17-9768-50cc7fd58eda" />


