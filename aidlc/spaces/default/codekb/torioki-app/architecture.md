# アーキテクチャ分析

## システム概要

Reactの単一画面をViteでビルドします。ブラウザーの公演一覧コンポーネントは外部のAWS API Gateway形式のURLを参照します。そこから先の処理、永続化、インフラ構成のソースはリポジトリに見当たりません。

## コンポーネント関係

```mermaid
flowchart LR
    Root[React root] --> App[App]
    App --> Header[Header]
    App --> Container[LiveCardContainer]
    Container --> Card[LiveCard]
    Container --> API[外部の公演一覧 API]
```

テキスト版: ReactのルートにAppを表示し、AppはHeaderとLiveCardContainerを配置します。LiveCardContainerは外部APIから取得した公演をLiveCardに渡します。

## Interaction Diagrams

```mermaid
sequenceDiagram
    participant Browser as ブラウザー
    participant List as LiveCardContainer
    participant API as 外部 API
    Browser->>List: 一覧を表示
    List->>API: GET /dev/live-datas
    API-->>List: JSON 応答
    List-->>Browser: 公演カードを表示
```

テキスト版: 一覧のマウント時にGETを送り、応答の `liveDatas` を状態に入れ、カードを描画します。前後の状態遷移は `api-documentation.md` を参照してください。

## 実装上の判断

取得と状態管理をコンテナに置き、カードは表示に専念しています。別環境のAPI切り替えや予約の状態管理を担う層は現時点で確認できません。
