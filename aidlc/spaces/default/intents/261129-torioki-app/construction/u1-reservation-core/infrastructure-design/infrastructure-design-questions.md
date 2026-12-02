# U1のステージング基盤

## Q1. ステージングをどのAWSアカウントに作りますか？

A. housework-calendarと同じAWSアカウントに、別のCDKスタックとして作る。リージョンは東京を使う。
B. 別のAWSアカウントに作る。使うリージョンが東京以外なら指定する。
X. Other (please specify)

[Answer]: A

## Consolidated Summary Confirmation

- ステージングは housework-calendar と同じ AWS アカウントの東京リージョン（ap-northeast-1）に作る。
- torioki-app 専用の CDK スタックを設け、予約データと実行権限を分ける。
- 今回の構築対象はステージング。本番とバックアップは今回の対象外。

- Looks correct
- Request changes

[Answer]: Looks correct
