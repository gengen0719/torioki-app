# U1の性能・運用・セキュリティの確認

## Q1. 試用で想定する利用量はありますか？

A. まだ未定。上限直前の同時申し込み、再送、上限引き下げとの競合を先に検証し、応答時間はステージングで計測する
B. 公演あたりの申込数、ピーク時の同時操作数、応答時間の目標を指定する（値を追記）
X. Other (please specify)

[Answer]:A

## Q2. 参加者情報はいつまで保存しますか？

A. 公演終了から30日を保存の目安とする
B. 別の保存期間を指定する、または試用前に別途決める
X. Other (please specify)

[Answer]:B、基本は無期限

## Q3. 試用中の障害はどう把握しますか？

A. 個人情報を含めない障害ログとHTTP 500の件数を、既存のAWS管理画面で確認する。専用の管理画面は設けない
B. ログに加え、障害の通知先と通知条件を指定する
X. Other (please specify)

[Answer]:A

## Q4. 参照元のhousework-calendarの構成はどこで確認できますか？

A. ローカルのリポジトリまたは構成資料を参照できる（パスを追記）
B. リポジトリまたは構成資料のURLを指定する
C. 参照できる資料はない。既に決めたLINEとAWSサーバーレスの条件で構成を提案してよい
X. Other (please specify)

[Answer]:https://github.com/gengen0719/housework-calendar

## Consolidated Summary Confirmation

- 試用時の利用量と応答時間の数値目標は未定。残り枠が少ないときの同時申し込み、再送、上限引き下げとの競合を先に検証し、ステージングで応答時間を測定する。
- 参加者情報の保存期間は原則として無期限とする。
- 個人情報を含まない障害ログとHTTP 500の件数はAWSの管理画面で確認する。専用画面は設けない。
- 技術構成の参照先は https://github.com/gengen0719/housework-calendar とする。

成果物を作成する前に、回答のまとめをご確認ください。

- Looks correct
- Request changes

[Answer]: Looks correct
