# Team-Level Rules

> This team's affirmed practices and corrections. Loaded after `org.md` as
> strict-additive guidance; contradictions with broader policy are rejected.
> Populated by the practices-discovery affirmation gate. Edit at the gate,
> not directly.

## Way of Working

- 短期間の作業ブランチで変更し、CI通過後に変更をまとめて `main` へ取り込む。

## Walking Skeleton

- 最初に、公演登録、参加者の申し込み、バンドによる申し込みの確認までを最小構成でつなぎ、一連の動作を確かめる。

## Testing Posture

- **Methodology**: bdd
- **Ordering**: ユーザー体験ごとに期待する振る舞いをBDDのテストとして先に書き、そのテストが通るように実装する。
- **Methodology evidence**: 開発の進め方に関するQ3の回答。
- MVPの既定基準として、行カバレッジ80%以上を適用し、取り込み前にCIでテストを実行する。

## Guard Policy

<!-- Affirmed by the team. Mode: strict, relaxed, or off. Strict here holds for every intent, whatever one person asks in chat; relaxed or off here applies to every intent whose policy came from its scope, unless project.md or the person sets another; changing this line changes it. A section under the retired Change Control heading, written by an earlier release, is still read. -->

## Deployment

- `main` への取り込み後にステージングへ自動反映し、本番は手動承認後に反映する。

## Code Style

- 採用する言語の標準的な整形・静的チェックツールを設定し、CIで検証する。
## Forbidden

<!-- Team-specific forbidden patterns -->

## Mandated

<!-- Team-specific mandates -->

## Corrections

<!-- Self-learning loop appends here. -->
