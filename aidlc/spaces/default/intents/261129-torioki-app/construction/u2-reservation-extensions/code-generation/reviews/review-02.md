## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-02T08:17:51Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | front/src/App.tsx > reservations、refreshReservations、本人と運営の画面遷移 | 本人一覧と公演別の運営一覧が同じ配列を共有し、画面切替時に取得を待たず前の一覧を描画する。取得に失敗すると前の公演・運営画面の取り置き名と枚数が新しい公演や本人一覧に残る。 | 取得結果を本人用または対象バンド・公演にひも付け、切替時は読み込み状態を表示する。取得失敗時に前の一覧を描画しないことを画面テストで確認する。 | Resolved (reviewer) |
| R-02 | Major | front/src/App.tsx > invite と運営への招待リンクを発行 | 運営画面が失効できるのは、その画面に一時保存した最後の招待だけ。再読み込み後、別の招待を発行した後、別の運営者の画面からは未使用の招待を選択できず、24時間の有効期間中に失効する運用が成立しない。 | 対象バンドの未使用招待の識別子と有効期限を運営者が再取得し、選んだ招待を失効できるようにする。既存の秘密値を再表示せず、画面を開き直して失効できることを確認する。 | Resolved (reviewer) |
| R-03 | Minor | backend/src/api.ts > GET /api/v1/events | 応答件数は制限されるが、毎ページで全フォローと全フォロー先の公演を読み直してから絞り込む。フォローや公演が増えると固定サイズのページでも読み取りと応答時間が増える。 | データ取得にもページ単位の上限を設ける。複数のフォロー先がある場合の読み取り件数もステージングで確認できるようにする。 | Unresolved |
| R-04 | Minor | backend/src/store.ts > listActiveInvitations | 招待一覧を取得するたび、専用テーブルの全ページを強い整合性で読み、対象バンドと有効期限をフィルタする。招待以外の予約や履歴の増加も一覧の読み取り量と応答時間に影響する。 | ステージングで一覧取得の読み取り量を測る。増加が無視できなくなったら、既存招待を引き継げるバンド別の照会に切り替える。 | New |

> R-01 Reviewer note: 本人用と公演別の一覧を取得先のパスにひも付け、取得を開始すると前の結果を消す。異なる取得先の結果と未取得状態が表示対象にならないことを確認した。

> R-02 Reviewer note: バンドの運営者が招待IDと有効期限の一覧を再取得できる。APIの再生成後に別の運営者が失効でき、招待の秘密値が一覧に含まれないことを統合テストで確認した。

> R-03 Reviewer note: フォロー中の公演は応答件数を制限しているが、各ページで全フォロー先の公演を読み直す。

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| npm --prefix backend exec -- vitest run --root backend tests/u2 | PASS | DynamoDB Localを指定し、U2の23件が成功した。 |
| npm --prefix front exec -- vitest run --root front tests/u2 | PASS | 14件が成功した。 |
| npm run coverage --prefix backend | PASS | DynamoDB Localを指定し、全56件と行カバレッジ90.17%を確認した。 |
| sensor-traceability | PASS | 対応表に欠落や無効な参照は検出されなかった。 |

### Summary

申込一覧の表示範囲と、招待を画面に保持し続けなくても失効できる経路を確認した。読み取り量に関する指摘はステージングの測定対象として残る。
