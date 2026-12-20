# コンポーネント一覧

## App
`front/src/main.tsx` が描画し、`front/src/App.tsx` がHeaderとLiveCardContainerを配置します。

## Header
`front/src/components/Header.tsx` が「Torioki」の見出しを表示します。

## LiveCardContainer
`front/src/components/LiveCardContainer.tsx` が公演一覧APIとReactフックを使ってカードを生成します。

## LiveCard
`front/src/components/LiveCard.tsx` がJoy UIで公演情報・画像・取置ボタンを描画します。

## フロントエンド設定
`front/index.html`、CSS、公開アイコン、npmとビルド・lint設定がブラウザーでの表示とビルドを支えます。

## PRビルド・依存更新
`.github/workflows/PremergeBuild.yml` と `.github/dependabot.yml` がPRビルドと更新を構成します。
