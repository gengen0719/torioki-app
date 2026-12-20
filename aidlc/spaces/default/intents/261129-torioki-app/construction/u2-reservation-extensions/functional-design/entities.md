# U2のエンティティ

```yaml
entities:
  - name: BandFollow
    description: 参加者がフォロー中のバンド
    attributes:
      participantId: {type: identifier, required: true, references: Participant}
      bandId: {type: identifier, required: true, references: Band}
    constraints: [participantId と bandId の組が一意]
    relationships: [Participant と Band の多対多]
  - name: BandInvitation
    description: 既存バンドへの単回招待
    attributes:
      tokenDigest: {type: opaque_digest, required: true, unique: true}
      bandId: {type: identifier, required: true, references: Band}
      issuedBy: {type: identifier, required: true, references: Participant}
      expiresAt: {type: timestamp, required: true}
      state: {type: enum, required: true, allowed: [issued, used, revoked], default: issued}
      redeemedBy: {type: identifier, required: false, references: Participant}
    constraints: [issued かつ有効期限前のみ利用可能]
    relationships: [Band から BandInvitation は一対多]
```

既存の参加者・所属・公演・申込を使用する。申込は成立から取消へ遷移し、履歴には本人が入力した取り置き名を保持する。
