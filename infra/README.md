# Welcome to your CDK TypeScript project(WIP)

This is a blank project for CDK development with TypeScript.

The `cdk.json` file tells the CDK Toolkit how to execute your app.

## WordPress のデプロイ設定

CDK は `apps/wordpress/Dockerfile` をイメージアセットとしてビルドします。デプロイ先の環境を CDK bootstrap し、ローカルで Docker を起動してから、次の CloudFormation パラメータを指定します。

| パラメータ | 値 |
| --- | --- |
| `CmsDomainName` | WordPress の管理サイトのホスト名。例 `cms.example.com` |
| `AlbCertificateArn` | ALB のオリジンホスト名をカバーする ACM 証明書の ARN。スタックと同じリージョンで発行 |
| `CloudFrontPrefixListId` | スタックと同じリージョンの `com.amazonaws.global.cloudfront.origin-facing` の ID |

デプロイ後は、オリジンホスト名をスタック出力の `AlbDnsName` に向けます。管理用 CloudFront のオリジンにはそのホスト名を設定し、HTTPS で `X-Cms-Origin-Verify` ヘッダーに Secrets Manager の `OriginHeader` の値を渡します。[AWS の設定手順](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/restrict-access-to-load-balancer.html)

WordPress のアップロードはタスク内の `web/app/uploads` に保存されるため、タスクを置き換えると失われます。

## Useful commands

* `npm run build`   type-check the project
* `npm run watch`   watch for changes and type-check
* `npm run test`    run the Vitest unit tests
* `npx cdk deploy`  deploy this stack to your default AWS account/region
* `npx cdk diff`    compare deployed stack with current state
* `npx cdk synth`   emits the synthesized CloudFormation template
