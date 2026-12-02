# U1 テスト手順

Step 1 で backend/ に Vitest と TypeScript の設定を作り、U1 のテストを backend/tests/u1 に置く。各機能の期待する振る舞いを実行可能なシナリオで先に固定する。

準備後にリポジトリのルートから実行する。

```sh
npm --prefix backend exec -- vitest run --root backend tests/u1
```

認証、公演、申込、CDK構成を各5〜8ケースで確認する。LINEは検証インターフェースで固定応答、強い整合性と条件付き更新はDynamoDB互換のテスト環境で実際の書き込み結果を検証する。テストごとに別の公演IDと参加者IDを使い、時計を固定する。開発用の認証情報や参加者情報は使用しない。

行カバレッジの基準は80%。Build and Testで組み立て済みプロジェクトの全テストを対象に判定する。
