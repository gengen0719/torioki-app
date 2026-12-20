# ローカルビルド手順

Node.js 22とnpmを用意し、`backend/`、`front/`、`infrastructure/` でロックファイルに従って依存を導入する。

```sh
npm run typecheck --prefix backend
npm run bundle --prefix backend
npm run typecheck --prefix infrastructure
npm run synth --prefix infrastructure -- --quiet
npm run build --prefix front
npm run lint --prefix front
```

U1・U2の[実装計画](../u2-reservation-extensions/code-generation/code-generation-plan.md)、[単体テスト手順](../u2-reservation-extensions/code-generation/unit-test-instructions.md)、[コード概要](../u2-reservation-extensions/code-generation/code-summary.md)を前提に検証する。
