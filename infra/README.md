# Welcome to your CDK TypeScript project(WIP)

This is a blank project for CDK development with TypeScript.

The `cdk.json` file tells the CDK Toolkit how to execute your app.

## WordPress のアップロード

ECS 上の WordPress は `MediaBucket` の `media/uploads/` にメディアを保存します。CMS のアップロード権限を持つユーザーは、CMS のメディア URL から短時間有効な署名付き URL にリダイレクトされます。Docker Compose では従来どおり `wordpress-uploads` ボリュームに保存します。

WordPress の投稿・添付ファイルの変更時に、パスワードなしの公開投稿が参照するメディアを `PublicMediaBucket` に同期します。ほかの公開投稿で使われていないファイルの公開コピーは、投稿の非公開化や削除に合わせて削除します。Astro が取得する REST API は `https://<SiteDomainName>/media/uploads/…` を使います。このパスは CloudFront とブラウザでキャッシュしない設定です。

既存の `MediaBucket` はアップロード用として引き継ぎます。ローカルの `web/app/uploads/` に残っているファイルがあれば、切り替え前に同バケットの `media/uploads/` にコピーします。デプロイ後、CMS にログインすると公開配信用バケットへの初回同期が走ります。既存の CloudFront で `/media/*` を一度無効化し、完了後に公開画像と非公開画像の URL をそれぞれ確認して Astro を再ビルドします。

```bash
aws cloudfront create-invalidation --distribution-id "$SITE_DISTRIBUTION_ID" --paths '/media/*'
```

`SITE_DISTRIBUTION_ID` には CDK の `SiteDistributionId` 出力を設定します。同期エラーは WordPress のログに `Media publication failed` として記録され、次のログイン済みリクエストや投稿・添付ファイルの変更で再試行します。同じ ECS タスク定義でコマンドを `php scripts/sync-media.php` に上書きして起動すると、手動で再同期できます。

## Useful commands

* `pnpm install --frozen-lockfile`  install the locked dependencies
* `pnpm build`   type-check the project
* `pnpm watch`   watch for changes and type-check
* `pnpm test`    run the Vitest unit tests
* `pnpm exec cdk deploy InfraStack`  deploy the infrastructure and its WAF dependency with the [required stack parameters](lib/infra-stack.ts)
* `pnpm exec cdk diff`    compare deployed stack with current state
* `pnpm exec cdk synth`   emit the synthesized CloudFormation template
