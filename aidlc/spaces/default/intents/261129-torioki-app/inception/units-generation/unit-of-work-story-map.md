# ストーリーと実装単位の対応

| Story | Unit ID | Directory | 担当範囲 |
| --- | --- | --- | --- |
| US1.1 | U1; U2 | u1-reservation-core; u2-reservation-extensions | U1は公開リンクと詳細・受付表示。U2はフォロー中の公演一覧。 |
| US1.2 | U2 | u2-reservation-extensions | フォローと解除。 |
| US1.3 | U1 | u1-reservation-core | 申込入力、確認、受付と結果表示。通信断時の既存一覧を含む。 |
| US1.4 | U1; U2 | u1-reservation-core; u2-reservation-extensions | U1は本人の確認用一覧。U2は取消と枠の再受付。 |
| US2.1 | U1 | u1-reservation-core | バンド登録と管理画面の入口。 |
| US2.2 | U2 | u2-reservation-extensions | 既存バンドへの招待と複数メンバー運営。 |
| US2.3 | U1 | u1-reservation-core | 公演の登録・公開・共有。 |
| US2.4 | U1; U2 | u1-reservation-core; u2-reservation-extensions | U1はバンドの申込一覧。U2は申込修正・取消。 |

U1内ではバンドと公演を設定し、申し込みを成立させて双方の一覧で確認する。U2内ではフォローと招待、既存の申し込みに対する取消と修正を検証する。全8件を割り当てた。申込数の集計は初版に含めない。
