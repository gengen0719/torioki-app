# ビルド・テスト結果

U1バックエンド33件、U2バックエンド23件、U2画面14件が合格。失敗・スキップとも0。画面テストはNode上で実行。各ビルドと型チェック、lint、synthの終了コードは0。

## Target Verification Matrix

| Target ID | Source | Expected | Actual | Evidence | Owning Stage | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| Coverage | Testing Contract | 行80%以上 | 90.17% | `DYNAMODB_LOCAL_ENDPOINT=http://127.0.0.1:8765 npm run coverage --prefix backend` 終了0 | Build and Test | Met |
| AC1.4.1 / AC2.4.1 | ストーリーとU2画面設計 | 選択したスコープの申込一覧のみ表示 | 不一致の結果を破棄する判定をNodeで確認。実機未検証 | front/tests/u2/scoped-results.test.ts、U2実装再レビュー | Build and Test | Unverified |
| AC2.2.1 / BR2.1 | U2機能仕様 | 発行済み招待を使用前に運営者が失効可能 | 別運営者の一覧取得と失効、無権限の拒否を確認 | backend/tests/u2/transactions.integration.test.ts、DynamoDB Local | Build and Test | Met |
| NFR2.1 / NFR2.2 | U2非機能要件 | 同時操作・再送で整合性維持 | 同時申込、変更、旧ID再送が合格 | backend/tests/u2/transactions.integration.test.ts | Build and Test | Met |
| NFR4.1 | 非機能要件 | ステージングの応答時間を計測 | ステージング未デプロイ | 性能検証手順 | Build and Test | Unverified |
| NFR5.1 | 非機能要件 | AWS上の障害ログに個人情報を含めない | 構成検証は合格、AWSでの確認は未実施 | backend/tests/u1/infra.test.ts | Build and Test | Unverified |
| LINE実機 | 試用時の操作性 | 予約の流れをLINEで確認 | AWS・LIFF未接続 | ローカルテストはNode | ステージングで確認 | Unverified |
| CI | Testing Contract | 取り込み前のCI | ローカル検証済み、PRのCIは未実行 | CI Pipelineで確認 | CI Pipeline | Unverified |

## Loop-Back Log

ローカル検証は合格。ステージングの応答時間、実環境のログおよびLINE実機の未検証項目を残して次の承認へ進むことを利用者が選択した。

### Loop-back 1 — 2026-12-02T08:03:50.118Z

- Diagnosis: 申込一覧の画面状態にスコープがなく、既存招待の管理画面に永続ストアから一覧を復元する経路がない。
- Root-cause stage: U2 Code Generation。
- Planned fix: 一覧を取得先のパスに結び付けて古い結果を表示しない。運営者のみが有効な招待の識別子と期限を再取得できるAPIを追加し、秘密値を再表示せず失効できるようにする。どちらも回帰テストを追加する。
- Estimated impact: U2の画面・既存DynamoDBテーブルへの招待参照・対象バンドの認可テスト。既存AWS構成と同じサービス内で実施し、新規サービス費用はない。旧招待を参照できる移行方法と、既存データの保持に注意する。

