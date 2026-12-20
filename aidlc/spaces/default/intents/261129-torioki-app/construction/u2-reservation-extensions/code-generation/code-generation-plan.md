# U2 実装計画

## Summary

- Builds: U2の申込一覧の表示範囲と、再読み込み後の招待失効を修正
- Touches: backend/、front/、infrastructure/、ステージングCI
- Tests: 主要コンポーネントごとに5〜8シナリオとDynamoDB・画面境界の統合検証

- [x] Step 1. backendとfrontのU2専用テスト設定を準備し、ユニット専用コマンドを実行できるようにする。
- [x] Step 2. フォローと解除、公開公演の絞り込み、安定したページングを先にテストし、認可済みAPIと画面状態を実装して通す（US1.1、US1.2）。
- [x] Step 3. 招待の24時間境界、単回利用、失効と承諾の競合、権限違反を先にテストする。秘密値のハッシュと別の招待ID、所属の原子的な追加、ログへの秘密値の非出力を実装する。画面はログイン後に同じ招待へ戻す（US2.2）。
- [x] Step 4. 既存U1の申込、本人取消、運営による枚数変更・取消、受付中の再申込、旧申込IDの再送を先にテストする。申込・一覧・枠の更新を原子的に行い、旧データを読みながら新形式へ移行する。画面に本人と運営の操作と結果を表示する（US1.4、US2.4）。
- [x] Step 5. ステージング用のHTTPS配信、LIFFのディープリンク、APIオリジン、CIの配信権限とCDKを構成テストから整える。旧版での読み取り・更新が守れないデータ変更では切り戻し前に互換性を確認する。既存の東京リージョン専用スタックで動かす設計とし、実機確認は画面とLIFFの接続後に行う。
- [x] Step 6. U2・U1の回帰、型チェック、カバレッジ、フロントのビルド、CDK synthを確認して成果と残課題を記録する。
- [x] Step 7. 別公演への切替と取得失敗の回帰テストを先に書き、取得先と表示データを対応付ける。取得結果が現在の画面と一致するときだけ表示する。
- [x] Step 8. 画面再読み込み、別の認可済み運営者、権限のないユーザーについて招待一覧と失効の回帰テストを先に書く。既存の有効招待を対象バンドの運営者だけが識別できるようにし、秘密値を一覧へ返さない。対象テストと全体回帰を再実行する。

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
