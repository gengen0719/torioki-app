#!/usr/bin/env bash
set -euo pipefail
export AWS_PAGER=""
export AWS_DEFAULT_REGION=ap-northeast-1
export AWS_REGION="$AWS_DEFAULT_REGION"
: "${TORIOKI_AWS_ACCOUNT:?Set the staging AWS account ID}"
: "${TORIOKI_EXECUTION_ROLE:?Set the staging CloudFormation execution role}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."

account=$(aws sts get-caller-identity --query Account --output text)
if [[ "$account" != "$TORIOKI_AWS_ACCOUNT" ]]; then
  echo 'AWS account does not match TORIOKI_AWS_ACCOUNT.' >&2
  exit 1
fi
outputs=$(aws cloudformation describe-stacks --stack-name ToriokiStaging \
  --query 'Stacks[0].Outputs' --output json | jq -e 'map({key: .OutputKey, value: .OutputValue}) | from_entries')
distribution=$(jq -r '.FrontendDistributionId' <<< "$outputs")
if [[ ! "$distribution" =~ ^[A-Z0-9]+$ ]]; then
  echo 'Missing staging CloudFront distribution ID.' >&2
  exit 1
fi

npm run synth -- --quiet --app 'node --import tsx src/app.ts' ToriokiStagingMonitoring ToriokiStagingEdgeMonitoring ToriokiStagingMonitoringAccess

# DescribeStacks returns ValidationError before the first deployment, AccessDenied before approval.
has_access() {
  local result
  if result=$(aws cloudformation describe-stacks --stack-name ToriokiStagingMonitoring 2>&1); then
    return 0
  fi
  case "$result" in
    *ValidationError*'does not exist'*) return 0 ;;
    *AccessDenied*) return 1 ;;
    *) echo "$result" >&2; exit 1 ;;
  esac
}

if ! has_access; then
  : "${TORIOKI_DEPLOY_ROLE:?}" "${GITHUB_STEP_SUMMARY:?}"
  bucket=$(jq -r '.FrontendBucket' <<< "$outputs")
  prefix=$(jq -r '.MonitoringApprovalPrefix' <<< "$outputs")
  if [[ "$bucket" != "torioki-staging-web-$account" || "$prefix" != '_monitoring-approval/' ]]; then
    echo 'Missing private monitoring approval location in ToriokiStaging.' >&2
    exit 1
  fi
  key="${prefix}$GITHUB_SHA-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT.json"
  # Pin the version returned by this exact write. A separate lookup could race another writer.
  upload=$(aws s3api put-object --bucket "$bucket" --key "$key" --if-none-match '*' \
    --body cdk.out/ToriokiStagingMonitoringAccess.template.json --output json)
  version=$(jq -er '.VersionId | select(type == "string" and length > 0 and . != "null") | @uri' <<< "$upload") || {
    echo '::error::S3 did not return a version ID. Refusing to publish a mutable approval link.'
    exit 1
  }
  template="https://$bucket.s3.ap-northeast-1.amazonaws.com/$key?versionId=$version"
  approval=$(jq -rn --arg url "$template" --arg deploy "${TORIOKI_DEPLOY_ROLE##*/}" \
    --arg execution "${TORIOKI_EXECUTION_ROLE##*/}" '
    "https://ap-northeast-1.console.aws.amazon.com/cloudformation/home?region=ap-northeast-1#/stacks/quickcreate?stackName=ToriokiStagingMonitoringAccess&templateURL=\($url|@uri)&param_DeployRoleName=\($deploy|@uri)&param_ExecutionRoleName=\($execution|@uri)"')
  # Actions unescapes %25 in workflow commands, but leaves Markdown summaries untouched.
  echo "::notice title=Approve staging monitoring IAM policies::${approval//%/%25}"
  echo "[Approve staging monitoring IAM policies in AWS]($approval)" >> "$GITHUB_STEP_SUMMARY"
  echo "Waiting up to 15 minutes for approval in account $account. After timeout rerun Reservation core."
  for attempt in {1..60}; do
    sleep 15
    if has_access; then break; fi
  done
  has_access || { echo '::error::Monitoring access has not been approved.'; exit 1; }
fi

deploy_monitoring() {
  local region=$1 stack=$2
  shift 2
  local tags
  tags=$(jq -er --arg stack "$stack" '.artifacts[$stack].properties.tags | to_entries[] | "\(.key)=\(.value)"' cdk.out/manifest.json)
  local -a deploy_tags
  mapfile -t deploy_tags <<< "$tags"
  aws cloudformation deploy --region "$region" --stack-name "$stack" \
    --role-arn "$TORIOKI_EXECUTION_ROLE" --tags "${deploy_tags[@]}" \
    --template-file "cdk.out/$stack.template.json" --no-fail-on-empty-changeset \
    --parameter-overrides "ExecutionRoleArn=$TORIOKI_EXECUTION_ROLE" "$@"
  aws cloudformation describe-stacks --region "$region" --stack-name "$stack" \
    --query 'Stacks[0].[StackStatus,Outputs]' --output json
}
deploy_monitoring ap-northeast-1 ToriokiStagingMonitoring
deploy_monitoring us-east-1 ToriokiStagingEdgeMonitoring "DistributionId=$distribution"
