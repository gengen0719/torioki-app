# コンポーネント一覧

```yaml
components:
  - name: AccountManagement
    summary: "LINE認証と参加者の識別"
    behaviour: "LINEの認証結果を検証し、LINEアカウントに対応する参加者を一意に解決する。"
    responsibilities:
      - "参加者の識別"
      - "LINEとの認証連携"
    depends_on: []
    dependents:
      - component: BandManagement
        interaction: "参加者の識別"
      - component: ReservationManagement
        interaction: "申込者の本人を識別"
      - component: LineExperience
        interaction: "現在の参加者を識別"
    external_dependencies:
      - name: LINE
        kind: third-party-api
        purpose: "参加者の認証"
    entities:
      - name: Participant
        identifier: participantId
        attributes: [participantId, lineSubject]
  - name: BandManagement
    summary: "バンドと所属・フォローの管理"
    behaviour: "設定からの新規登録、既存バンドへの招待、運営権限の判定、および参加者本人によるフォローと解除を扱う。"
    responsibilities:
      - "バンド登録"
      - "所属と招待"
      - "フォロー"
    depends_on:
      - component: AccountManagement
        interaction: "参加者の識別"
        style: sync
    dependents:
      - component: EventManagement
        interaction: "運営権限とフォロー中のバンドを照会"
      - component: ReservationManagement
        interaction: "対象バンドの運営権限を確認"
      - component: LineExperience
        interaction: "登録・招待・フォローと管理先の取得"
    entities:
      - name: Band
        identifier: bandId
        attributes: [bandId, displayName]
      - name: BandMembership
        identifier: membershipId
        attributes: [membershipId, bandId, participantId]
        references:
          - entity: Participant
            owned_by: AccountManagement
            relationship: "運営メンバーの本人"
      - name: BandInvitation
        identifier: invitationId
        attributes: [invitationId, bandId, inviterParticipantId, invitationState]
        references:
          - entity: Participant
            owned_by: AccountManagement
            relationship: "招待を発行した人"
      - name: BandFollow
        identifier: followId
        attributes: [followId, bandId, participantId]
        references:
          - entity: Participant
            owned_by: AccountManagement
            relationship: "フォローする本人"
  - name: EventManagement
    summary: "公演情報の公開と受付条件の管理"
    behaviour: "所属を確認して公演を登録・公開する。公開後は上限枚数を固定し、公開済み公演の共有リンクを提供する。公開情報の検索ではフォロー中のバンドを照会する。"
    responsibilities:
      - "公演の登録・公開"
      - "受付条件"
      - "公開公演の閲覧と共有"
    depends_on:
      - component: BandManagement
        interaction: "運営権限とフォロー中のバンドを照会"
        style: sync
    dependents:
      - component: ReservationManagement
        interaction: "公演の公開状態・上限・締切を照会"
      - component: LineExperience
        interaction: "公演の閲覧・公開・共有"
    entities:
      - name: LiveEvent
        identifier: eventId
        attributes: [eventId, bandId, title, eventAt, venue, capacity, reservationDeadline, publicationState]
        references:
          - entity: Band
            owned_by: BandManagement
            relationship: "公演を運営するバンド"
  - name: ReservationManagement
    summary: "取り置きの受付・変更と確保枚数の管理"
    behaviour: "最新の受付条件を照会し、成立枚数と重複をまとめて検証して受付・取消・修正を確定する。参加者本人と該当バンドの運営メンバーだけが申込情報にアクセスできる。"
    responsibilities:
      - "取り置きの成立と確認"
      - "取消・修正"
      - "確保枚数と重複防止"
    depends_on:
      - component: EventManagement
        interaction: "公演の公開状態・上限・締切を照会"
        style: sync
      - component: AccountManagement
        interaction: "申込者の本人を識別"
        style: sync
      - component: BandManagement
        interaction: "対象バンドの運営権限を確認"
        style: sync
    dependents:
      - component: LineExperience
        interaction: "受付状況と申込・管理操作"
    entities:
      - name: Reservation
        identifier: reservationId
        attributes: [reservationId, eventId, participantId, reservationName, quantity, reservationState]
        references:
          - entity: LiveEvent
            owned_by: EventManagement
            relationship: "申し込み対象の公演"
          - entity: Participant
            owned_by: AccountManagement
            relationship: "申し込んだ本人"
  - name: LineExperience
    summary: "LINEから使う参加者画面とバンド運営画面"
    behaviour: "管理できるバンドがある場合に公演管理を表示する。判明している受付不可は理由とともに示し、申込操作を無効にする。通信断で結果が不明な場合は既存の取置き一覧から確認できる。"
    responsibilities:
      - "参加者向けの閲覧・申込画面"
      - "バンド運営画面"
      - "結果・エラー表示"
    depends_on:
      - component: AccountManagement
        interaction: "現在の参加者を識別"
        style: sync
      - component: BandManagement
        interaction: "登録・招待・フォローと管理先の取得"
        style: sync
      - component: EventManagement
        interaction: "公演の閲覧・公開・共有"
        style: sync
      - component: ReservationManagement
        interaction: "受付状況と申込・管理操作"
        style: sync
    dependents: []
    entities: []
```

## Component Diagram

```mermaid
flowchart TD
  AccountManagement["AccountManagement"]
  BandManagement["BandManagement"]
  EventManagement["EventManagement"]
  ReservationManagement["ReservationManagement"]
  LineExperience["LineExperience"]
  BandManagement -->|"参加者の識別"| AccountManagement
  EventManagement -->|"運営権限とフォロー中のバンドを照会"| BandManagement
  ReservationManagement -->|"公演の公開状態・上限・締切を照会"| EventManagement
  ReservationManagement -->|"申込者の本人を識別"| AccountManagement
  ReservationManagement -->|"対象バンドの運営権限を確認"| BandManagement
  LineExperience -->|"現在の参加者を識別"| AccountManagement
  LineExperience -->|"登録・招待・フォローと管理先の取得"| BandManagement
  LineExperience -->|"公演の閲覧・公開・共有"| EventManagement
  LineExperience -->|"受付状況と申込・管理操作"| ReservationManagement
```

矢印は呼び出し元から呼び出し先。BandManagement は AccountManagement を呼び出す。EventManagement は BandManagement を呼び出す。ReservationManagement は EventManagement、AccountManagement、BandManagement を呼び出す。LineExperience は AccountManagement、BandManagement、EventManagement、ReservationManagement を呼び出す。

## Component Summary

| Component | Purpose | Depends On | Dependents | Entities Owned |
| --- | --- | --- | --- | --- |
| AccountManagement | LINE認証と参加者の識別 | ― | BandManagement、ReservationManagement、LineExperience | Participant |
| BandManagement | バンドと所属・フォローの管理 | AccountManagement | EventManagement、ReservationManagement、LineExperience | Band、BandMembership、BandInvitation、BandFollow |
| EventManagement | 公演情報の公開と受付条件の管理 | BandManagement | ReservationManagement、LineExperience | LiveEvent |
| ReservationManagement | 取り置きの受付・変更と確保枚数の管理 | EventManagement、AccountManagement、BandManagement | LineExperience | Reservation |
| LineExperience | LINEから使う参加者画面とバンド運営画面 | AccountManagement、BandManagement、EventManagement、ReservationManagement | ― | ― |

## Entity Ownership

| Entity | Owning Component | Identifier | Attributes | References |
| --- | --- | --- | --- | --- |
| Participant | AccountManagement | participantId | participantId、lineSubject | ― |
| Band | BandManagement | bandId | bandId、displayName | ― |
| BandMembership | BandManagement | membershipId | membershipId、bandId、participantId | Participant |
| BandInvitation | BandManagement | invitationId | invitationId、bandId、inviterParticipantId、invitationState | Participant |
| BandFollow | BandManagement | followId | followId、bandId、participantId | Participant |
| LiveEvent | EventManagement | eventId | eventId、bandId、title、eventAt、venue、capacity、reservationDeadline、publicationState | Band |
| Reservation | ReservationManagement | reservationId | reservationId、eventId、participantId、reservationName、quantity、reservationState | LiveEvent、Participant |

## External Dependencies

| Component | Dependency | Kind | Purpose |
| --- | --- | --- | --- |
| AccountManagement | LINE | third-party-api | 参加者の認証 |

## Rationale

| コンポーネント | 責任を分けた理由 |
| --- | --- |
| AccountManagement | 参加者の身元を、バンドの所属や申し込みの履歴から独立して解決する。 |
| BandManagement | バンドの運営権限とフォローを同じバンド情報に結び付ける。 |
| EventManagement | 公演の公開状態と受付条件を一か所で管理する。 |
| ReservationManagement | 枚数と二重申込の制約を保ちながら、申込状態を更新する。 |
| LineExperience | 画面遷移と状態表示をまとめ、権限と受付条件の最終判定は各管理機能に委ねる。 |

公演と取り置きを一つにまとめる案は採用しなかった。参加者の識別とバンドへの所属を同じ機能にまとめる案も採用しなかった。詳細は [設計判断](decisions.md) を参照。

- [要件](../requirements-analysis/requirements.md)と[ストーリー](../user-stories/stories.md)を設計の根拠とする。初版に申込数の集計機能は含めない。
- [開発の進め方](../practices-discovery/team-practices.md)に沿って、公演登録から申し込みと運営側の確認までを最初につなぎ、利用者の操作ごとにBDDで検証する。
