# U1 ステージング監視

[性能設計](../nfr-design/performance-design.md)と[可観測性設計](../nfr-design/observability-design.md)に沿って、AWS コンソールで確認する。

| 指標 | 取得元 | 確認条件 |
| --- | --- | --- |
| HTTP 500 | API Gateway アクセスログの status が 500 の件数 | 疎通後に試験用障害の件数を照合する |
| API 応答時間 | ステージング測定と API Gateway メトリクス | 検証シナリオごとに中央値と p95 を記録する。合格閾値は未定 |
| Lambda Errors と DynamoDB throttling | CloudWatch の標準メトリクス | API 入口の 500 と照合して障害箇所を調べる |

| ログ | 項目 | 保持期間 |
| --- | --- | --- |
| API Gateway アクセスログ | リクエスト ID、ルート、ステータス、時刻 | 7 日 |
| Lambda アプリ・例外ログ | リクエスト ID、操作、結果区分、時刻。例外本文は出力しない | 7 日 |

自動通知、専用ダッシュボード、分散トレーシングの追加は試用後に判断する。
