#!/usr/bin/env bash
set -euo pipefail

deploy_options=()
case "$#" in
  0) ;;
  1)
    if [[ "$1" != '--revert-drift' ]]; then
      echo 'Usage: setup-staging.sh [--revert-drift]' >&2
      exit 2
    fi
    deploy_options+=(--revert-drift --force)
    ;;
  *) echo 'Usage: setup-staging.sh [--revert-drift]' >&2; exit 2 ;;
esac

export AWS_PAGER=""
export AWS_REGION=ap-northeast-1
export AWS_DEFAULT_REGION="$AWS_REGION"

: "${TORIOKI_AWS_ACCOUNT:?Set the target AWS account ID}"
: "${TORIOKI_GITHUB_REPOSITORY:?Set the GitHub repository as owner/repo}"
case "${TORIOKI_GITHUB_OIDC:-}" in
  create|existing) ;;
  *) echo 'Set TORIOKI_GITHUB_OIDC to create or existing.' >&2; exit 1 ;;
esac

actual_account=$(aws sts get-caller-identity --query Account --output text)
if [[ "$actual_account" != "$TORIOKI_AWS_ACCOUNT" ]]; then
  echo "AWS credentials are for account $actual_account, expected $TORIOKI_AWS_ACCOUNT." >&2
  exit 1
fi

if [[ -z "${TORIOKI_FRONTEND_DISTRIBUTION_ID:-}" ]]; then
  if distribution_ids_output=$(aws cloudformation describe-stack-resources --stack-name ToriokiStaging \
    --query "StackResources[?ResourceType=='AWS::CloudFront::Distribution'].PhysicalResourceId" --output text 2>&1); then
    distribution_ids=()
    read -r -a distribution_ids <<< "$distribution_ids_output"
    if (( ${#distribution_ids[@]} == 1 )) && [[ "${distribution_ids[0]}" == 'None' ]]; then
      distribution_ids=()
    fi
    if (( ${#distribution_ids[@]} == 1 )); then
      export TORIOKI_FRONTEND_DISTRIBUTION_ID="${distribution_ids[0]}"
    elif (( ${#distribution_ids[@]} > 1 )); then
      echo 'ToriokiStaging has multiple CloudFront distributions; set TORIOKI_FRONTEND_DISTRIBUTION_ID explicitly.' >&2
      exit 1
    fi
  elif [[ "$distribution_ids_output" != *'does not exist'* ]]; then
    echo "$distribution_ids_output" >&2
    exit 1
  fi
fi
if [[ -n "${TORIOKI_FRONTEND_DISTRIBUTION_ID:-}" ]]; then
  echo "CloudFront operations are scoped to distribution $TORIOKI_FRONTEND_DISTRIBUTION_ID."
else
  echo 'CloudFront distribution is not known yet; initial creation permissions are enabled.'
fi

cd "$(dirname "${BASH_SOURCE[0]}")/.."
setup_dir=$(mktemp -d)
trap 'rm -rf -- "$setup_dir"' EXIT
outputs_file="$setup_dir/outputs.json"
npm exec -- cdk deploy ToriokiStagingFoundation \
  --require-approval never --outputs-file "$outputs_file" "${deploy_options[@]}"

parameter=/torioki/staging/session-key
if parameter_type=$(aws ssm get-parameter --name "$parameter" --query Parameter.Type --output text 2>&1); then
  if [[ "$parameter_type" != "SecureString" ]]; then
    echo "$parameter must be a SecureString." >&2
    exit 1
  fi
elif [[ "$parameter_type" == *'(ParameterNotFound)'* ]]; then
  # Use a private temporary file so the CLI can read the JSON from a regular file.
  parameter_file="$setup_dir/session-key.json"
  node --input-type=module -e '
    import { randomBytes } from "node:crypto";
    process.stdout.write(JSON.stringify({
      Name: process.argv[1], Type: "SecureString", Value: randomBytes(32).toString("base64url"),
      Overwrite: false,
    }));
  ' "$parameter" > "$parameter_file"
  aws ssm put-parameter --cli-input-json "file://$parameter_file" --output json
else
  echo "$parameter_type" >&2
  exit 1
fi

node --input-type=module -e '
  import { readFileSync } from "node:fs";
  const { ToriokiStagingFoundation: outputs } = JSON.parse(readFileSync(process.argv[1], "utf8"));
  console.table(outputs);
' "$outputs_file"
