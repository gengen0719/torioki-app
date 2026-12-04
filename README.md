# torioki-app

## Staging デプロイ

### 1. AWS のデプロイ基盤を作る

Node.js 22、AWS CLI、東京リージョンでモダンブートストラップ済みの CDK 環境を用意します。CLI の認証情報には CDK デプロイロールへの切り替え権限と、`/torioki/staging/session-key` に対する `ssm:GetParameter`・`ssm:PutParameter` が必要です。CDK の CloudFormation 実行ロールには Foundation の IAM・S3 リソースを構築できる権限が必要です。IAM の Identity providers に `token.actions.githubusercontent.com` がある場合は、Audience に `sts.amazonaws.com` が含まれることを確認し、`TORIOKI_GITHUB_OIDC=existing` を指定します。プロバイダーがない場合は `create` を指定します。Foundation を更新するときは、初回と同じ値を使います。

~~~sh
export TORIOKI_AWS_ACCOUNT='<12 桁の AWS アカウント ID>'
export TORIOKI_GITHUB_REPOSITORY='gengen0719/torioki-app'
export TORIOKI_GITHUB_OIDC=existing

npm ci --prefix infrastructure
bash infrastructure/scripts/setup-staging.sh
~~~

東京リージョンの `ToriokiStagingFoundation` が、Lambda ZIP 用の非公開 S3 バケット、GitHub Actions 用 IAM ロール、CloudFormation 実行ロールを作成します。GitHub OIDC の信頼条件は指定リポジトリの `staging` 環境に限定されます。セットアップは `/torioki/staging/session-key` が未作成の場合にだけ SSM SecureString として登録し、バケット名とロール ARN を出力します。

### 2. LINE と GitHub の設定を入れる

1. LINE Developers で staging 用の LINE Login チャネルに LIFF アプリを用意し、`openid` を有効にします。初回で CloudFront の URL がまだない場合は、登録時に一時的な HTTPS URL を指定します。
2. GitHub の **Settings → Environments → staging** でデプロイ対象ブランチを `main` に絞ります。
3. 同じ `staging` 環境の **Environment variables** に次の値を設定します。

| 変数 | 値 |
| --- | --- |
| `TORIOKI_AWS_ACCOUNT` | 手順 1 で指定した AWS アカウント ID |
| `TORIOKI_ARTIFACT_BUCKET` | Foundation の `ArtifactBucket` |
| `TORIOKI_DEPLOY_ROLE` | Foundation の `DeployRole` |
| `TORIOKI_EXECUTION_ROLE` | Foundation の `ExecutionRole` |
| `TORIOKI_LINE_CHANNEL_ID` | staging 用 LINE Login チャネルの Channel ID |
| `TORIOKI_LIFF_ID` | 同じチャネルに登録した LIFF ID |

`TORIOKI_SHARE_ORIGIN` は任意です。省略すると CloudFront の URL が共有リンクに使われます。既存の staging を移行する場合も、環境変数を Foundation の出力に切り替えてから次のデプロイに進みます。

### 3. マージして動作確認する

手動でデプロイする場合は、GitHub の **Actions → Reservation core → Run workflow** でブランチに `main` を選び、**Run workflow** を押します。自動デプロイと同じ検証が通ってから `deploy-staging` が実行されます。

画面と API は同じ CloudFront URL を使います。CloudFront は画面を非公開 S3 から配信し、`/api/v1/*` を IAM 認証付きの Lambda Function URL に転送します。

旧 API Gateway 構成から切り替える場合は、手順 1 と同じ設定で先に Foundation を更新します。初回作成に失敗して `ToriokiStaging` が `ROLLBACK_COMPLETE` の場合は、残存リソースを確認してから失敗したスタックを削除し、次のデプロイで再作成します。

1. PR の `Reservation core` の検証が通ったら `main` にマージします。
2. GitHub Actions の対象コミットで `deploy-staging` の成功を確認します。このジョブが `ToriokiStaging` を更新し、画面配信用 S3 バケットにフロントエンドを配置します。
3. `ToriokiStaging` の CloudFormation 出力 `FrontendOrigin` を LIFF の Endpoint URL に設定します。
4. LINE 実機でログインし、主催者が公演を公開した後、別アカウントで取り置きして双方の一覧に反映されることを確認します。
