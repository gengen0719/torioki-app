# 開発・テスト・リリースの進め方

## Q1. ブランチと変更の取り込みはどう運用しますか？

A. 短命ブランチから main へ、CI通過後に変更をまとめて取り込む
B. 別の運用を指定する
X. Other (please specify)

[Answer]:A

## Q2. 最初に小さな一連の動作を作りますか？ 公演を登録し、参加者が申し込み、バンドが確認するまでを最小構成でつなげて確かめる方法です。

A. はい、最初に最小構成を通す
B. いいえ、機能ごとに進める
X. Other (please specify)

[Answer]:A

## Q3. テストをどの順番で書きますか？

A. 機能を実装し、その機能のテストを書いて実行する
B. 期待する動作をテストで記述してから実装する
X. Other (please specify)

[Answer]:B、ユーザー体験の単位のBDDでテストを書いてから実装すること。

## Q4. ステージングと本番への反映はどう運用しますか？

A. mainへの取り込みでステージングへ自動反映し、本番は手動で承認して反映する
B. ステージングと本番の両方を手動で反映する
X. Other (please specify)

[Answer]:A

## Q5. コードの整形や静的チェックはどう運用しますか？

A. 採用する言語の標準的なツールを設定し、CIで検証する
B. 使用するツールやルールを個別に指定する
X. Other (please specify)

[Answer]:A

## Consolidated Summary Confirmation

開発の進め方を文書にまとめる前に、回答のまとめをご確認ください。

- Looks correct
- Request changes

[Answer]: Looks correct
