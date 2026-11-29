# 依存関係

- リポジトリ内のnpmパッケージは `front/` の `torioki`。内部の別パッケージの参照は見当たりません。
- React・React DOMは起動と状態管理、Joy UIはカード描画に利用されます。Emotionはパッケージに宣言されています。
- `liff` と `line` はマニフェストにありますがアプリソースにimportが見当たりません。Tailwind CSSは宣言されていますが、ViteまたはCSSでの設定は確認できません。`Header.tsx` にはユーティリティクラス風の指定があります。
- ブラウザーは公演一覧API、公演データの画像URL、Google FontsのCSSを参照します。
- TypeScript、Vite Reactプラグイン、ESLintと関連プラグインが開発時の依存です。バージョンは `technology-stack.md` を参照してください。
