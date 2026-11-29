## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-11-29T12:15:30Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261129-torioki-app/inception/contract-design/contract-summary.md > C-02 画面用HTTPS API / getPublishedEvent | 公演詳細の応答には設定上限と締切はあるが、現在の受付可否や空き枚数、閲覧者の申込有無がない。画面が上限到達や申込済みを判定して送信前に操作を無効化するための情報を、この契約から取得できない。 | 公演詳細か専用の照会操作に、ログイン中の参加者向けの受付状態と操作可否を返す契約を追加する。残り枚数を使う場合は、申込者の個人情報を含まない形で返す。 | New |
| R-02 | Major | aidlc/spaces/default/intents/261129-torioki-app/inception/contract-design/contract-summary.md > C-01 ドメインService / changeCapacity | 上限変更と取り置きの書き込みを同じ公演単位で確定する方針はあるが、Serviceシグネチャからは誰が一連の操作を調整するか分からない。有効枚数の取得と上限変更を別々に呼べるため、両方のドメインが独立して変更を確定する解釈が残る。 | 上限変更の入口と同時更新の成否を決める責任者を契約に明記する。最後の枠への申込と上限引き下げが重なっても合計枚数が上限を超えないことを、後続の設計と検証に引き継ぐ。 | New |
| R-03 | Minor | aidlc/spaces/default/intents/261129-torioki-app/inception/contract-design/contract-summary.md > C-02 画面用HTTPS API / Error | 締切、上限不足、重複、固定項目への変更をすべて409の候補としているが、応答のcodeに操作別の取り決めがない。画面が不成立の理由や次の操作を安定して判断できない。 | 受付条件と上限変更で使う機械判定用のエラーコードを定め、各コードのHTTPステータスと画面での扱いを明記する。 | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| OpenAPIブロックの構造検査 | 20操作、operationIdの重複なし、未解決のスキーマ参照なし、パス変数の定義漏れなし | 静的な構造を確認した。ログイン後の動作や競合の処理は実装時の検証が必要。 |

### Summary

同一アプリ内のService連携と、LINEログインを必須とする画面用APIの境界を確認した。受付状態を返す画面用契約と、上限変更を受付と一緒に調整する責任を明確にすると、後続の設計で同時操作を検証できる。
