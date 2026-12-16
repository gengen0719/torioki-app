import {
  App, ArnFormat, CfnCondition, CfnOutput, CfnParameter, DefaultStackSynthesizer, Fn, Stack, aws_iam as iam,
} from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { stageRegion, stackName, stagingApiName, stagingDataName } from './staging.js';

const codexIssuer = 'auth.openai.com';
const devinIssuer = 'app.devin.ai';
const audience = 'sts.amazonaws.com';
export const stagingAccessStackName = 'ToriokiStagingCodexAccess';
export const stagingAccessRoleName = 'torioki-codex-staging-read-only';

function providerArn(stack: Stack, name: string, issuer: string) {
  const mode = new CfnParameter(stack, name + 'OidcProviderMode', {
    type: 'String',
    allowedValues: ['existing', 'create'],
    default: 'existing',
  });
  const createProvider = new CfnCondition(stack, 'Create' + name + 'OidcProvider', {
    expression: Fn.conditionEquals(mode.valueAsString, 'create'),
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
  const stack = new Stack(app, stagingAccessStackName, {
    env: { account, region: stageRegion },
    synthesizer: new DefaultStackSynthesizer({ generateBootstrapVersionRule: false }),
  });
  const connection = new CfnParameter(stack, 'CodexConnectionId', {
    type: 'String',
    allowedPattern: 'oic_[A-Za-z0-9]+',
    description: 'OIDC connection ID for the Torioki Codex Cloud environment',
  });
  const role = new iam.Role(stack, 'CodexStagingReadOnlyRole', {
    roleName: stagingAccessRoleName,
    assumedBy: new iam.FederatedPrincipal(
      providerArn(stack, 'Codex', codexIssuer),
      { StringEquals: {
        [codexIssuer + ':aud']: audience,
        [codexIssuer + ':sub']: 'oai:v1:oic:' + connection.valueAsString,
      } },
      'sts:AssumeRoleWithWebIdentity',
    ),
  });

  const devinOrgId: unknown = app.node.tryGetContext('stagingDevinOrgId');
  if (devinOrgId !== undefined && devinOrgId !== '') {
    if (typeof devinOrgId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(devinOrgId)) {
      throw new Error('stagingDevinOrgId must be a Devin organization ID without the org_id: prefix');
    }
    role.assumeRolePolicy!.addStatements(new iam.PolicyStatement({
      principals: [new iam.WebIdentityPrincipal(providerArn(stack, 'Devin', devinIssuer))],
      actions: ['sts:AssumeRoleWithWebIdentity'],
      conditions: { StringEquals: {
        [devinIssuer + ':aud']: audience,
        [devinIssuer + ':sub']: 'org_id:' + devinOrgId,
      } },
    }));
  }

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

export function renderCodexStagingAccess(account: string, context: { stagingDevinOrgId?: string } = {}) {
  const stack = createCodexStagingAccessStack(new App({ autoSynth: false, context }), account);
  return Template.fromStack(stack).toJSON();
}
