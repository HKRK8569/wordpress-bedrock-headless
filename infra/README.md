# wordpress-headless-infra

## デプロイ手順

### 1. GitHub 接続を準備する

AWS アクセスポータルでデプロイ先のアカウントとロールを選び、**Access keys** に表示される Bash 用の `export` 3 行をターミナルに貼り付けます。同じターミナルでデプロイ先リージョンを設定します。以下は東京リージョンの例です。

```bash
export AWS_REGION=ap-northeast-1
export AWS_DEFAULT_REGION="$AWS_REGION"
aws sts get-caller-identity
```

[`cdk.json`](cdk.json) の `context.env` に実際の値を設定します。

| 項目 | 設定値 |
| --- | --- |
| `sourceConnectionName` | CDK が作成する GitHub 接続の名前。初期値は `wordpress-headless` です。 |
| `sourceConnectionArn` | CDK で接続を作成する場合は `null` のままにします。既存の接続を使う場合は、同じリージョンにある `AVAILABLE` の接続 ARN を設定します。 |
| `sourceRepository` | GitHub リポジトリの `owner/repository`。大文字・小文字も合わせます。 |
| `sourceBranch` | ビルド対象のブランチ。初期値は `main` です。 |
| `adminAllowedCidrs` | 管理画面を開く送信元のグローバル IP を CIDR 形式で指定します。単一 IPv4 の例は `["203.0.113.10/32"]` です。空配列では管理画面へのアクセスがすべて 403 になります。 |

```bash
cd infra
pnpm install --frozen-lockfile
```

対象アカウントとデプロイ先リージョンで初めて CDK を使う場合は bootstrap します。

```bash
AWS_ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)"
pnpm cdk bootstrap "aws://$AWS_ACCOUNT_ID/$AWS_REGION"
```

新しい接続を作る場合は、接続専用スタックを先にデプロイします。既存の接続 ARN を設定した場合は、手順 2 に進みます。

```bash
pnpm cdk deploy GitHubConnectionStack
```

### 2. CDK でデプロイする

管理用 WAF は `us-east-1` に作成されます。対象アカウントの `us-east-1` で初めて CDK を使う場合は、同じターミナルで bootstrap します。

```bash
pnpm cdk bootstrap "aws://$AWS_ACCOUNT_ID/us-east-1"
```

`InfraStack` は WordPress、CloudFront、CodePipeline、CodeBuild を作成します。CloudFront のプレフィックスリスト ID は CDK がデプロイ先リージョンで取得します。差分を確認してからデプロイします。

```bash
pnpm cdk diff InfraStack
pnpm cdk deploy InfraStack
```

### 3. WordPress を初期設定する

デプロイ出力の `CmsDistributionDomainName` を確認します。許可 CIDR 内から `https://<CmsDistributionDomainName>/wp/wp-admin/install.php` を開いて初期設定を完了します。

### 4. Astro をビルドして公開する

WordPress の初期設定後、CodePipeline コンソールでデプロイ出力の `SitePipelineName` に対応するパイプラインを開き、「変更をリリースする」で実行。