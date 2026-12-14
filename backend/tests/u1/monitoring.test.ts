import { renderMonitoringAccess } from '../../../infrastructure/src/monitoring-access.js';
import { describe, expect, it } from 'vitest';
import { renderMonitoring } from '../../../infrastructure/src/monitoring.js';

describe('staging monitoring', () => {
  const [tokyo, edge] = renderMonitoring('123456789012');

  it('targets the staging Lambda URL, runtime and table in Tokyo', () => {
    expect(tokyo.region).toBe('ap-northeast-1');
    const template = tokyo.template;
    template.resourceCountIs('AWS::CloudWatch::Alarm', 6);
    for (const metric of ['Url5xxCount', 'Errors', 'Throttles', 'Duration', 'ReadThrottleEvents', 'WriteThrottleEvents']) {
      const db = metric.endsWith('ThrottleEvents');
      template.hasResourceProperties('AWS::CloudWatch::Alarm', {
        Namespace: db ? 'AWS/DynamoDB' : 'AWS/Lambda',
        Dimensions: db ? [{ Name: 'TableName', Value: 'torioki-staging-data' }]
          : [{ Name: 'FunctionName', Value: 'torioki-staging-api' }],
        MetricName: metric, Period: 300,
        Statistic: metric === 'Duration' ? 'Maximum' : 'Sum',
        Threshold: metric === 'Duration' ? 3000 : 1,
      });
    }
  });

  it('uses the live distribution parameter and gates noisy client errors by traffic', () => {
    expect(edge.region).toBe('us-east-1');
    const template = edge.template;
    template.resourceCountIs('AWS::CloudWatch::Alarm', 2);
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      Namespace: 'AWS/CloudFront', MetricName: '5xxErrorRate', Threshold: 1,
      Dimensions: [{ Name: 'DistributionId', Value: { Ref: 'DistributionId' } }, { Name: 'Region', Value: 'Global' }],
    });
    const [alarm] = Object.values(template.findResources('AWS::CloudWatch::Alarm', {
      Properties: { Threshold: 25 },
    }));
    expect(alarm.Properties.Metrics).toContainEqual(expect.objectContaining({ Expression: 'IF(requests >= 20, rate, 0)' }));
  });

  it('encrypts each topic and limits CloudWatch and SNS key use to that topic', () => {
    for (const { template, region } of [tokyo, edge]) {
      const [[id, key]] = Object.entries(template.findResources('AWS::KMS::Key'));
      expect(key.Properties.EnableKeyRotation).toBe(true);
      template.hasResourceProperties('AWS::SNS::Topic', { KmsMasterKeyId: { 'Fn::GetAtt': [id, 'Arn'] } });
      for (const [service, generate] of [
        ['cloudwatch.amazonaws.com', 'kms:GenerateDataKey*'],
        ['sns.amazonaws.com', 'kms:GenerateDataKey'],
      ]) {
        const grant = key.Properties.KeyPolicy.Statement.find((s: any) => s.Principal.Service === service);
        expect(grant).toMatchObject({ Effect: 'Allow', Action: ['kms:Decrypt', generate] });
        expect(grant.Condition.StringEquals['kms:EncryptionContext:aws:sns:topicArn']).toEqual({
          'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':sns:' + region + ':123456789012:torioki-staging-alerts']],
        });
      }
    }
  });

  it('routes alarms to their local topic and tolerates idle periods', () => {
    for (const stack of [tokyo, edge]) {
      const template = stack.template;
      const [topic] = Object.keys(template.findResources('AWS::SNS::Topic'));
      for (const alarm of Object.values(template.findResources('AWS::CloudWatch::Alarm'))) {
        expect(alarm.Properties).toMatchObject({
          AlarmActions: [{ Ref: topic }], TreatMissingData: 'notBreaching', EvaluationPeriods: 1,
          ComparisonOperator: 'GreaterThanOrEqualToThreshold',
        });
      }
    }
  });
});

it('keeps IAM approval separate and limits each staging role to its monitoring resources', () => {
  const template = renderMonitoringAccess('123456789012');
  template.resourceCountIs('AWS::IAM::RolePolicy', 2);
  const { DeployPolicy, ExecutionPolicy } = template.findResources('AWS::IAM::RolePolicy');
  expect(DeployPolicy.DependsOn).toContain('ExecutionPolicy');
  expect(DeployPolicy.Properties.RoleName).toEqual({ Ref: 'DeployRoleName' });
  expect(ExecutionPolicy.Properties.RoleName).toEqual({ Ref: 'ExecutionRoleName' });
  const resources = (policy: typeof DeployPolicy, service: string) =>
    policy.Properties.PolicyDocument.Statement.flatMap((statement: { Action: string[]; Resource: unknown[] }) => {
      for (const action of statement.Action) expect(action).toMatch(new RegExp('^(' + service + '):[A-Za-z]+$'));
      return [statement.Resource].flat().map(arn => JSON.stringify(arn));
    });
  expect(resources(DeployPolicy, 'cloudformation')).toEqual([
    expect.stringContaining(':ap-northeast-1:123456789012:stack/ToriokiStagingMonitoring/*'),
    expect.stringContaining(':us-east-1:123456789012:stack/ToriokiStagingEdgeMonitoring/*'),
  ]);
  expect(ExecutionPolicy.Properties.PolicyDocument.Statement[2]).toMatchObject({
    Action: ['kms:CreateKey', 'kms:TagResource'], Resource: '*',
    Condition: { StringEquals: {
      'aws:RequestedRegion': ['ap-northeast-1', 'us-east-1'],
      'aws:RequestTag/Purpose': 'torioki-staging-alerts',
    } },
  });
  expect(resources(ExecutionPolicy, 'cloudwatch|sns|kms')).toEqual([
    ...['ap-northeast-1', 'us-east-1'].map(region => expect.stringContaining(':' + region + ':123456789012:alarm:torioki-staging-*')),
    ...['ap-northeast-1', 'us-east-1'].map(region => expect.stringContaining(':' + region + ':123456789012:torioki-staging-alerts')),
    JSON.stringify('*'),
  ]);
});
