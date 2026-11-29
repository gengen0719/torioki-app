## Developer Code Scan Results

### Scan Coverage

- **Analyzed deeply**: `./`。アプリの `front/`、独自の `.github/` 設定、ルートのREADMEと独自の除外設定。ロックファイルは直下の依存の確定バージョンを照合し、バイナリー画像は形式と寸法を確認しました。
- **Skimmed only**: 該当なし。
- **Left out**: 開発基盤のインストールと作業記録、Gitメタデータ、除外設定にある依存・ビルド成果物・ローカル設定。

### Packages Found

- `front/` の `torioki` — ブラウザー向けReact・TypeScriptアプリ。

### Build System

- npm、TypeScript、Vite。`front/package.json` とロックファイル、`tsconfig*.json`、`vite.config.ts`。内部パッケージ間のビルド依存なし。

### APIs Discovered

- 公演情報の外部GET 1件。`front/src/components/LiveCardContainer.tsx`。内部のHTTPサーバーなし。

### Frameworks & Libraries

- ロックファイルの代表値はReact 19.3.1、Vite 8.3.8、TypeScript 6.0.3、Joy UI 5.0.0-beta.52。

### Test Coverage

- テストソース、関連スクリプト、カバレッジ設定の記載は見当たりません。実測なし。

### Code Quality Indicators

- ESLint設定とmain向けPRビルドあり。READMEは概要またはフロントのテンプレート説明。

### Technical Debt Signals

- 公演取得の接続先はコードに固定。取得失敗・空一覧の専用表示、取置ボタンの処理、LINE連携の実行コードが見当たりません。

## Handoff Summary

- **Intent-relevant finding**: 公演一覧の表示までが実装されています。予約処理やバンド管理の設計では、既存UIを土台に、実装が見当たらない各機能を別に扱う必要があります。
- **Risks / follow-up**: 外部APIの中身と稼働状況は未確認。実行時検証やビルドは未実施。housework-calendarは調査範囲外です。
