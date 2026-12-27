import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderFoundation } from '../../../infrastructure/src/foundation.js';
import {
  renderStaging, stagingApiName, stagingDataName, stagingImagePrefix, stagingRuntimeBoundaryName,
  stagingRuntimeRoleName,
} from '../../../infrastructure/src/staging.js';

const account = '123456789012';
const distributionId = 'E6Q2KWNCQYUAZ';
const partitionArn = (resource: string) => ({
  'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, resource]],
});

function foundation(frontendDistributionId?: string) {
  return renderFoundation({
    account, repository: 'gengen0719/torioki-app', existingOidcProvider: true, frontendDistributionId,
  });
}

function policyStatements(template: ReturnType<typeof foundation>, policyName: string) {
  const policy = Object.values(template.findResources('AWS::IAM::Policy'))
    .find(resource => resource.Properties.PolicyName.startsWith(policyName))!;
  return policy.Properties.PolicyDocument.Statement as Array<{
    Action: string[] | string;
    Resource: unknown;
    Condition?: Record<string, unknown>;
  }>;
}

function actions(statement: { Action: string[] | string }) {
  return Array.isArray(statement.Action) ? statement.Action : [statement.Action];
}

describe('staging runtime permissions boundary', () => {
  it('caps runtime access at the exact application permissions', () => {
    const template = foundation();
    const boundary = Object.values(template.findResources('AWS::IAM::ManagedPolicy'))
      .find(resource => resource.Properties.ManagedPolicyName === stagingRuntimeBoundaryName)!;
    const statements = boundary.Properties.PolicyDocument.Statement as Array<{
      Action: string[];
      Resource: unknown;
      Condition?: Record<string, unknown>;
    }>;
    expect(statements).toHaveLength(5);
    expect(statements.map(actions)).toEqual([
      ['logs:CreateLogStream', 'logs:PutLogEvents'],
      ['s3:PutObject', 's3:DeleteObject'],
      [
        'dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:Scan', 'dynamodb:UpdateItem',
        'dynamodb:PutItem', 'dynamodb:DeleteItem', 'dynamodb:ConditionCheckItem',
      ],
      ['ssm:GetParameter'],
      ['kms:Decrypt'],
    ]);
    expect(statements.flatMap(statement => statement.Action)).not.toContain('*');
    expect(statements[0].Resource).toEqual([
      partitionArn(':logs:ap-northeast-1:' + account + ':log-group:/aws/lambda/' + stagingApiName),
      partitionArn(':logs:ap-northeast-1:' + account + ':log-group:/aws/lambda/' + stagingApiName + ':*'),
    ]);
    expect(statements[1].Resource).toBe(
      'arn:aws:s3:::torioki-staging-web-' + account + '/' + stagingImagePrefix + '*',
    );
    expect(statements[2].Resource).toEqual(
      partitionArn(':dynamodb:ap-northeast-1:' + account + ':table/' + stagingDataName),
    );
    expect(statements[3].Resource).toEqual(
      partitionArn(':ssm:ap-northeast-1:' + account + ':parameter/torioki/staging/session-key'),
    );
    expect(statements[4]).toEqual({
      Action: 'kms:Decrypt',
      Effect: 'Allow',
      Resource: partitionArn(':kms:ap-northeast-1:' + account + ':key/*'),
      Condition: { StringEquals: { 'kms:ViaService': 'ssm.ap-northeast-1.amazonaws.com' } },
    });
  });

  it('requires the boundary for runtime role creation and policy changes', () => {
    const template = foundation();
    const statements = policyStatements(template, 'ExecutionPolicy');
    const runtimeChanges = statements.find(statement => actions(statement).includes('iam:CreateRole'))!;
    const boundaryId = Object.entries(template.findResources('AWS::IAM::ManagedPolicy') as Record<string, any>)
      .find(([, resource]) => resource.Properties.ManagedPolicyName === stagingRuntimeBoundaryName)![0];
    expect(actions(runtimeChanges)).toEqual([
      'iam:CreateRole', 'iam:PutRolePolicy', 'iam:PutRolePermissionsBoundary',
    ]);
    expect(runtimeChanges.Condition).toEqual({
      StringEquals: {
        'iam:PermissionsBoundary': { Ref: boundaryId },
      },
    });
    const runtimeStatements = statements.filter(statement =>
      JSON.stringify(statement.Resource).includes(stagingRuntimeRoleName));
    expect(runtimeStatements.flatMap(actions)).not.toContain('iam:UpdateAssumeRolePolicy');
    expect(runtimeStatements.flatMap(actions)).not.toContain('iam:DeleteRolePermissionsBoundary');
    expect(runtimeStatements.flatMap(actions)).not.toContain('iam:AttachRolePolicy');
    expect(statements.flatMap(actions)).not.toContain('lambda:*');
    expect(statements.flatMap(actions)).not.toContain('lambda:InvokeFunction');
  });

  it('scopes CloudFront changes to the configured distribution', () => {
    const statements = policyStatements(foundation(distributionId), 'ExecutionPolicy');
    const updates = statements.filter(statement => actions(statement).includes('cloudfront:UpdateDistribution'));
    expect(updates).toHaveLength(1);
    expect(updates[0].Resource).toEqual({
      'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' },
        ':cloudfront::123456789012:distribution/' + distributionId]],
    });
    expect(statements.flatMap(actions)).not.toContain('cloudfront:CreateDistribution');
    expect(statements.flatMap(actions)).not.toContain('cloudfront:CreateDistributionWithTags');

    const deployStatements = policyStatements(foundation(distributionId), 'DeployPolicy');
    const invalidations = deployStatements.find(statement =>
      actions(statement).includes('cloudfront:CreateInvalidation'))!;
    expect(invalidations.Resource).toEqual(partitionArn(
      ':cloudfront::' + account + ':distribution/' + distributionId,
    ));

    const createOriginAccessControl = statements.find(statement =>
      actions(statement).includes('cloudfront:CreateOriginAccessControl'))!;
    expect(actions(createOriginAccessControl)).toEqual(['cloudfront:CreateOriginAccessControl']);
    expect(createOriginAccessControl.Resource).toBe('*');
    const originAccessControl = statements.find(statement =>
      actions(statement).includes('cloudfront:GetOriginAccessControl'))!;
    expect(originAccessControl.Resource).toEqual(partitionArn(
      ':cloudfront::' + account + ':origin-access-control/*',
    ));
  });

  it('allows distribution creation only before the distribution ID is known', () => {
    const statements = policyStatements(foundation(), 'ExecutionPolicy');
    expect(statements).toContainEqual(expect.objectContaining({
      Action: ['cloudfront:CreateDistribution', 'cloudfront:CreateDistributionWithTags'],
      Resource: '*',
    }));
    expect(() => foundation('invalid-id!')).toThrow(
      'TORIOKI_FRONTEND_DISTRIBUTION_ID must be a CloudFront distribution ID',
    );
  });

  it('attaches the managed boundary to the staging Lambda role and covers its default policy', () => {
    const foundationTemplate = foundation();
    const { template } = renderStaging({ account, channelId: '123456' });
    const [[roleId, role]] = Object.entries(template.Resources as Record<string, any>)
      .filter(([, resource]) => resource.Type === 'AWS::IAM::Role' &&
        resource.Properties.RoleName === stagingRuntimeRoleName) as Array<[string, any]>;
    expect(role.Properties.PermissionsBoundary).toEqual({
      'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' },
        ':iam::123456789012:policy/' + stagingRuntimeBoundaryName]],
    });

    const runtimePolicy = Object.values(template.Resources as Record<string, any>).find(resource =>
      resource.Type === 'AWS::IAM::Policy' && resource.Properties.Roles?.some((value: any) =>
        JSON.stringify(value) === JSON.stringify({ Ref: roleId }))) as any;
    const runtimeActions = runtimePolicy.Properties.PolicyDocument.Statement.flatMap((statement: any) =>
      Array.isArray(statement.Action) ? statement.Action : [statement.Action]);
    const boundary = Object.values(foundationTemplate.findResources('AWS::IAM::ManagedPolicy'))
      .find(resource => resource.Properties.ManagedPolicyName === stagingRuntimeBoundaryName)!;
    const boundaryActions = boundary.Properties.PolicyDocument.Statement.flatMap((statement: any) =>
      Array.isArray(statement.Action) ? statement.Action : [statement.Action]);
    expect(runtimeActions.every((action: string) => boundaryActions.includes(action))).toBe(true);
  });
});

describe('staging setup CloudFront distribution lookup', () => {
  function runSetup(mode: string) {
    const script = fileURLToPath(new URL('../../../infrastructure/scripts/setup-staging.sh', import.meta.url));
    return spawnSync('bash', ['-c', `
      aws() {
        case "$1 $2" in
          "sts get-caller-identity") echo "$TORIOKI_AWS_ACCOUNT" ;;
          "cloudformation describe-stack-resources")
            case "$MODE" in
              found) echo '${distributionId}' ;;
              empty) printf '' ;;
              multiple) printf '${distributionId}\\tE7Q2KWNCQYUAZ\\n' ;;
              missing) echo 'ValidationError: Stack does not exist' >&2; return 1 ;;
              error) echo 'AccessDenied: describe-stack-resources denied' >&2; return 1 ;;
            esac
            ;;
          "ssm get-parameter") echo SecureString ;;
        esac
      }
      npm() {
        printf 'npm distribution=%s\\n' "\${TORIOKI_FRONTEND_DISTRIBUTION_ID:-unset}"
        while (($#)); do
          if [[ "$1" == '--outputs-file' ]]; then
            shift
            printf '{"ToriokiStagingFoundation":{}}' > "$1"
          fi
          shift
        done
      }
      script="$1"
      shift
      source "$script"
    `, 'setup-test', script], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        MODE: mode,
        TORIOKI_AWS_ACCOUNT: account,
        TORIOKI_GITHUB_REPOSITORY: 'gengen0719/torioki-app',
        TORIOKI_GITHUB_OIDC: 'existing',
      },
    });
  }

  it('exports a discovered distribution ID to Foundation deploy', () => {
    const result = runSetup('found');
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('CloudFront operations are scoped to distribution ' + distributionId);
    expect(result.stdout).toContain('npm distribution=' + distributionId);
  });

  it('allows initial creation when the staging stack does not exist', () => {
    const result = runSetup('missing');
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('initial creation permissions are enabled');
    expect(result.stdout).toContain('npm distribution=unset');
  });

  it('allows initial creation when the stack has no CloudFront distribution resource', () => {
    const result = runSetup('empty');
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('initial creation permissions are enabled');
    expect(result.stdout).toContain('npm distribution=unset');
  });

  it('stops when the stack contains multiple CloudFront distributions', () => {
    const result = runSetup('multiple');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'ToriokiStaging has multiple CloudFront distributions; set TORIOKI_FRONTEND_DISTRIBUTION_ID explicitly.',
    );
    expect(result.stdout).not.toContain('npm distribution=');
  });

  it('stops on distribution lookup errors other than a missing stack', () => {
    const result = runSetup('error');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('AccessDenied: describe-stack-resources denied');
    expect(result.stdout).not.toContain('npm distribution=');
  });
});
