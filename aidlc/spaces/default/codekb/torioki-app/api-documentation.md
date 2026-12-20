# API・境界

| 境界 | 確認できた契約 |
| --- | --- |
| 公演一覧 | ブラウザーから外部APIの `GET /dev/live-datas` を呼びます。コードにクエリ、リクエストボディ、明示的な認証ヘッダーの指定はありません。 |
| 応答 | `{ liveDatas: LiveData[] }` を期待します。各要素は文字列の `id`、`place`、`date`、`title`、`imgUrl` と数値の `price`。静的な型定義から読み取った形状で、稼働中APIの実測値ではありません。 |
| UIへの受け渡し | `LiveCardContainer` が各要素の `imgUrl` を `LiveCardProps.img` に変換し、ほかの値を同名のプロパティに渡します。 |

根拠: `front/src/components/LiveCardContainer.tsx`、`front/src/components/LiveCard.tsx`。HTTPステータス、認可、流量制限のサーバー側の仕様は未確認です。LINE、取り置き操作、バンド管理に対応するクライアント呼び出しは見当たりません。
