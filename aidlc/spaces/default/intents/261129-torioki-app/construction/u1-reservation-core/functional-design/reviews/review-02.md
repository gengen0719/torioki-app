## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-11-29T12:33:49Z
**Iteration:** 2
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261129-torioki-app/construction/u1-reservation-core/functional-design/functional-spec.md > 操作の流れ 3 | 画面では締切日を選び、サーバーは翌日の日本時間午前0時に締め切る。共有APIの `EventInput` と `EventPatch` では任意の日時を `reservationDeadline` に渡せるため、日付の送信形式や、任意の時刻を入力されたときの扱いが決まっていない。 | 締切日と締切時刻のAPI上の表現を決め、どの層で日本時間の翌日午前0時に変換して検証するかを明記する。公演作成・編集で受理する値と、締切の直前・同時刻の結果を示す。 | Resolved (reviewer) |
| R-02 | Major | aidlc/spaces/default/intents/261129-torioki-app/construction/u1-reservation-core/functional-design/functional-spec.md > 操作の流れ 4 | 公演詳細には受付可否、残り枚数、本人の申込有無に基づく理由が必要。共有APIの `GET /events/{eventId}` が返す `LiveEvent` にはいずれも存在せず、画面が締切・満枠・重複を区別して操作を無効化するための入出力が一致していない。 | 受付情報を返す操作、応答項目、閉鎖理由の値を明記し、共有APIとの対応を示す。 | Resolved (reviewer) |
| R-03 | Major | aidlc/spaces/default/intents/261129-torioki-app/construction/u1-reservation-core/functional-design/functional-spec.md > 操作の流れ 5 | 申込と上限更新を同じ責任の下で確定するとあるが、共有契約には `EventManagement.changeCapacity` と `ReservationManagement.create` が独立に並び、両方が通る調整の入口が指定されていない。残り1枚の申込と直前の上限引き下げを別々に確定すると、それぞれの検査を通っても上限を超える。 | 両操作が通る調整の責任と、公演単位で検査と確定を一体にする境界を指定する。競合時に再評価する条件と、最後の1枚の申込と引き下げをどちらの順で処理しても上限を守る結果を示す。保存方式の選定は後続設計で行える。 | Resolved (reviewer) |
| R-04 | Minor | aidlc/spaces/default/intents/261129-torioki-app/construction/u1-reservation-core/functional-design/rules.md > BR1.1 | 本人の申込と所属バンドの公演だけを「操作できる」という記述は、ログイン済みの参加者が所属外バンドの公開公演を共有リンクから閲覧・申込できる BR2.1、BR3.1 と範囲が重なる。 | 所属確認を運営側の更新・申込一覧に限定し、公開公演の閲覧・申込と本人の一覧に必要な権限を分けて書く。 | Unresolved |

> R-01 Reviewer note: U1では日時入力を日付だけの `reservationDeadlineDate` に置き換え、サーバーが翌日の日本時間午前0時に変換する。境界の直前と同時刻の扱いも明記された。

> R-02 Reviewer note: 公演詳細APIで受付可否、残り枚数、本人の申込有無、不可理由を返す。別の参加者の申込情報は返さない。

> R-03 Reviewer note: 上限変更と申込受付が共通のアプリケーションServiceを通り、公演単位で検査と書き込みを一体にして確定する。競合時は条件を再評価し、不成立なら更新を残さず409を返す。

> R-04 Reviewer note: 機能仕様では公開公演の閲覧・申込と所属バンドの運営権限を区別している。業務ルールのBR1.1には、所属するバンドの公演・申込だけを操作できるという記述が残る。ルールの定義と一覧を機能仕様にそろえる。

### Summary

締切、受付状態と同時更新に関する差分は解消した。公開公演への参加者の権限について、業務ルールの文言に不一致が1件残る。
