# 統合テスト

DynamoDB Localをポート8765で起動し、一時テーブルを使うU1・U2のテストを実行する。

```sh
DYNAMODB_LOCAL_ENDPOINT=http://127.0.0.1:8765 npm --prefix backend exec -- vitest run --root backend tests/u1
DYNAMODB_LOCAL_ENDPOINT=http://127.0.0.1:8765 npm --prefix backend exec -- vitest run --root backend tests/u2
npm --prefix front exec -- vitest run --root front tests/u2
DYNAMODB_LOCAL_ENDPOINT=http://127.0.0.1:8765 npm run coverage --prefix backend
```

招待の同時承諾・失効、取消後の再申込、旧IDへの再送、残数競合を確認する。追加回帰では、一覧の取得失敗で前の公演の申込が残らないことと、別セッションで発行済み招待を確認・失効できることを確認する。
