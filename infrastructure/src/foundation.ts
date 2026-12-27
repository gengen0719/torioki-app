import { App, ArnFormat, CfnOutput, RemovalPolicy, Stack, aws_iam as iam, aws_s3 as s3 } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import {
  sessionParameter, stageRegion, stagingApiName, stagingDataName, stagingImagePrefix,
  stagingRuntimeBoundaryName, stagingRuntimeRoleName, stackName,
} from './staging.js';
import { stagingAccessRoleName, stagingAccessStackName } from './codex-staging-access.js';

export const foundationStackName = 'ToriokiStagingFoundation';

export interface FoundationProps {
  account: string;
  repository: string;
  existingOidcProvider: boolean;
  frontendDistributionId?: string;
}

export function createFoundationStack(app: App, props: FoundationProps) {
  if (props.frontendDistributionId !== undefined && !/^[A-Z0-9]+$/.test(props.frontendDistributionId)) {
    throw new Error('TORIOKI_FRONTEND_DISTRIBUTION_ID must be a CloudFront distribution ID');
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(props.repository)) {
    throw new Error('Specify TORIOKI_GITHUB_REPOSITORY as owner/repo');
  }

  const stack = new Stack(app, foundationStackName, {
    env: { account: props.account, region: stageRegion },
  });

  const artifactBucket = new s3.Bucket(stack, 'Artifacts', {
    blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
    encryption: s3.BucketEncryption.S3_MANAGED,
    enforceSSL: true,
    removalPolicy: RemovalPolicy.RETAIN,
  });
  const issuer = 'token.actions.githubusercontent.com';
  const providerArn = stack.formatArn({
    service: 'iam', region: '', resource: 'oidc-provider', resourceName: issuer,
    arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
  });
  const provider = props.existingOidcProvider
    ? iam.OidcProviderNative.fromOidcProviderArn(stack, 'GitHubOidc', providerArn)
    : new iam.OidcProviderNative(stack, 'GitHubOidc', {
      url: 'https://' + issuer, clientIds: ['sts.amazonaws.com'],
    });
  const deployRole = new iam.Role(stack, 'GitHubDeployRole', {
    assumedBy: new iam.OpenIdConnectPrincipal(provider, {
      StringEquals: {
        [issuer + ':aud']: 'sts.amazonaws.com',
        [issuer + ':sub']: 'repo:' + props.repository + ':environment:staging',
      },
    }),
  });
  const executionRole = new iam.Role(stack, 'CloudFormationExecutionRole', {
    assumedBy: new iam.ServicePrincipal('cloudformation.amazonaws.com'),
  });
  const accessExecutionRole = new iam.Role(stack, 'StagingAccessExecutionRole', {
    roleName: 'torioki-staging-access-execution',
    assumedBy: new iam.ServicePrincipal('cloudformation.amazonaws.com'),
    inlinePolicies: {
      UpdateStagingTrust: new iam.PolicyDocument({
        statements: [
          new iam.PolicyStatement({
            actions: ['iam:GetRole', 'iam:ListAttachedRolePolicies', 'iam:ListRolePolicies',
              'iam:GetRolePolicy', 'iam:UpdateAssumeRolePolicy', 'iam:ListRoleTags', 'iam:TagRole',
              'iam:UntagRole', 'iam:DeleteRolePolicy', 'iam:DeleteRole'],
            resources: [stack.formatArn({ service: 'iam', region: '', resource: 'role', resourceName: stagingAccessRoleName })],
          }),
        ],
      }),
    },
  });

  const stagingStackArn = stack.formatArn({
    service: 'cloudformation', resource: 'stack', resourceName: stackName + '/*',
  });
  const frontendBucketArn = 'arn:aws:s3:::torioki-staging-web-' + props.account;
  const distributionArn = stack.formatArn({
    service: 'cloudfront', region: '', resource: 'distribution', resourceName: props.frontendDistributionId ?? '*',
  });
  const runtimeRoleArn = stack.formatArn({
    service: 'iam', region: '', resource: 'role', resourceName: stagingRuntimeRoleName,
  });
  const originAccessControlArn = stack.formatArn({
    service: 'cloudfront', region: '', resource: 'origin-access-control', resourceName: '*',
  });

  const boundary = new iam.ManagedPolicy(stack, 'ApiRuntimeBoundary', {
    managedPolicyName: stagingRuntimeBoundaryName,
    statements: [
      new iam.PolicyStatement({
        actions: ['logs:CreateLogStream', 'logs:PutLogEvents'],
        resources: ['/aws/lambda/' + stagingApiName].flatMap(name =>
          [name, name + ':*'].map(resourceName => stack.formatArn({
            service: 'logs', resource: 'log-group', resourceName, arnFormat: ArnFormat.COLON_RESOURCE_NAME,
          })),
        ),
      }),
      new iam.PolicyStatement({
        actions: ['s3:PutObject', 's3:DeleteObject'],
        resources: [frontendBucketArn + '/' + stagingImagePrefix + '*'],
      }),
      new iam.PolicyStatement({
        actions: [
          'dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:Scan', 'dynamodb:UpdateItem',
          'dynamodb:PutItem', 'dynamodb:DeleteItem', 'dynamodb:ConditionCheckItem',
        ],
        resources: [stack.formatArn({ service: 'dynamodb', resource: 'table', resourceName: stagingDataName })],
      }),
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter'],
        resources: [stack.formatArn({ service: 'ssm', resource: 'parameter', resourceName: sessionParameter.slice(1) })],
      }),
      new iam.PolicyStatement({
        actions: ['kms:Decrypt'],
        resources: [stack.formatArn({ service: 'kms', region: stageRegion, resource: 'key', resourceName: '*' })],
        conditions: { StringEquals: { 'kms:ViaService': 'ssm.' + stageRegion + '.amazonaws.com' } },
      }),
    ],
  });

  new iam.Policy(stack, 'DeployPolicy', {
    roles: [deployRole],
    statements: [
      new iam.PolicyStatement({
        actions: ['cloudformation:CreateChangeSet', 'cloudformation:DescribeChangeSet',
          'cloudformation:ExecuteChangeSet', 'cloudformation:DescribeStacks',
          'cloudformation:DescribeStackEvents', 'cloudformation:DescribeEvents',
          'cloudformation:GetTemplateSummary'],
        resources: [stagingStackArn],
      }),
      new iam.PolicyStatement({
        actions: ['iam:PassRole'], resources: [executionRole.roleArn],
        conditions: { StringEquals: { 'iam:PassedToService': 'cloudformation.amazonaws.com' } },
      }),
      new iam.PolicyStatement({
        actions: ['cloudformation:DescribeStacks', 'cloudformation:DescribeChangeSet', 'cloudformation:ExecuteChangeSet',
          'cloudformation:DescribeStackEvents', 'cloudformation:GetTemplateSummary'],
        resources: [stack.formatArn({ service: 'cloudformation', resource: 'stack', resourceName: stagingAccessStackName + '/*' })],
      }),
      new iam.PolicyStatement({
        actions: ['cloudformation:CreateChangeSet'],
        resources: [stack.formatArn({ service: 'cloudformation', resource: 'stack', resourceName: stagingAccessStackName + '/*' })],
        conditions: { ArnEquals: { 'cloudformation:RoleArn': accessExecutionRole.roleArn } },
      }),
      new iam.PolicyStatement({
        actions: ['iam:PassRole'], resources: [accessExecutionRole.roleArn],
        conditions: { StringEquals: { 'iam:PassedToService': 'cloudformation.amazonaws.com' } },
      }),
      new iam.PolicyStatement({
        actions: ['s3:PutObject'], resources: [artifactBucket.arnForObjects('torioki/staging/*')],
      }),
      new iam.PolicyStatement({
        actions: ['s3:ListBucket'], resources: [frontendBucketArn],
      }),
      new iam.PolicyStatement({
        actions: ['s3:PutObject'], resources: [frontendBucketArn + '/*'],
      }),
      new iam.PolicyStatement({
        actions: ['cloudfront:CreateInvalidation', 'cloudfront:GetInvalidation'],
        resources: [distributionArn],
      }),
    ],
  });

  new iam.Policy(stack, 'ExecutionPolicy', {
    roles: [executionRole],
    statements: [
      new iam.PolicyStatement({
        actions: ['s3:GetObject'], resources: [artifactBucket.arnForObjects('torioki/staging/*')],
      }),
      new iam.PolicyStatement({
        actions: ['s3:*'], resources: [frontendBucketArn],
      }),
      new iam.PolicyStatement({
        actions: ['dynamodb:CreateTable', 'dynamodb:DescribeTable', 'dynamodb:UpdateTable',
          'dynamodb:DeleteTable', 'dynamodb:TagResource', 'dynamodb:UntagResource', 'dynamodb:ListTagsOfResource'],
        resources: [stack.formatArn({ service: 'dynamodb', resource: 'table', resourceName: 'torioki-staging-data' })],
      }),
      new iam.PolicyStatement({
        actions: [
          'lambda:CreateFunction', 'lambda:DeleteFunction', 'lambda:GetFunction', 'lambda:UpdateFunctionCode',
          'lambda:UpdateFunctionConfiguration', 'lambda:PublishVersion', 'lambda:PutFunctionConcurrency',
          'lambda:DeleteFunctionConcurrency', 'lambda:GetFunctionCodeSigningConfig',
          'lambda:PutFunctionCodeSigningConfig', 'lambda:DeleteFunctionCodeSigningConfig',
          'lambda:GetFunctionRecursionConfig', 'lambda:PutFunctionRecursionConfig',
          'lambda:GetRuntimeManagementConfig', 'lambda:PutRuntimeManagementConfig',
          'lambda:GetFunctionScalingConfig', 'lambda:PutFunctionScalingConfig', 'lambda:TagResource',
          'lambda:UntagResource', 'lambda:ListTags', 'lambda:AddPermission', 'lambda:RemovePermission',
          'lambda:GetPolicy', 'lambda:CreateFunctionUrlConfig', 'lambda:GetFunctionUrlConfig',
          'lambda:UpdateFunctionUrlConfig', 'lambda:DeleteFunctionUrlConfig',
        ],
        resources: [stack.formatArn({ service: 'lambda', resource: 'function', resourceName: 'torioki-staging-api', arnFormat: ArnFormat.COLON_RESOURCE_NAME })],
      }),
      new iam.PolicyStatement({
        actions: ['logs:CreateLogGroup', 'logs:DeleteLogGroup', 'logs:PutRetentionPolicy',
          'logs:DeleteRetentionPolicy', 'logs:TagResource', 'logs:UntagResource', 'logs:ListTagsForResource'],
        resources: ['/aws/lambda/torioki-staging-api', '/aws/apigateway/torioki-staging'].flatMap(name =>
          [name, name + ':*'].map(resourceName => stack.formatArn({
            service: 'logs', resource: 'log-group', resourceName, arnFormat: ArnFormat.COLON_RESOURCE_NAME,
          })),
        ),
      }),
      new iam.PolicyStatement({
        // DescribeIndexPolicies does not support resource-level permissions.
        actions: ['logs:DescribeIndexPolicies'],
        resources: ['*'],
        conditions: { StringEquals: { 'aws:RequestedRegion': stageRegion } },
      }),
      new iam.PolicyStatement({
        actions: ['logs:DescribeLogGroups', 'logs:CreateLogDelivery', 'logs:PutResourcePolicy',
          'logs:UpdateLogDelivery', 'logs:DeleteLogDelivery', 'logs:DescribeResourcePolicies',
          'logs:GetLogDelivery', 'logs:ListLogDeliveries'],
        resources: ['*'],
      }),
      new iam.PolicyStatement({
        actions: ['iam:GetRole', 'iam:GetRolePolicy', 'iam:ListRolePolicies', 'iam:DeleteRole',
          'iam:DeleteRolePolicy', 'iam:TagRole', 'iam:UntagRole', 'iam:UpdateRole'],
        resources: [runtimeRoleArn],
      }),
      new iam.PolicyStatement({
        actions: ['iam:CreateRole', 'iam:PutRolePolicy', 'iam:PutRolePermissionsBoundary'],
        resources: [runtimeRoleArn],
        conditions: { StringEquals: { 'iam:PermissionsBoundary': boundary.managedPolicyArn } },
      }),
      new iam.PolicyStatement({
        actions: ['iam:PassRole'], resources: [runtimeRoleArn],
        conditions: { StringEquals: { 'iam:PassedToService': 'lambda.amazonaws.com' } },
      }),
      // Existing staging stacks need these permissions during migration and rollback.
      new iam.PolicyStatement({
        actions: ['apigateway:GET', 'apigateway:POST', 'apigateway:PATCH', 'apigateway:PUT', 'apigateway:DELETE'],
        resources: ['/apis', '/apis/*', '/tags/*'].map(path => 'arn:aws:apigateway:' + stageRegion + '::' + path),
      }),
      new iam.PolicyStatement({
        actions: ['cloudfront:CreateFunction', 'cloudfront:DescribeFunction', 'cloudfront:GetFunction',
          'cloudfront:UpdateFunction', 'cloudfront:PublishFunction', 'cloudfront:DeleteFunction',
          'cloudfront:TagResource', 'cloudfront:UntagResource', 'cloudfront:ListTagsForResource'],
        resources: [stack.formatArn({ service: 'cloudfront', region: '', resource: 'function', resourceName: 'ToriokiStaging*' })],
      }),
      ...(props.frontendDistributionId === undefined ? [new iam.PolicyStatement({
        actions: ['cloudfront:CreateDistribution', 'cloudfront:CreateDistributionWithTags'],
        resources: ['*'],
      })] : []),
      new iam.PolicyStatement({
        actions: ['cloudfront:GetDistribution', 'cloudfront:GetDistributionConfig', 'cloudfront:UpdateDistribution',
          'cloudfront:DeleteDistribution', 'cloudfront:ListTagsForResource', 'cloudfront:TagResource',
          'cloudfront:UntagResource'],
        resources: [distributionArn],
      }),
      new iam.PolicyStatement({
        actions: ['cloudfront:GetOriginAccessControl',
          'cloudfront:GetOriginAccessControlConfig', 'cloudfront:UpdateOriginAccessControl',
          'cloudfront:DeleteOriginAccessControl'],
        resources: [originAccessControlArn],
      }),
      new iam.PolicyStatement({
        actions: ['cloudfront:CreateOriginAccessControl'],
        resources: ['*'],
      }),
    ],
  });

  new CfnOutput(stack, 'ArtifactBucket', { value: artifactBucket.bucketName });
  new CfnOutput(stack, 'DeployRole', { value: deployRole.roleArn });
  new CfnOutput(stack, 'ExecutionRole', { value: executionRole.roleArn });
  return stack;
}

export function renderFoundation(props: FoundationProps) {
  return Template.fromStack(createFoundationStack(new App({ autoSynth: false }), props));
}
