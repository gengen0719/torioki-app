# U1の技術スタック

[参照元の housework-calendar](https://github.com/gengen0719/housework-calendar) のローカル作業コピーで、TypeScript、Node.jsのLambda、DynamoDB、AWS CDKの構成を確認した。U1はこの構成を参考に新規実装する。

| 対象 | 選択と理由 |
| --- | --- |
| 実装 | TypeScriptとNode.jsを用い、既存のHTTPS API契約とドメインServiceの型を管理する。 |
| APIとデータ | AWS LambdaとDynamoDBを採用する。上限と重複の競合を防ぐ更新条件とトランザクション境界は後続設計で検証する。 |
| 構成管理と監視 | AWS CDKでステージングと本番を分離し、CloudWatchで運用ログと障害件数を確認する。 |
| 認証 | 外部連携はLINEに絞る。本人とバンド運営者の権限はU1のサーバーで判定する。 |

実行系のバージョン、HTTPS入口、復旧設定は後続設計で確定する。費用は両環境の合計で月100円以下が目標であり、保存量・リクエスト・ログ量を含む試算は未実施。
