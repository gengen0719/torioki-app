import {
  App, ArnFormat, CfnCondition, CfnOutput, CfnParameter, Fn, Stack, aws_iam as iam,
} from 'aws-cdk-lib';
import { stageRegion, stackName, stagingApiName, stagingDataName } from './staging.js';

const issuer = 'auth.openai.com';
const audience = 'sts.amazonaws.com';

export function createCodexStagingAccessStack(app: App, account: string) {
  const stack = new Stack(app, 'ToriokiStagingCodexAccess', {
    env: { account, region: stageRegion },
  });
  const connection = new CfnParameter(stack, 'CodexConnectionId', {
    type: 'String',
    allowedPattern: 'oic_[A-Za-z0-9]+',
    description: 'OIDC connection ID for the Torioki Codex Cloud environment',
  });
  const providerMode = new CfnParameter(stack, 'CodexOidcProviderMode', {
    type: 'String',
    allowedValues: ['existing', 'create'],
    default: 'existing',
  });
  const createProvider = new CfnCondition(stack, 'CreateCodexOidcProvider', {
    expression: Fn.conditionEquals(providerMode.valueAsString, 'create'),
  });
  const provider = new iam.CfnOIDCProvider(stack, 'CodexOidcProvider', {
    url: 'https://' + issuer,
    clientIdList: [audience],
  });
  provider.cfnOptions.condition = createProvider;
  const existingProviderArn = stack.formatArn({
    service: 'iam', region: '', resource: 'oidc-provider', resourceName: issuer,
  });

  const role = new iam.Role(stack, 'CodexStagingReadOnlyRole', {
    roleName: 'torioki-codex-staging-read-only',
    assumedBy: new iam.FederatedPrincipal(
      Fn.conditionIf(createProvider.logicalId, provider.attrArn, existingProviderArn).toString(),
      { StringEquals: {
        [issuer + ':aud']: audience,
        [issuer + ':sub']: 'oai:v1:oic:' + connection.valueAsString,
      } },
      'sts:AssumeRoleWithWebIdentity',
    ),
  });

  const logGroupArn = stack.formatArn({
    service: 'logs', resource: 'log-group', resourceName: '/aws/lambda/' + stagingApiName,
    arnFormat: ArnFormat.COLON_RESOURCE_NAME,
  });
  role.addToPolicy(new iam.PolicyStatement({
    actions: ['logs:DescribeLogStreams', 'logs:FilterLogEvents'],
    resources: [logGroupArn + ':*'],
  }));
  role.addToPolicy(new iam.PolicyStatement({
    actions: ['logs:GetLogEvents'],
    resources: [logGroupArn + ':log-stream:*'],
  }));
  role.addToPolicy(new iam.PolicyStatement({
    actions: ['cloudformation:DescribeStacks', 'cloudformation:ListStackResources'],
    resources: [stack.formatArn({
      service: 'cloudformation', resource: 'stack', resourceName: stackName + '/*',
    })],
  }));
  role.addToPolicy(new iam.PolicyStatement({
    actions: ['dynamodb:DescribeTable', 'dynamodb:DescribeContinuousBackups', 'dynamodb:DescribeTimeToLive'],
    resources: [stack.formatArn({
      service: 'dynamodb', resource: 'table', resourceName: stagingDataName,
    })],
  }));
  role.addToPolicy(new iam.PolicyStatement({
    actions: ['lambda:GetFunctionUrlConfig', 'lambda:GetPolicy'],
    resources: [stack.formatArn({
      service: 'lambda', resource: 'function', resourceName: stagingApiName,
      arnFormat: ArnFormat.COLON_RESOURCE_NAME,
    })],
  }));
  new CfnOutput(stack, 'CodexStagingReadOnlyRoleArn', { value: role.roleArn });
  return stack;
}
