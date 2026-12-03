# U1 コード生成結果

## 実装

- `backend/src/auth.ts` と `api.ts` は `POST /api/v1/session` で LIFF の ID トークンを受け付け、LINE の検証後に有効期間1時間のアプリセッションを発行する。以降は Bearer トークンを送る。参加者IDはLINE主体から導出する。LINEのトークンとプロフィールは永続化しない。[LINEのサーバー側トークン検証](https://developers.line.biz/en/docs/liff/using-user-profile/)
- `backend/src/events.ts`、`reservations.ts`、`store.ts` はバンド登録、公演の登録・公開、予約と一覧を実装する。公演の版を条件に、確保枚数、重複防止レコード、本人一覧のレコードを同一トランザクションで更新する。本人一覧は強い整合性で読み取る。締切と公開可否はトランザクション送信直前に再評価し、保存する公演の版・公開状態・締切日も条件に含める。
- `infrastructure/src/staging.ts` は東京の専用 CDK スタックを定義する。CloudFront、IAM認証付きLambda Function URL、DynamoDB、7日保持の Lambda の CloudWatch Logs を使用する。DynamoDB のバックアップ、PITR、TTL は設定しない。GitHub Actions はリポジトリの staging 環境から専用デプロイロールを使い、CloudFormation 実行ロールを明示して反映する。

## ローカル検証

```sh
npm ci --prefix backend
npm ci --prefix infrastructure
npm run typecheck --prefix backend
npm run typecheck --prefix infrastructure
npm --prefix backend exec -- vitest run --root backend tests/u1
npm run bundle --prefix backend
npm run synth --prefix infrastructure -- --quiet
```

DynamoDB Local を起動し、`DYNAMODB_LOCAL_ENDPOINT` を設定して単体・統合テストを実行した。33件が成功し、バックエンドの行カバレッジは84.11%。DynamoDB Local の接続設定を渡して `npm run coverage --prefix backend` で同じ基準を検証できる。Lambdaバンドル、両パッケージの型チェック、CDK synthも成功した。CDKはS3のオブジェクトバージョン未指定を通知する。ワークフローはデプロイごとに異なるアーティファクトキーを指定する。

## 将来のLINE通知に備えたユーザーID保存

LINEで検証したユーザー識別子（`sub`）を、将来の個別通知の宛先として参加者レコードの `lineUserId` に保存する。LINE表示名とトークンは保存せず、宛先IDはAPIレスポンスやログに含めない。予約に使用する内部参加者IDは従来と同じで、既存参加者の宛先IDは次回ログイン時に補完する。通知の送信処理は今後追加する。

## ステージング反映前の設定

| 設定 | 値・権限 |
| --- | --- |
| GitHub `staging` 環境 | デプロイブランチを `main` に制限し、OIDC ロールの信頼ポリシーは対象リポジトリの `environment:staging` と STS audience に限定する。 |
| `TORIOKI_AWS_ACCOUNT` | housework-calendar と同じアカウントID。ワークフローが STS の結果を照合する。 |
| `TORIOKI_LINE_CHANNEL_ID` | ステージング用 LINE Login チャネルID。 |
| `TORIOKI_SHARE_ORIGIN` | LINE の画面を接続する場合の HTTPS オリジン。共有URLとCORSに利用する。 |
| `TORIOKI_ARTIFACT_BUCKET` | 東京のステージング専用S3バケット。アーティファクトは `torioki/staging/` prefix を使用する。 |
| `TORIOKI_DEPLOY_ROLE` | GitHub OIDC用の専用IAMロール。専用prefixにアップロードし、`ToriokiStaging` の変更セットを作成・適用し、指定の実行ロールだけを `iam:PassRole` できるようにする。 |
| `TORIOKI_EXECUTION_ROLE` | CloudFormation の専用IAMロール。実行ロールの信頼先は CloudFormation とし、torioki-staging のテーブル、Lambda、ログ、API と専用Lambda実行ロールの管理を許可する。既存のCDKブートストラップロールを共用しない。 |
| SSM SecureString `/torioki/staging/session-key` | 32バイト以上の暗号学的乱数を base64url で格納。Lambdaから当該パラメーターだけを読めるようにする。スタックは AWS 管理の SSM キー利用を前提とする。 |

ワークフローの自動疎通は API の認証なしの401応答を確認する。LINE実機での認証と公演登録・公開・取り置き・一覧の一連の確認は、デプロイと画面接続の後に実施する。この工程ではAWSの変更と実機検証は未実施。
