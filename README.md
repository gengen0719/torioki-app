# torioki-app

- [画面構成とユースケース別の導線](docs/screen-flow.md)

## SonarCloud

SonarQube Cloud（sonarcloud.io）で GitHub リポジトリからプロジェクトをインポートし、PR に結果を表示できるように連携します。プロジェクトの **Administration → Analysis Method** では Automatic Analysis を無効にし、GitHub Actions による解析を使います。

GitHub リポジトリの **Settings → Secrets and variables → Actions** に次の値を登録します。

| 種別 | 名前 | 値 |
| --- | --- | --- |
| Variables | `SONAR_ORGANIZATION` | SonarCloud の Organization Key |
| Variables | `SONAR_PROJECT_KEY` | SonarCloud の Project Key |
| Secrets | `SONAR_TOKEN` | 対象プロジェクトの解析権限があるトークン |

- **プレマージ** — 同じリポジトリから `main` に向けた PR の新規コードを解析します。別ジョブでバックエンドテストを実行し、LCOV を解析ジョブに渡します。結果と Quality Gate は SonarCloud の GitHub 連携を通じて PR に表示されます。GitHub が Actions の Secret を渡さない fork・Dependabot の PR は解析対象外です。
- **ポストマージ** — `main` への push ごとに、フロントエンド・バックエンド・インフラのソースを解析し、既存のバックエンドテストが出力する LCOV を取り込みます。SonarCloud のカバレッジ集計はバックエンドが対象です。
- **初回解析・再実行** — ワークフローを `main` に反映した後、`main` への push または **Actions → SonarCloud → Run workflow** で `main` の解析を行います。最初の `main` の解析が SonarCloud に反映されてから PR 解析を確認します。

## Staging デプロイ

### 1. AWS のデプロイ基盤を作る

Node.js 22、AWS CLI、東京リージョンでモダンブートストラップ済みの CDK 環境を用意します。CLI の認証情報には CDK デプロイロールへの切り替え権限、`ToriokiStaging` スタックに対する `cloudformation:DescribeStackResources`、および `/torioki/staging/session-key` に対する `ssm:GetParameter`・`ssm:PutParameter` が必要です。CDK の CloudFormation 実行ロールには Foundation の IAM・S3 リソースを構築できる権限が必要です。IAM の Identity providers に `token.actions.githubusercontent.com` がある場合は、Audience に `sts.amazonaws.com` が含まれることを確認し、`TORIOKI_GITHUB_OIDC=existing` を指定します。プロバイダーがない場合は `create` を指定します。Foundation を更新するときは、初回と同じ値を使います。

~~~sh
export TORIOKI_AWS_ACCOUNT='<12 桁の AWS アカウント ID>'
export TORIOKI_GITHUB_REPOSITORY='gengen0719/torioki-app'
export TORIOKI_GITHUB_OIDC=existing

npm ci --prefix infrastructure
bash infrastructure/scripts/setup-staging.sh
~~~

東京リージョンの `ToriokiStagingFoundation` が、Lambda ZIP 用の非公開 S3 バケット、GitHub Actions 用 IAM ロール、CloudFormation 実行ロール、Lambda 実行ロール用の権限境界 `torioki-staging-api-runtime-boundary` を作成します。CloudFormation 実行ロールは、この権限境界を付けた場合に限り Lambda 実行ロールを作成・変更できます。セットアップは `/torioki/staging/session-key` が未作成の場合にだけ SSM SecureString として登録し、バケット名とロール ARN を出力します。また、`ToriokiStaging` スタックに記録された CloudFront ディストリビューションリソースから ID を取得し、CloudFront 操作をそのディストリビューションに制限します。初回セットアップ時は `ToriokiStaging` がまだないため制限なしで Foundation を作成し、最初の staging デプロイ後にセットアップを再実行して制限を適用します。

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

旧 API Gateway 構成から切り替える場合や、デプロイロールの権限を更新する場合は、手順 1 と同じ設定で先に Foundation を更新します。Lambda 実行ロールに権限を追加するときは `foundation.ts` の権限境界にも追加し、Foundation を先に更新してください。境界にない権限は実行ロールに追加しても許可されません。この変更自体も、マージ後の staging デプロイより先に Foundation を更新する必要があります。

1. PR の `Reservation core` の検証が通ったら `main` にマージします。
2. GitHub Actions の対象コミットで `deploy-staging` の成功を確認します。このジョブが `ToriokiStaging` を更新し、画面配信用 S3 バケットにフロントエンドを配置します。
3. `ToriokiStaging` の CloudFormation 出力 `FrontendOrigin` を LIFF の Endpoint URL に設定します。
4. LINE 実機でログインし、主催者が公演を公開した後、別アカウントで取り置きして双方の一覧に反映されることを確認します。

### Codex Cloud から staging を参照する

取り置きアプリの Codex Cloud 環境用に、**Advanced → OIDC** で AWS 接続を作成します。Role ARN 欄には `arn:aws:iam::<ステージングの12桁AWSアカウントID>:role/torioki-codex-staging-read-only` を入力します。ロール名は CDK で固定しているため、デプロイ前に ARN を組み立てられます。接続を保存して発行された接続 ID（`oic_...`）を控えます。OIDC の Subject はその接続 ID に完全一致し、Audience は `sts.amazonaws.com` です。[Codex Cloud の OIDC 設定](https://learn.chatgpt.com/docs/environments/cloud-environments#access-cloud-resources-with-oidc)

初回や Codex 接続 ID の変更時は、ステージングと同じ AWS アカウントに管理用プロファイルで接続し、専用の CDK スタックをデプロイします。IAM に `auth.openai.com` の OIDC プロバイダーがある場合（同じアカウントでお手伝いカレンダーが管理している場合など）は、Audience に `sts.amazonaws.com` が含まれることを確認し、`existing` を指定します。プロバイダーがない場合は `create` を指定します。更新時も同じモードを指定します。すでに Devin を使っている場合は、手動デプロイでも GitHub と同じ `STAGING_DEVIN_ORG_ID` を環境変数に設定します。

```bash
export TORIOKI_AWS_ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
# TORIOKI_AWS_ACCOUNT がステージングの AWS アカウントと一致することを確認する
cd infrastructure
npm ci
bash scripts/deploy-staging-access.sh \
  --parameters CodexConnectionId=oic_REPLACE_ME \
  --parameters CodexOidcProviderMode=existing
```

`oic_REPLACE_ME` は実際の接続 ID に置き換えます。出力 `CodexStagingReadOnlyRoleArn` が AWS 接続に入力した ARN と一致することを確認し、取り置きアプリの Codex Cloud 環境に接続を追加して公開します。制限付きネットワークでは、利用する AWS API のエンドポイント（東京の STS、CloudWatch Logs、CloudFormation、DynamoDB、Lambda）を許可します。

新しいタスクで AWS CLI を使って参照を確認します。複数の AWS 接続を使う場合は対象の接続エイリアスを `AWS_PROFILE` に指定してください。

```bash
export AWS_REGION=ap-northeast-1 AWS_DEFAULT_REGION=ap-northeast-1 AWS_PAGER=""
aws sts get-caller-identity
aws logs tail /aws/lambda/torioki-staging-api --since 1h
aws cloudformation list-stack-resources --stack-name ToriokiStaging
aws dynamodb describe-table --table-name torioki-staging-data
```

閲覧権限は上記の Lambda ログ、ステージングのスタック構成、DynamoDB テーブルの設定、Lambda の Function URL 設定とリソースポリシーに絞っています。

### Devin から同じ staging ロールを使う

標準の Devin（`https://app.devin.ai`）を使う組織に、上記と同じ読み取り権限を付与できます。[Cognition の AWS 設定](https://github.com/CognitionAI/actions/tree/main/setup-aws-oidc) に合わせ、`aud` は `sts.amazonaws.com`、`sub` は `org_id:<組織ID>` に完全一致することを求めます。独自ドメインの Devin Enterprise は対象外です。

1. Devin の **Settings → General** で Organization ID を確認します。GitHub の **Settings → Environments → staging** の変数 `STAGING_DEVIN_ORG_ID` に `org_id:` を付けずに登録します。リポジトリの **Settings → Secrets and variables → Actions → Variables** にも設定できます。両方にある場合は `staging` 環境の値が優先されます。
2. 同じ AWS アカウントで管理されている `app.devin.ai` の IAM OIDC プロバイダーの Audience に `sts.amazonaws.com` が含まれることを確認します。自動反映はこの既存プロバイダーを共有し、作成・変更・削除しません。
3. 初回のみ、上記の Codex 手順で `ToriokiStagingCodexAccess` を作成します。既存環境では、新しい実行ロールと権限を追加するため、この変更を取り込んだコードで手順 1 の `bash infrastructure/scripts/setup-staging.sh` を管理用プロファイルから一度実行します。設定済みの `TORIOKI_GITHUB_OIDC` モードは変更しません。その後はお手伝いカレンダーと同じく、通常の staging デプロイが `STAGING_DEVIN_ORG_ID` を CDK の `stagingDevinOrgId` に渡して信頼設定を反映します。変数を変更した場合は **Reservation core → Run workflow** を `main` で実行します。
4. Devin の環境 Blueprint の `initialize` に次の設定を追加し、`role-arn` をスタック出力 `CodexStagingReadOnlyRoleArn` に置き換えます。

```yaml
initialize:
  - uses: github.com/CognitionAI/actions/setup-aws-oidc@main
    with:
      role-arn: 'arn:aws:iam::<ステージングの12桁AWSアカウントID>:role/torioki-codex-staging-read-only'
      region: 'ap-northeast-1'
```

新しい Devin セッションで上記の AWS CLI コマンドを実行し、ロール名と閲覧範囲を確認します。両方の GitHub 設定から変数を削除すると、次の staging デプロイで Devin の信頼条件だけが削除されます。Codex 接続 ID と Codex のプロバイダー設定は維持されます。専用スタックが Devin プロバイダーを作成・管理している場合は警告を出して信頼設定の更新だけをスキップし、残りのデプロイを続行します。管理者が先にプロバイダーの所有権を整理してください。

#### OIDC スタックがロールバックまたは削除に失敗した場合

手順 1 で更新版の `ToriokiStagingFoundation` を反映してから、同じ管理用プロファイルで `ToriokiStagingCodexAccess` の失敗イベントを確認します。`UPDATE_ROLLBACK_FAILED` なら、原因を解消してから `aws cloudformation continue-update-rollback --stack-name ToriokiStagingCodexAccess --region ap-northeast-1` を実行し、`UPDATE_ROLLBACK_COMPLETE` を待ちます。削除は不要です。

`DELETE_FAILED` で削除を続ける場合は、先に元の `CodexConnectionId` と `CodexOidcProviderMode` を控えます。スタックが他で利用中の OIDC プロバイダーを所有していないことを確認してから、以下を実行します。削除から再作成までは Codex と Devin の取り置きログ参照が止まります。

```bash
aws cloudformation delete-stack --stack-name ToriokiStagingCodexAccess --region ap-northeast-1
aws cloudformation wait stack-delete-complete --stack-name ToriokiStagingCodexAccess --region ap-northeast-1
```

削除が完了したら、上記の Codex 手順の `deploy-staging-access.sh` で再作成します。元の Codex パラメータと、GitHub と同じ `STAGING_DEVIN_ORG_ID` を設定し、`--parameters DevinOidcProviderMode=existing` を追加します。共有プロバイダーを削除・再作成しないでください。自動デプロイ用の実行ロールには新規ロールの作成や権限ポリシーの書き込みを許可していないため、再作成や権限ポリシーの変更は管理用プロファイルで行います。

### Lambda ZIP のアップロードで `NoSuchBucket` が出た場合

GitHub の staging 環境変数 `TORIOKI_ARTIFACT_BUCKET` を、東京リージョンの `ToriokiStagingFoundation` の出力 `ArtifactBucket` と照合します。出力先のバケットが存在する場合は、環境変数をその名前に更新します。

Foundation が管理するバケットが削除された場合は、CloudFormation で Foundation のドリフトを確認します。変更内容を事前に確認するには、Foundation の現行テンプレートでドリフト対応の変更セットを作成し、バケットの再作成を確認してから実行します。Foundation 全体のドリフトをコードの定義に戻す場合は、手順 1 と同じ設定と AWS 権限で次を実行できます。

~~~sh
bash infrastructure/scripts/setup-staging.sh --revert-drift
~~~

復旧後、セットアップが出力するバケット名とロール ARN を GitHub の staging 環境変数に反映し、`main` で **Reservation core** を再実行します。

### staging の変更セット検証に失敗した場合

`AWS::EarlyValidation::ResourceExistenceCheck` が出た場合は、東京リージョンの CloudFormation で、失敗した変更セットの検証イベントを確認します。CLI では失敗した変更セットの ARN を指定します。

```sh
aws cloudformation describe-events --region ap-northeast-1 \
  --change-set-name "$CHANGE_SET_ARN" --filters FailedEvents=true
```

初回作成のロールバック後は、保持ポリシーが設定された S3 バケットや DynamoDB テーブル、ロググループが残ることがあります。同名リソースが原因と確認できた場合は所有スタックを確認し、既存データを使う場合は CloudFormation のリソースインポートで取り込みます。`ROLLBACK_COMPLETE` のスタックから再作成する場合は、残存リソースと必要なデータを確認してから失敗したスタックを削除します。

`AppLogs` の検証で `logs:DescribeIndexPolicies` が拒否された場合は、手順 1 のセットアップで Foundation を更新してから再検証します。権限エラーだけではロググループの有無は分かりません。

初回デプロイで `Data666C94C7` と `Frontend23D93C55` がすでに存在し、どのスタックにも管理されていない場合は、次の手順でデータを保持して復旧できます。

1. `ToriokiStaging` の状態を確認します。同名の失敗スタックが残っている場合は、管理中のリソースがないことを確認し、失敗スタックを整理してからインポートします。
2. 現行コードから `ToriokiStaging` を synth します。生成されたテンプレートの `Resources` から `Data666C94C7` と `Frontend23D93C55` の定義だけを抜き出し、`DeletionPolicy` を保持します。Lambda のロググループも存在し、どのスタックにも管理されていない場合は `AppLogsC5DF83A6` を含めます。
3. CloudFormation の **既存のリソースを使用（リソースのインポート）** で、抽出したテンプレートから `ToriokiStaging` を作成します。識別子はテーブルの `TableName`、バケットの `BucketName`、ロググループを含めた場合は `LogGroupName` に、各リソースの実名を指定します。変更セットで対象がインポートされることを確認してから実行します。
4. `IMPORT_COMPLETE` 後にドリフトを確認し、GitHub Actions で `main` の **Reservation core** を実行します。通常のデプロイで残りのリソースが作成されます。

## Staging の CloudWatch アラーム

既存の `ToriokiStaging` の出力から配信 ID を読み、東京の `ToriokiStagingMonitoring` と米国東部（バージニア北部）の `ToriokiStagingEdgeMonitoring` に監視だけを配置します。`main` へのマージ後、**Reservation core** のアプリのスモークテストに続いて自動更新します。

| 対象 | 5 分間の発報条件（初期値） | 最初に確認する箇所 |
| --- | --- | --- |
| Lambda Function URL | HTTP 5xx が 1 件以上 | API ログの `INTERNAL_ERROR`、設定読み込み失敗 |
| Lambda | 実行エラーが 1 件以上 | タイムアウト、未捕捉例外 |
| Lambda | スロットリングが 1 件以上 | 同時実行数とリージョンの上限 |
| Lambda | 最大実行時間が 3 秒以上 | REPORT 行、外部 API と DB の応答時間 |
| DynamoDB | 読み込み・書き込み別にスロットリングが 1 件以上（2 アラーム） | キーへの負荷集中、上限 |
| CloudFront | 5xx 率が 1% 以上 | S3 と API のオリジン障害 |
| CloudFront | リクエスト 20 件以上かつ 4xx 率が 25% 以上 | 静的ファイルの欠落、アクセス権と認証 |

API は例外を捕捉して 500 を返す場合があるので、実行エラーと HTTP エラーを別々に評価します。遅延の初期値は実行ログ 66 件の最大約 1.11 秒とタイムアウト 10 秒を基に設定しました。低トラフィックを考慮して欠測は正常扱いです。リクエストが届かない障害の検出には、別途定期的な外形監視が必要です。

### 反映と確認

初回だけ、**Reservation core → deploy-staging → Deploy staging alarms** の通知またはジョブの Summary に表示される **Approve staging monitoring IAM policies** を開きます。ステージングアカウントで非公開のテンプレートをバージョン指定で読み取り（`s3:GetObjectVersion`）、CloudFormation でロールのポリシーを管理できる担当者が操作します。

- `ToriokiStaging` の画面用 S3 バケットでバージョニングを有効にし、CloudFront からの読み取りを拒否した `_monitoring-approval/` に承認テンプレートを置きます。承認リンクはアップロード結果の `versionId` に固定し、取得できない場合は発行しません。このプレフィックスの現行版は 7 日、旧版は非現行になってから 1 日で期限切れになります。バージョニングはバケット全体に適用され、画面ファイルの旧版にも保存料金がかかります。
- リンクには東京の `ToriokiStagingMonitoringAccess`、非公開 S3 テンプレート、既存ロール名が入力済みです。IAM の変更を確認し、承認チェックを入れてスタックを作成します。
- GitHub Actions 用ロールには監視用 2 スタックの変更セット操作と参照、CloudFormation 実行ロールには東京・米国東部（バージニア北部）の `torioki-staging-*` アラームと `torioki-staging-alerts` トピックの管理を追加します。また、同リージョンで監視用の Purpose タグを指定した KMS キーの作成とタグ付けを許可します。各キーの管理権限は専用のキーポリシーで付与します。SNS の保存時暗号化に各リージョンで 1 本ずつ使用し、初期のキー固定料金は合計月額約 2 米ドルです。Codex のロールは変更しません。
- 承認待ちは最大 15 分です。時間内なら自動で再開します。時間を過ぎた場合は作成完了後に **Reservation core** を再実行します。権限を取り消す場合は監視スタックを削除した後に権限スタックを削除します。

各スタックの出力 `AlertTopicArn` に対し、SNS で運用担当の通知先を購読登録します。メールの場合は両方の確認メールで承認します。購読登録が完了するまで担当者には届きません。通知は ALARM 遷移時のみです。購読確認後は両リージョンで運用担当者と調整してテスト発報し、アラーム履歴で SNS アクションの成功、購読先での受信を確認します。

~~~sh
for region in ap-northeast-1 us-east-1; do
  aws cloudwatch describe-alarms --region "$region" --alarm-name-prefix torioki-staging- \
    --query 'MetricAlarms[].[AlarmName,StateValue,ActionsEnabled,AlarmActions]' --output table
done
~~~

東京 6 件、米国東部 2 件のアクションが有効で、各通知先が同じリージョンの出力 ARN と一致することを確認します。通常のステージング操作後に CloudWatch でリクエスト数と実行時間のデータ到着を確認します。通知が多い場合は、同じ障害で API と CloudFront の両方が発報していないか、少数のリクエストでエラー率が上がっていないかを確認してしきい値を見直します。

## 公演当日の来場受付

1. 「公演を管理」で公開済みの公演を選び、「当日受付を開く」を押します。予約締切に関係なく、日本時間の公演当日だけ受付人数を変更できます。
2. 事前準備は「QRコード・NFC」から行います。QRコードを印刷するか、表示されたURLをタグ書き込みアプリでNFCタグのURLレコードとして保存します。公演ごとに別のURLです。会場用URLは通常の公演リンクと分けて会場内で掲示してください。URLだけでは来場者の現在地は確認できません。
3. 来場者はスマートフォンでQRコードを読み取るかタグにかざし、取り置き時と同じLINEアカウントで開きます。取り置き内容を確認して受付し、完了画面をスタッフに提示します。開いただけでは受付されません。
4. スタッフは取り置き名で検索し、同名の場合は「取り置き」に表示される受付番号も確認します。「1名受付」で記録し、誤りは「1名戻す」で修正できます。受付一覧は表示中に15秒ごとに更新します。1名でも受付済みの取り置きは、受付を戻すまで枚数変更や取り消しができません。

会場用URLはLIFF IDとセッション署名鍵に依存します。変更した場合は新しいURLでNFCタグとQRコードを作り直してください。
