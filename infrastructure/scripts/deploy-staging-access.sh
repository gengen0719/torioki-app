#!/usr/bin/env bash
set -euo pipefail

: "${TORIOKI_AWS_ACCOUNT:?Set the target AWS account ID}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."

# A missing variable disables Devin. A GitHub API failure must stop the deploy.
repo=${TORIOKI_GITHUB_REPOSITORY:-gengen0719/torioki-app}
devin_org_id=$(gh variable list --repo "$repo" --json name,value \
  --jq '.[] | select(.name == "STAGING_DEVIN_ORG_ID") | .value')

npm exec -- cdk deploy ToriokiStagingCodexAccess \
  -c "stagingDevinOrgId=${devin_org_id}" "$@"
