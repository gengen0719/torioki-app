# U1・U2の結合検証

| 境界 | 証跡 | 結果 |
| --- | --- | --- |
| U1のLINE認証スタブから公演公開・申込・一覧 | backend/tests/u1/store.integration.test.ts、NodeとDynamoDB Local | 合格 |
| U1形式の予約をU2で取消・再申込 | backend/tests/u2/transactions.integration.test.ts、NodeとDynamoDB Local | 合格 |
| フォロー、招待、申込更新API | backend/tests/u2/transactions.integration.test.ts、NodeとDynamoDB Local | 合格 |
| 画面からAPIを呼ぶクライアントとLIFF起動先の解決 | front/tests/u2、Node | 合格 |
| 画面切替時の申込一覧と、画面再読込後の招待失効 | front/tests/u2/scoped-results.test.ts と backend/tests/u2/transactions.integration.test.ts、NodeとDynamoDB Local | 修正後のローカル回帰に合格 |
| ステージングとLINE実機 | AWS配信後の検証 | 未検証 |
