## Review

**Verdict:** NOT-READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-11-29T12:32:12Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261129-torioki-app/construction/u1-reservation-core/functional-design/functional-spec.md > 操作の流れ 3 | 画面では締切日を選び、サーバーは翌日の日本時間午前0時に締め切る。共有APIの `EventInput` と `EventPatch` では任意の日時を `reservationDeadline` に渡せるため、日付の送信形式や、任意の時刻を入力されたときの扱いが決まっていない。 | 締切日と締切時刻のAPI上の表現を決め、どの層で日本時間の翌日午前0時に変換して検証するかを明記する。公演作成・編集で受理する値と、締切の直前・同時刻の結果を示す。 | New |
| R-02 | Major | aidlc/spaces/default/intents/261129-torioki-app/construction/u1-reservation-core/functional-design/functional-spec.md > 操作の流れ 4 | 公演詳細には受付可否、残り枚数、本人の申込有無に基づく理由が必要。共有APIの `GET /events/{eventId}` が返す `LiveEvent` にはいずれも存在せず、画面が締切・満枠・重複を区別して操作を無効化するための入出力が一致していない。 | 受付情報を返す操作、応答項目、閉鎖理由の値を明記し、共有APIとの対応を示す。 | New |
| R-03 | Major | aidlc/spaces/default/intents/261129-torioki-app/construction/u1-reservation-core/functional-design/functional-spec.md > 操作の流れ 5 | 申込と上限更新を同じ責任の下で確定するとあるが、共有契約には `EventManagement.changeCapacity` と `ReservationManagement.create` が独立に並び、両方が通る調整の入口が指定されていない。残り1枚の申込と直前の上限引き下げを別々に確定すると、それぞれの検査を通っても上限を超える。 | 両操作が通る調整の責任と、公演単位で検査と確定を一体にする境界を指定する。競合時に再評価する条件と、最後の1枚の申込と引き下げをどちらの順で処理しても上限を守る結果を示す。保存方式の選定は後続設計で行える。 | New |
| R-04 | Minor | aidlc/spaces/default/intents/261129-torioki-app/construction/u1-reservation-core/functional-design/rules.md > BR1.1 | 本人の申込と所属バンドの公演だけを「操作できる」という記述は、ログイン済みの参加者が所属外バンドの公開公演を共有リンクから閲覧・申込できる BR2.1、BR3.1 と範囲が重なる。 | 所属確認を運営側の更新・申込一覧に限定し、公開公演の閲覧・申込と本人の一覧に必要な権限を分けて書く。 | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| 定義・参照の照合 | エンティティ5件、業務ルール8件。参照先なし・未対応の業務ルールは0件。 | 構造の参照は一致。公演詳細の応答と締切入力の表現に上記の差分がある。 |

### Summary

締切日の翌日午前0時（日本時間）から受付を終了する方針は、確認済みの回答と一致する。実装前に、画面とAPIの入出力、締切日の変換、上限変更と申込が重なる場合の確定責任をそろえる必要がある。
