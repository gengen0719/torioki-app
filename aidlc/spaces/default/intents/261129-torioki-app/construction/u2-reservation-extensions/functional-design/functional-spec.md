# U2の機能仕様

[ユニット定義](../../../inception/units-generation/unit-of-work.md)、[ストーリー割当](../../../inception/units-generation/unit-of-work-story-map.md)、[ストーリー](../../../inception/user-stories/stories.md)、[要件](../../../inception/requirements-analysis/requirements.md)、[ドメイン構成](../../../inception/domain-design/components.md)、[契約](../../../inception/contract-design/contract-summary.md)に基づく。

1. **フォローと公演一覧（US1.1、US1.2）**。参加者は公開済み公演の詳細からバンドをフォローする。フォロー中の公開公演だけがメニューの公演一覧に載る。解除後は一覧から消え、共有リンクは引き続き利用できる。重複したフォロー・解除は同じ結果に落ち着く（BR1.1、BR1.2）。
2. **運営招待（US2.2）**。運営者が対象バンドの招待リンクを発行する。受取人がLINEログインして承諾すると、期限・未使用・無効化状態を検査し、所属追加と消費を同時に確定する。リンクは発行から24時間・1回限りで、使用前に対象バンドの運営者が失効できる。期限切れ・使用済み・無効は参加不可と表示する。既存の所属は重複作成しない（BR2.1、BR2.2）。
3. **本人取消（US1.4）**。本人が申込一覧から取消を確認して送信する。サーバーは本人と締切を確定処理で判定し、成立から取消に変える。受付中なら空いた枠を再度受け付ける。取消済みが再送されても枠を二重に戻さない（BR3.1、BR3.2）。
4. **運営修正・取消（US2.4）**。対象バンドの運営者が公演の申込一覧から枚数の変更または取消を確定する。締切後も可。枚数を増やす場合は確定時に上限を検証する。取り置き名は変更できない。取消済み申込の枚数は変更できない（BR3.1、BR3.2）。

参加者の識別には既存の内部IDを使う。将来の通知宛先として保存するLINEユーザーIDとLINE表示名は画面に出さない。

```mermaid
erDiagram
    PARTICIPANT ||--o{ BAND_FOLLOW : follows
    BAND ||--o{ BAND_FOLLOW : receives
    BAND ||--o{ BAND_INVITATION : issues
```

参加者とバンドはフォローで結び付き、バンドは複数の招待を発行できる。[業務ルールの一覧](rules.md)を参照。
