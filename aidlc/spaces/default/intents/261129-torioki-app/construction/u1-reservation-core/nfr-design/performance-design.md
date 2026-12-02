# U1の性能設計
[NFR4.1の性能要件](../nfr-requirements/performance-requirements.md)と[機能仕様](../functional-design/functional-spec.md)に従う。

公演、本人の申込一覧、運営一覧はキー指定の読み取りを使い、一覧にはページングを設ける。認証済み応答は共有キャッシュを経由させない。申込確定は同期で応答する。ステージングのLINE実機とAPIで公演詳細・申込・一覧の件数、同時実行数、中央値、p95を記録する。
