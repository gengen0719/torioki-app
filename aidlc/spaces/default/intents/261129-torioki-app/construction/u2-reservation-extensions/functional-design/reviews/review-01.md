## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-02T07:32:26Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261129-torioki-app/construction/u2-reservation-extensions/functional-design/functional-spec.md > 運営招待 | 発行した招待を失効できるとあるが、C-02の招待APIは発行と承諾のみを定義している。運営画面が何を指定して失効させるかと、承諾と失効が競合した場合に画面が受け取る結果が決まっていない。 | 管理側に返す招待識別子、失効のAPI、承諾・失効が同時に起きたときの成功・拒否条件を記録する。 | New |
| R-02 | Major | aidlc/spaces/default/intents/261129-torioki-app/construction/u2-reservation-extensions/functional-design/functional-spec.md > 本人取消・運営修正と取消 | 同一参加者・公演で有効な申込は1件までだが、取消後に本人が同じ公演に再申込する場合と、再申込後に旧申込の取消が届いた場合の動作が決まっていない。旧履歴と有効申込の扱いが実装間で分かれる。 | 受付中の再申込可否、旧申込と新申込の識別方法、および旧申込への取消再送が現在の申込と枚数を変えないことを明記する。 | New |
| R-03 | Minor | aidlc/spaces/default/intents/261129-torioki-app/construction/u2-reservation-extensions/functional-design/entities.md > 参加者の保存項目 | 機能仕様はLINEユーザーIDとLINE表示名の保存を示すが、エンティティ側に保存する属性や取得・更新時点がない。 | 参加者への追加属性と登録・更新を行う認証経路を定義し、取得できない場合の扱いと、画面用APIへ返さないことを記録する。 | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| sensor-traceability | PASS | 受け入れ条件と詳細ルールの対応表に欠落や無効な参照は検出されなかった。 |

### Summary

フォロー、24時間の単回招待、本人取消と運営者による枚数修正の基本経路を確認した。招待失効のAPIと、取消後の再申込を含む状態遷移を明記すると、画面とバックエンドで同じ挙動を検証できる。
