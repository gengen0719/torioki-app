# 実装単位の依存関係

```yaml
units:
  - name: u1-reservation-core
    kind: service
    depends_on: []
  - name: u2-reservation-extensions
    depends_on: [u1-reservation-core]
```

U1は先行単位なしで、公演公開、共有リンクでの閲覧、LINEでの申し込み、バンド側の確認までを実環境でつなげる。U2は同じアプリ内の公開Service操作と、U1で登録した公演・取り置き・バンドを利用する。U1はU2のコードやデータを必要としない。

U2がU1に依存するため、独立して着手できる実装単位の組はない。公開Serviceの具体的な入力と結果は契約設計で決める。
