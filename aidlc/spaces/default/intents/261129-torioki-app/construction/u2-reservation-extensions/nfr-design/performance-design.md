# NFR4.1 の設計

[要件](../nfr-requirements/performance-requirements.md)に基づく。

認可済み一覧は共有キャッシュを使わず、キー指定で固定上限のページを返す。ステージングで中央値とp95を操作別に測る。
