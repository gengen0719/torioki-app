# Constructionの境界確認

CI構成のローカル検証は合格。運用開始の判定は保留。

- U1とU2はローカルでビルド・テスト済み。両ユニットの対応表を確認し、GAP行はなかった。U1からU2に引き継いだ3件はU2の対応表で実装済み。
- U1のNFR4.1・NFR3.2とU2のNFR4.1は実環境での測定待ち。AWS上でのログ確認、LINE実機確認、GitHub上のジョブ実行と必須チェック設定も未確認。
- CIはローカル検証で使うバックエンド・基盤・画面のビルドとテストを実行する。GitHub上の初回成功とステージングの検証結果がそろった時点で判定を更新する。

[結合検証](../construction/build-and-test/cross-unit-traceability.md) · [検証結果](../construction/build-and-test/test-results.md) · [CIの品質基準](../construction/ci-pipeline/quality-gates.md)
