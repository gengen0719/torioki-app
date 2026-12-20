import { Template } from 'aws-cdk-lib/assertions';
import { App, BootstraplessSynthesizer, CfnParameter, Stack, aws_iam as iam } from 'aws-cdk-lib';
import { stageRegion } from './staging.js';

// Approved once by an administrator. Neither deployment role can attach these policies.
export function createMonitoringAccessStack(app: App, account: string) {
  const stack = new Stack(app, 'ToriokiStagingMonitoringAccess', {
    env: { account, region: stageRegion },
    synthesizer: new BootstraplessSynthesizer(),
  });
  function grant(id: string, statements: iam.PolicyStatement[]) {
    const role = new CfnParameter(stack, id + 'RoleName', {
      type: 'String', allowedPattern: '[A-Za-z0-9_+=,.@-]{1,64}',
    });
    return new iam.CfnRolePolicy(stack, id + 'Policy', {
      roleName: role.valueAsString, policyName: 'ToriokiStagingMonitoring',
      policyDocument: new iam.PolicyDocument({ statements }),
    });
  }

  const targets = [
    { region: stageRegion, name: 'ToriokiStagingMonitoring' },
    { region: 'us-east-1', name: 'ToriokiStagingEdgeMonitoring' },
  ];
  const deploy = grant('Deploy', [new iam.PolicyStatement({
    actions: ['cloudformation:CreateChangeSet', 'cloudformation:DescribeChangeSet',
      'cloudformation:ExecuteChangeSet', 'cloudformation:DescribeStacks', 'cloudformation:GetTemplateSummary'],
    resources: targets.map(({ region, name }) =>
      stack.formatArn({ service: 'cloudformation', region, resource: 'stack', resourceName: name + '/*' })),
  })]);
  const execution = grant('Execution', [
    new iam.PolicyStatement({
      actions: ['cloudwatch:PutMetricAlarm', 'cloudwatch:DeleteAlarms', 'cloudwatch:DescribeAlarms',
        'cloudwatch:TagResource', 'cloudwatch:UntagResource', 'cloudwatch:ListTagsForResource'],
      resources: targets.map(({ region }) =>
        stack.formatArn({ service: 'cloudwatch', region, resource: 'alarm:torioki-staging-*' })),
    }),
    new iam.PolicyStatement({
      actions: ['sns:CreateTopic', 'sns:DeleteTopic', 'sns:GetTopicAttributes', 'sns:SetTopicAttributes',
        'sns:TagResource', 'sns:UntagResource', 'sns:ListTagsForResource', 'sns:ListSubscriptionsByTopic'],
      resources: targets.map(({ region }) =>
        stack.formatArn({ service: 'sns', region, resource: 'torioki-staging-alerts' })),
    }),
    // CreateKey has no existing resource ARN. Subsequent management is granted by each key policy.
    new iam.PolicyStatement({
      actions: ['kms:CreateKey', 'kms:TagResource'],
      resources: ['*'],
      conditions: { StringEquals: {
        'aws:RequestedRegion': targets.map(target => target.region),
        'aws:RequestTag/Purpose': 'torioki-staging-alerts',
      } },
    }),
  ]);
  // The workflow polls DescribeStacks, so release that permission last.
  deploy.addResourceDependency(execution);
  return stack;
}

export function renderMonitoringAccess(account: string) {
  return Template.fromStack(createMonitoringAccessStack(new App({ autoSynth: false }), account));
}
