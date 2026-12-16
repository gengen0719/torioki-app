#!/usr/bin/env bash
set -euo pipefail

: "${TORIOKI_AWS_ACCOUNT:?Set the target AWS account ID}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."

npm exec -- cdk deploy ToriokiStagingCodexAccess \
  -c "stagingDevinOrgId=${STAGING_DEVIN_ORG_ID:-}" "$@"
