# U2 ステージング基盤仕様

## Deployment

| 項目 | 構成 |
| --- | --- |
| 実行環境 | 東京の既存CDKスタック、CloudFrontとLambda Function URLを共用 |
| ストレージ | 既存DynamoDBテーブルと専用実行ロールを共用 |
| 復旧 | ステージングではバックアップを構成せず、必要時は検証データを再作成 |
| 配信 | CloudFrontのHTTPS URLをステージングLIFFに登録し、画面は同一オリジンのAPIを呼び出す |

## Infrastructure Services

| サービス | 境界 |
| --- | --- |
| Lambda | 既存の権限範囲でフォロー、招待、予約更新を処理 |
| DynamoDB | 既存予約を壊さず、初回更新時に追加のキー形式へ互換対応 |
| HTTPS配信 | LINE内の画面からステージングAPIのみ呼び出す |

[性能](../nfr-design/performance-design.md)、[セキュリティ](../nfr-design/security-design.md)、[拡張性](../nfr-design/scalability-design.md)、[信頼性](../nfr-design/reliability-design.md)、[論理構成](../nfr-design/logical-components.md)、[ドメイン構成](../../../inception/domain-design/components.md)、[機能仕様](../functional-design/functional-spec.md)、[契約](../../../inception/contract-design/contract-summary.md)
