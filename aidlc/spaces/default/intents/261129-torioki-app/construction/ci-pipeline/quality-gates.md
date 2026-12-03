# CIの品質基準

| チェック | PRでの実行 |
| --- | --- |
| バックエンドと基盤 | TypeScript型検査、Lambdaバンドル、CDK synth |
| バックエンドとDynamoDB | 全ユニットと統合テスト、行カバレッジ80%以上 |
| 予約画面 | U2テスト、型検査を含むViteビルド、ESLint |
| ステージング | main反映時のみ。APIの401、画面ルート、公演ディープリンクのHTTPS応答を確認 |

YAMLを読み込み、各 `run` のBash構文をローカルで確認した。直近の[ビルド・テスト概要](../build-and-test/build-and-test-summary.md)と[テスト結果](../build-and-test/test-results.md)ではローカル70件合格、バックエンド行90.17%。GitHub上の実行結果とmainの必須チェック設定は未確認。
