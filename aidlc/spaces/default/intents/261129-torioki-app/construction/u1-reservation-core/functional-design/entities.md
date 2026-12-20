# U1のエンティティ

```yaml
{
  "entities": [
    {
      "name": "Participant",
      "description": "LINEで認証される参加者",
      "identifier": "participantId",
      "attributes": [
        {
          "name": "participantId",
          "type": "identifier",
          "required": true,
          "unique": true
        },
        {
          "name": "lineSubject",
          "type": "text",
          "required": true,
          "unique": true
        }
      ],
      "constraints": [],
      "relationships": []
    },
    {
      "name": "Band",
      "description": "公演を管理するバンド",
      "identifier": "bandId",
      "attributes": [
        {
          "name": "bandId",
          "type": "identifier",
          "required": true,
          "unique": true
        },
        {
          "name": "displayName",
          "type": "text",
          "required": true,
          "unique": false
        }
      ],
      "constraints": [],
      "relationships": []
    },
    {
      "name": "BandMembership",
      "description": "参加者のバンド運営権限",
      "identifier": "membershipId",
      "attributes": [
        {
          "name": "membershipId",
          "type": "identifier",
          "required": true,
          "unique": true
        },
        {
          "name": "bandId",
          "type": "identifier",
          "required": true,
          "unique": false,
          "references": "Band"
        },
        {
          "name": "participantId",
          "type": "identifier",
          "required": true,
          "unique": false,
          "references": "Participant"
        }
      ],
      "constraints": [
        "bandIdとparticipantIdの組は一意"
      ],
      "relationships": [
        {
          "attribute": "bandId",
          "target": "Band",
          "cardinality": "many-to-one",
          "direction": "outbound"
        },
        {
          "attribute": "participantId",
          "target": "Participant",
          "cardinality": "many-to-one",
          "direction": "outbound"
        }
      ]
    },
    {
      "name": "LiveEvent",
      "description": "公演情報と受付条件",
      "identifier": "eventId",
      "attributes": [
        {
          "name": "eventId",
          "type": "identifier",
          "required": true,
          "unique": true
        },
        {
          "name": "bandId",
          "type": "identifier",
          "required": true,
          "unique": false,
          "references": "Band"
        },
        {
          "name": "title",
          "type": "text",
          "required": true,
          "unique": false
        },
        {
          "name": "venue",
          "type": "text",
          "required": true,
          "unique": false
        },
        {
          "name": "eventAt",
          "type": "instant",
          "required": true,
          "unique": false
        },
        {
          "name": "deadlineDate",
          "type": "date",
          "required": true,
          "unique": false
        },
        {
          "name": "capacity",
          "type": "positive integer",
          "required": true,
          "unique": false
        },
        {
          "name": "publicationState",
          "type": "draft or published",
          "required": true,
          "unique": false
        },
        {
          "name": "revision",
          "type": "integer",
          "required": true,
          "unique": false
        }
      ],
      "constraints": [
        "capacityは1以上。公開後は締切日と公開状態が固定",
        "上限変更は有効枚数以上"
      ],
      "relationships": [
        {
          "attribute": "bandId",
          "target": "Band",
          "cardinality": "many-to-one",
          "direction": "outbound"
        }
      ]
    },
    {
      "name": "Reservation",
      "description": "成立した取り置き",
      "identifier": "reservationId",
      "attributes": [
        {
          "name": "reservationId",
          "type": "identifier",
          "required": true,
          "unique": true
        },
        {
          "name": "eventId",
          "type": "identifier",
          "required": true,
          "unique": false,
          "references": "LiveEvent"
        },
        {
          "name": "participantId",
          "type": "identifier",
          "required": true,
          "unique": false,
          "references": "Participant"
        },
        {
          "name": "reservationName",
          "type": "text",
          "required": true,
          "unique": false
        },
        {
          "name": "quantity",
          "type": "positive integer",
          "required": true,
          "unique": false
        },
        {
          "name": "reservationState",
          "type": "active or cancelled",
          "required": true,
          "unique": false
        }
      ],
      "constraints": [
        "quantityは1以上",
        "participantIdとeventIdの組に有効な申し込みは1件以下"
      ],
      "relationships": [
        {
          "attribute": "eventId",
          "target": "LiveEvent",
          "cardinality": "many-to-one",
          "direction": "outbound"
        },
        {
          "attribute": "participantId",
          "target": "Participant",
          "cardinality": "many-to-one",
          "direction": "outbound"
        }
      ]
    }
  ]
}
```

参加者はLINEアカウントと一対一で対応する。所属で参加者とバンドを結び、公演はバンド、取り置きは公演と参加者に属する。

[要件](../../../inception/requirements-analysis/requirements.md) · [コンポーネント](../../../inception/domain-design/components.md)
