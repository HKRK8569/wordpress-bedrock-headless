# wordpress-headless-infra

## デプロイ手順

### 1. GitHub 接続を準備する

AWS アクセスポータルでデプロイ先のアカウントとロールを選び、**Access keys** に表示される Bash 用の `export` 3 行をターミナルに貼り付けます。同じターミナルでデプロイ先リージョンを設定します。以下は東京リージョンの例です。

```bash
export AWS_REGION=ap-northeast-1
export AWS_DEFAULT_REGION="$AWS_REGION"
aws sts get-caller-identity
```

同じリージョンの AWS コンソールで CodeConnections の GitHub 接続を作成し、対象リポジトリへのアクセスを認可します。既存の接続も利用できます。`AVAILABLE` になった接続の ARN は、コンソールか次のコマンドで確認します。

```bash
aws codeconnections list-connections \
  --query "Connections[?ProviderType=='GitHub' && ConnectionStatus=='AVAILABLE'].{Name:ConnectionName,ARN:ConnectionArn}" \
  --output table
```

[`cdk.json`](cdk.json) の `context.env` に実際の値を設定します。

| 項目 | 設定値 |
| --- | --- |
| `sourceConnectionArn` | GitHub 接続の ARN。例 `arn:aws:codeconnections:ap-northeast-1:123456789012:connection/44444444-4444-4444-4444-444444444444` |
| `sourceRepository` | GitHub リポジトリの `owner/repository`。大文字・小文字も合わせます。 |
| `sourceBranch` | ビルド対象のブランチ。初期値は `main` です。 |
| `adminAllowedCidrs` | 管理画面を開く送信元のグローバル IP を CIDR 形式で指定します。単一 IPv4 の例は `["203.0.113.10/32"]` です。空配列では管理画面へのアクセスがすべて 403 になります。 |

### 2. CDK でデプロイする


```bash
cd infra
pnpm install --frozen-lockfile
```

対象アカウントとリージョンで初めて CDK を使う場合は bootstrap します。管理用 WAF は `us-east-1` に作成されます。デプロイ先も `us-east-1` なら bootstrap は一度で済みます。

```bash
AWS_ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)"
pnpm cdk bootstrap "aws://$AWS_ACCOUNT_ID/us-east-1"
pnpm cdk bootstrap "aws://$AWS_ACCOUNT_ID/$AWS_REGION"
```

`InfraStack` は WordPress、CloudFront、CodePipeline、CodeBuild を作成します。CloudFront のプレフィックスリスト ID は CDK がデプロイ先リージョンで取得します。差分を確認してからデプロイします。

```bash
pnpm cdk diff
pnpm cdk deploy --all
```

### 3. WordPress を初期設定する

デプロイ出力の `CmsDistributionDomainName` を確認します。許可 CIDR 内から `https://<CmsDistributionDomainName>/wp/wp-admin/install.php` を開いて初期設定を完了します。

### 4. Astro をビルドして公開する

WordPress の初期設定後、CodePipeline コンソールでデプロイ出力の `SitePipelineName` に対応するパイプラインを開き、「変更をリリースする」で実行。