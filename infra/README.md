# Welcome to your CDK TypeScript project(WIP)

This is a blank project for CDK development with TypeScript.

The `cdk.json` file tells the CDK Toolkit how to execute your app.

## WordPress のアップロード

ECS 上の WordPress は `MediaBucket` の `media/uploads/` にメディアを保存し、公開サイトの `https://<SiteDomainName>/media/uploads/…` を画像 URL として返します。Docker Compose では従来どおり `wordpress-uploads` ボリュームに保存します。

既存の ECS タスクにアップロード済みのファイルがある場合は、タスクの切り替え前に `web/app/uploads/` の中身を `MediaBucket` の `media/uploads/` にコピーします。公開済みの本文に旧 URL がある場合は、公開 URL に更新して Astro を再ビルドします。

## Useful commands

* `npm run build`   type-check the project
* `npm run watch`   watch for changes and type-check
* `npm run test`    run the Vitest unit tests
* `npx cdk deploy InfraStack`  deploy the infrastructure and its WAF dependency with the [required stack parameters](lib/infra-stack.ts)
* `npx cdk diff`    compare deployed stack with current state
* `npx cdk synth`   emits the synthesized CloudFormation template
