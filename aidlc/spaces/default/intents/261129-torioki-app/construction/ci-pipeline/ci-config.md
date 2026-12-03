# CI構成

GitHub Actionsの `.github/workflows/reservation-core.yml` で、main宛てPRとmainへの取り込みを検証する。Node.js 22、npmのロックファイル、DynamoDB Localのサービスコンテナを使う。既存の `PremergeBuild.yml` も動作する。

mainへの取り込み後、ステージングジョブが対象コミットを確認し、OIDCで専用ロールを引き受ける。Lambdaのコミット別成果物は東京の専用S3バケットに置く。専用CloudFormation実行ロールでスタックを更新し、画面は非公開S3へ配信する。CloudFrontでAPIの未認証GETと不正なセッション作成POSTを確認する。画面のキャッシュ無効化後にルートと公演ディープリンクを確認する。APIへの接続には画面と同じCloudFront URLを使う。ステージングデプロイは直列実行する。

[U1コード概要](../u1-reservation-core/code-generation/code-summary.md)と[U2コード概要](../u2-reservation-extensions/code-generation/code-summary.md)に、AWSロール、S3、SSM、LINE Login、LIFFに必要な設定を記載した。
