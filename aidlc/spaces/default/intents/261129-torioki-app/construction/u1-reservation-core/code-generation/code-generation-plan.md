# U1 実装計画

## Summary

- Builds: LINE認証、公演の登録・公開、取り置き受付と本人・運営一覧、ステージング用AWSスタック
- Touches: 新規 backend/、infrastructure/、CIワークフロー
- Tests: 認証・公演・申込・AWS構成の4群で各5〜8件と主要な境界の統合テスト

- [x] Step 1. TypeScript、Vitest、カバレッジ測定を設定し、U1のテストコマンドを実行可能にする。
- [x] Step 2. LINE認証、期限切れ、運営権限違反のシナリオを先に書き、API契約に沿ったセッション確立と認可を実装して通す（US1.1、US2.1）。
- [x] Step 3. 公演の登録・公開、未公開公演の非表示、締切日の翌日午前0時の境界を書いてから、ドメインService、API、DynamoDBアクセスを実装して通す（US1.3、US2.1）。
- [x] Step 4. 最後の枠、申込と上限変更の競合、重複送信、確定直後の応答断をシナリオ化する。公開状態・締切・上限を確定処理で判定し、条件付きトランザクションと本人・運営一覧を実装して通す（US1.4、US2.3、US2.4）。
- [x] Step 5. CDKの構成テストを先に追加し、東京の専用スタック、専用のデプロイ／CloudFormation実行権限、PIIを除いた監視、バックアップなしのDynamoDBを実装し、synthで検証する。CIはステージング反映と動作確認を直列化する。
- [x] Step 6. 全シナリオ、型チェック、カバレッジ、CDK synthを再実行し、実行方法とステージングの前提を記録する。

## Testing Contract

```json
{
  "version": 1,
  "methodology": "bdd",
  "source": "team",
  "ordering": "ユーザー体験ごとに期待する振る舞いをBDDのテストとして先に書き、そのテストが通るように実装する。",
  "scope": "mvp",
  "test_strategy": "standard",
  "project_type": "greenfield",
  "applicable_notes": [
    {
      "layer": "org",
      "text": "We treat tests as a first-class deliverable in every Bolt. The specific\nmethodology (TDD, BDD, ATDD, or classic test-after) is affirmed at\npractices-discovery and recorded in `team.md` under this heading with explicit\n`Methodology` and `Ordering` fields; Code Generation resolves those fields\nindependently from coverage, tooling, and scope notes.\n\nWhen no posture has been affirmed, our default per scope is:\n- **Methodology**: test-after\n- **Ordering**: implement each applicable testable layer, then write and run\n  that layer's tests.\n- `mvp`, `enterprise`, `feature`, `infra`, `classic` add an 80% line-coverage\n  floor and CI execution before merge.\n- `bugfix`, `security-patch` add a targeted regression for the specific\n  bug/vulnerability and require the existing suite to remain green.\n- `express` uses the Minimal strategy: requirement-driven unit tests (one per\n  requirement, with a happy-path floor per component); existing tests remain\n  green.\n- `poc`, `refactor`, `workshop` add no extra new-test floor and require the\n  existing suite to remain green.\n\nThe active `Test Strategy` still applies in every scope and determines test\nvolume/types. Scope floors are additive; they never reduce or replace the\nselected strategy.\n\nBuild and Test verifies defined coverage floors and affirmed quality targets;\nthey may not be weakened to make a step pass.\n\nAffirm a stricter posture in `team.md` if the team commits to one."
    },
    {
      "layer": "team",
      "text": "- **Methodology**: bdd\n- **Ordering**: ユーザー体験ごとに期待する振る舞いをBDDのテストとして先に書き、そのテストが通るように実装する。\n- **Methodology evidence**: 開発の進め方に関するQ3の回答。\n- MVPの既定基準として、行カバレッジ80%以上を適用し、取り込み前にCIでテストを実行する。"
    }
  ],
  "obligations": {
    "strategy": "standard",
    "strategy_volume": [
      "Five to eight tests per component.",
      "Unit tests plus integration tests for key boundaries.",
      "Add E2E, performance, or security tests when requirements demand them."
    ],
    "scope_floor": [
      "Meet an 80% line-coverage floor.",
      "Run the selected tests in CI before merge."
    ],
    "combination_rule": "Apply every selected-strategy obligation and every scope-floor obligation; neither replaces the other, and a targeted scope regression may add the narrowest necessary test type beyond the strategy default."
  },
  "plan_profile": {
    "methodology": "bdd",
    "runner_step": "Bootstrap the minimal test runner/configuration and record the exact unit-scoped command.",
    "runner_ready_before_first_test": true,
    "testable_layers": [
      "Data model / database behavior",
      "Repository / data access",
      "Business logic",
      "API / endpoint",
      "Frontend behavior"
    ],
    "steps": [
      "Project structure and production configuration skeleton.",
      "Bootstrap the minimal test runner/configuration and record the exact unit-scoped command.",
      "Behavior scenarios - define executable examples for the observable feature slice before implementation.",
      "Feature slice - implement the required data, repository, business, API, and frontend layers.",
      "Behavior scenarios - run the scenarios until they pass.",
      "Feature slice - refactor while the scenarios stay green.",
      "Environment/build configuration.",
      "Documentation and traceability."
    ]
  },
  "input_sha256": "sha256:17f6048be33bb575c41f9eddacfa4a3e1ca35d681665add81f2bbb3d212b02b2",
  "contract_sha256": "sha256:4cecb8ba07a3a5b8077e44a071c907bcd772071e298590c7e386519caff57509"
}
```
