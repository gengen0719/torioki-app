# U2の論理構成

[技術スタック](../nfr-requirements/tech-stack-decisions.md)、[機能仕様](../functional-design/functional-spec.md)、[契約](../../../inception/contract-design/contract-summary.md)に基づく。既存のLINE認証とAPI入口を共用し、フォロー、招待、申込変更は各ドメインServiceに分離する。各更新の整合性は既存DynamoDBに置く。ストレージの障害時は更新の成否を断定せず、再照会できるようにする。
