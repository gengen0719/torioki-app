import { Template } from 'aws-cdk-lib/assertions';
import {
  App, ArnFormat, BootstraplessSynthesizer, CfnOutput, CfnParameter, Duration, RemovalPolicy, Stack, Tags,
  aws_cloudwatch as cw, aws_iam as iam, aws_kms as kms, aws_sns as sns,
} from 'aws-cdk-lib';
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions';
import { stageRegion, stagingApiName, stagingDataName } from './staging.js';

const period = Duration.minutes(5);

function monitoringStack(app: App, account: string, name: string, region: string) {
  const stack = new Stack(app, name, {
    env: { account, region },
    synthesizer: new BootstraplessSynthesizer(),
  });
  const topicName = 'torioki-staging-alerts';
  const executionRole = new CfnParameter(stack, 'ExecutionRoleArn', { type: 'String' });
  // CloudWatch needs an explicit grant on a customer managed key for encrypted SNS.
  const masterKey = new kms.Key(stack, 'AlertKey', {
    description: name + ' SNS alerts', enableKeyRotation: true, removalPolicy: RemovalPolicy.DESTROY,
  });
  Tags.of(masterKey).add('Purpose', topicName);
  masterKey.addToResourcePolicy(new iam.PolicyStatement({
    principals: [new iam.ArnPrincipal(executionRole.valueAsString)],
    actions: ['kms:DescribeKey', 'kms:GetKeyPolicy', 'kms:PutKeyPolicy', 'kms:GetKeyRotationStatus',
      'kms:EnableKeyRotation', 'kms:ListResourceTags', 'kms:TagResource', 'kms:UntagResource',
      'kms:ScheduleKeyDeletion', 'kms:UpdateKeyDescription'],
    resources: ['*'],
  }));
  // Construct the ARN without a topic reference to avoid a key/topic dependency cycle.
  const topicArn = stack.formatArn({ service: 'sns', resource: topicName });
  for (const [service, generate] of [
    ['cloudwatch.amazonaws.com', 'kms:GenerateDataKey*'],
    ['sns.amazonaws.com', 'kms:GenerateDataKey'],
  ]) {
    masterKey.addToResourcePolicy(new iam.PolicyStatement({
      principals: [new iam.ServicePrincipal(service)],
      actions: ['kms:Decrypt', generate],
      resources: ['*'],
      conditions: { StringEquals: { 'kms:EncryptionContext:aws:sns:topicArn': topicArn } },
    }));
  }
  const topic = new sns.Topic(stack, 'Alerts', { topicName, enforceSSL: true, masterKey });
  topic.addToResourcePolicy(new iam.PolicyStatement({
    principals: [new iam.ServicePrincipal('cloudwatch.amazonaws.com')],
    actions: ['sns:Publish'],
    resources: [topic.topicArn],
    conditions: {
      StringEquals: { 'aws:SourceAccount': account },
      ArnLike: { 'aws:SourceArn': stack.formatArn({
        service: 'cloudwatch', resource: 'alarm', resourceName: 'torioki-staging-*',
        arnFormat: ArnFormat.COLON_RESOURCE_NAME,
      }) },
    },
  }));
  new CfnOutput(stack, 'AlertTopicArn', { value: topic.topicArn });

  function alarm(id: string, metric: cw.IMetric, description: string, threshold = 1) {
    const alert = new cw.Alarm(stack, id, {
      alarmName: 'torioki-staging-' + id,
      alarmDescription: description,
      metric, threshold, evaluationPeriods: 1,
      comparisonOperator: cw.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cw.TreatMissingData.NOT_BREACHING,
    });
    alert.addAlarmAction(new SnsAction(topic));
  }
  return { stack, alarm };
}

export function createMonitoringStacks(app: App, account: string) {
  const tokyo = monitoringStack(app, account, 'ToriokiStagingMonitoring', stageRegion);
  const api = (metricName: string, statistic = 'Sum') => new cw.Metric({
    namespace: 'AWS/Lambda', dimensionsMap: { FunctionName: stagingApiName },
    metricName, statistic, period,
  });
  tokyo.alarm('Api5xx', api('Url5xxCount'), 'Function URL 5xx. Check /aws/lambda/torioki-staging-api for INTERNAL_ERROR.');
  tokyo.alarm('LambdaErrors', api('Errors'), 'Check runtime exceptions and timeouts in /aws/lambda/torioki-staging-api.');
  tokyo.alarm('LambdaThrottles', api('Throttles'), 'Check regional Lambda concurrency and invocation volume.');
  tokyo.alarm('LambdaSlow', api('Duration', 'Maximum'), 'Execution reached 3s of the 10s timeout. Check REPORT and downstream latency.', 3000);

  for (const metricName of ['ReadThrottleEvents', 'WriteThrottleEvents']) {
    tokyo.alarm(metricName, new cw.Metric({
      namespace: 'AWS/DynamoDB', dimensionsMap: { TableName: stagingDataName },
      metricName, statistic: 'Sum', period,
    }), 'Check DynamoDB throttling reasons, hot keys and account limits on torioki-staging-data.');
  }

  // CloudFront publishes global distribution metrics only in us-east-1.
  const edge = monitoringStack(app, account, 'ToriokiStagingEdgeMonitoring', 'us-east-1');
  const distribution = new CfnParameter(edge.stack, 'DistributionId', {
    type: 'String', allowedPattern: '[A-Z0-9]+',
  });
  const cdn = (metricName: string, statistic: string) => new cw.Metric({
    namespace: 'AWS/CloudFront', metricName, statistic, period,
    dimensionsMap: { DistributionId: distribution.valueAsString, Region: 'Global' },
  });
  edge.alarm('CloudFront5xx', cdn('5xxErrorRate', 'Average'),
    'Check CloudFront origin failures, Lambda URL and S3 availability.', 1);
  edge.alarm('CloudFront4xx', new cw.MathExpression({
    expression: 'IF(requests >= 20, rate, 0)', period,
    usingMetrics: { requests: cdn('Requests', 'Sum'), rate: cdn('4xxErrorRate', 'Average') },
  }), 'Check missing assets, origin access and API authorization failures.', 25);
  return [tokyo.stack, edge.stack];
}

export function renderMonitoring(account: string) {
  return createMonitoringStacks(new App({ autoSynth: false }), account)
    .map(stack => ({ region: stack.region, template: Template.fromStack(stack) }));
}
