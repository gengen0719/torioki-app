#!/usr/bin/env bash
set -euo pipefail

: "${TORIOKI_AWS_ACCOUNT:?Set the staging AWS account ID}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
stack=ToriokiStagingCodexAccess
role="arn:aws:iam::$TORIOKI_AWS_ACCOUNT:role/torioki-staging-access-execution"

if ! mode=$(aws cloudformation describe-stacks --stack-name "$stack" \
  --query "Stacks[0].Parameters[?ParameterKey=='DevinOidcProviderMode'].ParameterValue | [0]" --output text 2>&1); then
  if [[ "$mode" == *ValidationError*'does not exist'* ]]; then
    if [[ -z "${DEVIN_ORG_ID:-}" ]]; then
      exit 0
    fi
    echo '::error::Create ToriokiStagingCodexAccess with deploy-staging-access.sh before running this workflow.'
  else
    printf '%s\n' "$mode" >&2
  fi
  exit 1
fi
case "$mode" in
  None|existing) ;;
  *) echo '::warning::Skipping the Devin trust update because ToriokiStagingCodexAccess does not use the shared Devin OIDC provider.'; exit 0 ;;
esac

npm run synth -- --quiet "$stack" -c "stagingDevinOrgId=${DEVIN_ORG_ID:-}"
stack_tags=$(jq -er --arg stack "$stack" '.artifacts[$stack].properties.tags | to_entries[] | "\(.key)=\(.value)"' cdk.out/manifest.json)
mapfile -t deploy_tags <<< "$stack_tags"
parameters=()
if [[ -n "${DEVIN_ORG_ID:-}" ]]; then
  parameters+=(--parameter-overrides DevinOidcProviderMode=existing)
fi
if aws cloudformation deploy --stack-name "$stack" \
  --template-file "cdk.out/$stack.template.json" --tags "${deploy_tags[@]}" \
  --capabilities CAPABILITY_NAMED_IAM --role-arn "$role" \
  --no-fail-on-empty-changeset "${parameters[@]}"; then
  exit 0
else
  status=$?
fi
aws cloudformation describe-stack-events --stack-name "$stack" \
  --query "StackEvents[?ends_with(ResourceStatus, '_FAILED')].[Timestamp,LogicalResourceId,ResourceStatus,ResourceStatusReason] | [:15]" \
  --output table || echo '::warning::Could not retrieve staging OIDC stack events.'
exit "$status"
