# U1 ステージング基盤仕様

## Deployment

| 項目 | 構成 | 理由 |
| --- | --- | --- |
| 配置 | housework-calendar と同じ AWS アカウントの ap-northeast-1 | 今回の合意に従う |
| CDK | 独立した ToriokiStaging スタックと専用実行ロール | 既存アプリへのアクセスを分離する |
| 実行と通信 | CloudFront から IAM 認証付きの Lambda Function URL へ転送し、Lambda は VPC 外から LINE と AWS の公開エンドポイントに接続 | 常時稼働するサーバーや NAT を持たない構成にする |
| 容量 | Lambda の初期設定は 256 MiB、タイムアウト 10 秒。DynamoDB はオンデマンド | ステージング計測を基に調整する |
| 公開範囲 | ステージングのみ。AWS の標準エンドポイントを使う | 予約コアの疎通を先に確認する |

## Infrastructure Services

| サービス | 役割 | 構成 | 確認 |
| --- | --- | --- | --- |
| CloudFront | 画面と API の HTTPS 入口 | 非公開 S3 から画面を配信し、同一オリジンの `/api/v1/*` をキャッシュせず Lambda Function URL へ転送する。OAC で対象ディストリビューションからの呼び出しに限定する | [API 契約](../../../inception/contract-design/contract-summary.md)に沿って応答を確認 |
| Lambda | アプリ実行 | 専用ロールに、対象テーブルと必要な設定へのアクセスを付与 | [セキュリティ設計](../nfr-design/security-design.md)と[機能仕様](../functional-design/functional-spec.md)に沿って本人・運営権限をテスト |
| DynamoDB | 予約データ | ステージング専用、保存時暗号化、オンデマンド。バックアップと PITR は設定しない | [拡張性設計](../nfr-design/scalability-design.md)の条件付き更新と[信頼性設計](../nfr-design/reliability-design.md)の本人一覧を確認 |
| SSM Parameter Store | LINE 設定 | 秘密値が必要な場合は環境別 SecureString。実行ロールは対象パスのみを読める | 認証情報がビルド成果物とログに含まれないことを確認 |

[論理コンポーネント](../nfr-design/logical-components.md)と[ドメイン構成](../../../inception/domain-design/components.md)の責務に沿って配置する。housework-calendar の CloudFront から Lambda Function URL へ転送する構成を踏襲する。関数 URL のオリジン認証には CloudFront の OAC を採用する。ブラウザーのセッショントークンは CloudFront で専用ヘッダーへ移し、署名対象の本文にはブラウザーで SHA-256 を付ける。LINE 認証とロール判定は Lambda で行う。
