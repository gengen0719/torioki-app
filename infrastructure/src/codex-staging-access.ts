import {
  App, ArnFormat, Aws, CfnCondition, CfnOutput, CfnParameter, Fn, Stack, aws_iam as iam,
} from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { stageRegion, stackName, stagingApiName, stagingDataName } from './staging.js';

const codexIssuer = 'auth.openai.com';
const devinIssuer = 'app.devin.ai';
const audience = 'sts.amazonaws.com';

function providerArn(stack: Stack, name: string, issuer: string, enabled?: CfnCondition) {
  const mode = new CfnParameter(stack, name + 'OidcProviderMode', {
    type: 'String',
    allowedValues: ['existing', 'create'],
    default: 'existing',
  });
  const create = Fn.conditionEquals(mode.valueAsString, 'create');
  const createProvider = new CfnCondition(stack, 'Create' + name + 'OidcProvider', {
    expression: enabled ? Fn.conditionAnd(enabled, create) : create,
  });
  const provider = new iam.CfnOIDCProvider(stack, name + 'OidcProvider', {
    url: 'https://' + issuer,
    clientIdList: [audience],
  });
  provider.cfnOptions.condition = createProvider;
  const existingArn = stack.formatArn({
    service: 'iam', region: '', resource: 'oidc-provider', resourceName: issuer,
  });
  return Fn.conditionIf(createProvider.logicalId, provider.attrArn, existingArn).toString();
}

export function createCodexStagingAccessStack(app: App, account: string) {
  const stack = new Stack(app, 'ToriokiStagingCodexAccess', {
    env: { account, region: stageRegion },
  });
  const connection = new CfnParameter(stack, 'CodexConnectionId', {
    type: 'String',
    allowedPattern: 'oic_[A-Za-z0-9]+',
    description: 'OIDC connection ID for the Torioki Codex Cloud environment',
  });
  const devinOrgId = new CfnParameter(stack, 'DevinOrgId', {
    type: 'String',
    default: '',
    allowedPattern: '[A-Za-z0-9_-]*',
    description: 'Devin organization ID without the org_id: prefix. Leave empty to disable Devin.',
  });
  const enableDevin = new CfnCondition(stack, 'EnableDevin', {
    expression: Fn.conditionNot(Fn.conditionEquals(devinOrgId.valueAsString, '')),
  });

  const role = new iam.Role(stack, 'CodexStagingReadOnlyRole', {
    roleName: 'torioki-codex-staging-read-only',
    assumedBy: new iam.FederatedPrincipal(
      providerArn(stack, 'Codex', codexIssuer),
      { StringEquals: {
        [codexIssuer + ':aud']: audience,
        [codexIssuer + ':sub']: 'oai:v1:oic:' + connection.valueAsString,
      } },
      'sts:AssumeRoleWithWebIdentity',
    ),
  });

  // A CloudFormation condition removes just the Devin statement when the organization ID is empty.
  const trust = role.assumeRolePolicy!.toJSON();
  const cfnRole = role.node.defaultChild as iam.CfnRole;
  cfnRole.assumeRolePolicyDocument = {
    ...trust,
    Statement: [
      ...trust.Statement,
      Fn.conditionIf(enableDevin.logicalId, {
        Effect: 'Allow',
        Principal: { Federated: providerArn(stack, 'Devin', devinIssuer, enableDevin) },
        Action: 'sts:AssumeRoleWithWebIdentity',
        Condition: { StringEquals: {
          [devinIssuer + ':aud']: audience,
          [devinIssuer + ':sub']: 'org_id:' + devinOrgId.valueAsString,
        } },
      }, Aws.NO_VALUE),
    ],
  };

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

export function renderCodexStagingAccess(account: string) {
  const stack = createCodexStagingAccessStack(new App({ autoSynth: false }), account);
  return Template.fromStack(stack).toJSON();
}
