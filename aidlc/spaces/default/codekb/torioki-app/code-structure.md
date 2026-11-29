# コード構成

| パス | 種別と役割 |
| --- | --- |
| `front/index.html`、`front/src/main.tsx` | HTMLとReactの起動。日本語指定、Interの外部CSS、StrictMode |
| `front/src/App.tsx` | ヘッダー、メインの公演一覧、フッターの組み立て |
| `front/src/components/Header.tsx` | タイトル表示 |
| `front/src/components/LiveCardContainer.tsx` | 取得、応答の型定義、状態管理、カード一覧 |
| `front/src/components/LiveCard.tsx` | 表示用プロパティ型とJoy UIのカード |
| `front/src/index.css`、`front/src/App.css` | ベース、カード一覧グリッド、画面ルートとテンプレート由来スタイル |
| `front/src/vite-env.d.ts` | Viteの型参照 |
| `front/public/fu-ca.png` | HTMLから参照するアイコン |
| `front/package.json`、`front/package-lock.json`、`front/vite.config.ts`、`front/tsconfig*.json`、`front/eslint.config.js` | ビルド、依存、型検査、lint |
| `.github/workflows/PremergeBuild.yml`、`.github/dependabot.yml` | PRビルドと依存更新 |
| `README.md`、`front/README.md`、`.gitignore` | リポジトリ名、フロントのテンプレート説明、除外設定 |

アプリソースの内部参照は `main → App → Header / LiveCardContainer → LiveCard` です。この範囲で循環参照は確認できません。
