# U2のテスト手順

既存のバックエンドVitestに `backend/tests/u2` を作る。フロント側はVitestを用意し、`front/tests/u2` にテストを置く。各スライスは実行可能なシナリオを先に書き、機能実装後に同じシナリオを通す。

```sh
DYNAMODB_LOCAL_ENDPOINT=http://127.0.0.1:8765 npm --prefix backend exec -- vitest run --root backend tests/u2
npm --prefix front exec -- vitest run --root front tests/u2
```

フォロー、招待、申込管理、画面・配信構成の各コンポーネントで5〜8件を用意し、DynamoDB Localで競合時の確定結果とU1形式からの互換性を検証する。LINE応答は固定し、検証時計とランダムなテーブル名を使う。実際のLINEユーザー情報をテストに使わない。

行カバレッジの基準は80%。Build and Testで全ユニットを結合した状態のテストから判定する。
