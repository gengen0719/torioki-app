# U1のセキュリティ設計
[NFR1.1とNFR3.1](../nfr-requirements/security-requirements.md)と[API契約](../../../inception/contract-design/contract-summary.md)に従う。

サーバーでLINEの認証情報の有効期限と対象チャネルを検証し、検証した主体から内部参加者IDを得る。本人一覧はそのIDで検索し、運営操作は公演の所属バンドと現在の運営権限を照合する。入力の長さ・型・枚数を境界で検証し、取り置き名は表示時にエスケープする。HTTPS、保存時暗号化、環境別の実行ロールを適用する。認証済み応答には `Cache-Control: no-store` を設定する。ステージングでは検証データを用い、参加者と申込レコードに公演終了によるTTLを設定しない。
