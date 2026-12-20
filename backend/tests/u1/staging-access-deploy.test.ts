import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { renderFoundation } from '../../../infrastructure/src/foundation.js';

const account = '123456789012';

function update(id: string, mode: string, deployStatus = 0, eventsStatus = 0) {
  const script = fileURLToPath(new URL('../../../infrastructure/scripts/update-staging-access.sh', import.meta.url));
  return spawnSync('bash', ['-c', `
    aws() {
      if [[ "$2" == describe-stacks ]]; then
        if [[ "$MODE" == missing ]]; then
          echo 'ValidationError: Stack does not exist' >&2
          return 1
        fi
        echo "$MODE"
      else
        printf 'aws %s\\n' "$*"
        case "$2" in
          deploy) return "$DEPLOY_STATUS" ;;
          describe-stack-events) return "$EVENTS_STATUS" ;;
        esac
      fi
    }
    npm() { printf 'npm %s\\n' "$*"; }
    jq() { echo 'application=gengen0719:torioki-app'; }
    source "$1"
  `, 'access-test', script], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, TORIOKI_AWS_ACCOUNT: account, DEVIN_ORG_ID: id, MODE: mode,
      DEPLOY_STATUS: String(deployStatus), EVENTS_STATUS: String(eventsStatus) },
  });
}

it('updates the existing stack with shared Devin OIDC while retaining Codex parameters', () => {
  const result = update('org-example', 'None');
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('npm run synth -- --quiet ToriokiStagingCodexAccess -c stagingDevinOrgId=org-example');
  expect(result.stdout).toContain('aws cloudformation deploy --stack-name ToriokiStagingCodexAccess');
  expect(result.stdout).toContain('--role-arn arn:aws:iam::123456789012:role/torioki-staging-access-execution');
  expect(result.stdout).toContain('--parameter-overrides DevinOidcProviderMode=existing');
  expect(result.stdout).not.toMatch(/CodexConnectionId=|CodexOidcProviderMode=/);
  expect(result.stdout).not.toContain('describe-stack-events');
});

it.each([0, 1])('reports failed stack events without masking the deployment failure (events exit %s)', eventsStatus => {
  const result = update('org-example', 'existing', 254, eventsStatus);
  expect(result.status, result.stderr).toBe(254);
  expect(result.stdout).toContain('aws cloudformation describe-stack-events --stack-name ToriokiStagingCodexAccess');
  expect(result.stdout).toContain("ends_with(ResourceStatus, '_FAILED')");
  expect(result.stdout.includes('::warning::Could not retrieve staging OIDC stack events.')).toBe(eventsStatus !== 0);
});

it('synthesizes without Devin trust when the GitHub variable is unset', () => {
  const result = update('', 'existing');
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('stagingDevinOrgId=\n');
  expect(result.stdout).not.toContain('--parameter-overrides');
});

it('warns and skips the trust update without failing staging when the stack manages the provider', () => {
  const result = update('org-example', 'create');
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('::warning::Skipping the Devin trust update');
  expect(result.stdout).not.toContain('cloudformation deploy');
});

it('fails when the trust update is configured but the stack does not exist', () => {
  const result = update('org-example', 'missing');
  expect(result.status).toBe(1);
  expect(result.stdout).not.toContain('cloudformation deploy');
});

it('leaves an unconfigured environment alone when the stack does not exist', () => {
  const result = update('', 'missing');
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toBe('');
});

it('scopes the GitHub access change set and its execution role to the read-only stack and role', () => {
  const template = renderFoundation({
    account, repository: 'gengen0719/torioki-app', existingOidcProvider: true,
  });
  const [[roleId, role]] = Object.entries(template.findResources('AWS::IAM::Role', {
    Properties: { RoleName: 'torioki-staging-access-execution' },
  }));
  const roleStatements = role.Properties.Policies[0].PolicyDocument.Statement;
  expect(roleStatements[0]).toEqual({
    Effect: 'Allow',
    Action: ['iam:GetRole', 'iam:ListAttachedRolePolicies', 'iam:ListRolePolicies',
      'iam:GetRolePolicy', 'iam:UpdateAssumeRolePolicy', 'iam:ListRoleTags', 'iam:TagRole',
      'iam:UntagRole', 'iam:DeleteRolePolicy', 'iam:DeleteRole'],
    Resource: { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':iam::123456789012:role/torioki-codex-staging-read-only']] },
  });
  expect(roleStatements).toHaveLength(1);
  const policy = Object.values(template.findResources('AWS::IAM::Policy'))
    .find(resource => resource.Properties.PolicyName.startsWith('DeployPolicy'))!;
  const accessStackArn = { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' },
    ':cloudformation:ap-northeast-1:123456789012:stack/ToriokiStagingCodexAccess/*']] };
  expect(policy.Properties.PolicyDocument.Statement).toContainEqual(expect.objectContaining({
    Action: expect.arrayContaining(['cloudformation:DescribeStackEvents']),
    Resource: accessStackArn,
  }));
  expect(policy.Properties.PolicyDocument.Statement).toContainEqual({
    Effect: 'Allow',
    Action: 'cloudformation:CreateChangeSet',
    Resource: accessStackArn,
    Condition: { ArnEquals: { 'cloudformation:RoleArn': { 'Fn::GetAtt': [roleId, 'Arn'] } } },
  });
});
