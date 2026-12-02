import { App, BootstraplessSynthesizer, CfnOutput, CfnParameter, Duration, Stack, aws_apigatewayv2 as api, aws_dynamodb as dynamo, aws_iam as iam, aws_lambda as lambda, aws_logs as logs, aws_s3 as s3 } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';

export const stageRegion = 'ap-northeast-1';
export const stackName = 'ToriokiStaging';
export const sessionParameter = '/torioki/staging/session-key';

interface StageProps {
  account: string;
  channelId: string;
  shareOrigin?: string;
}

export function createStagingStack(app: App, props: StageProps) {
  if (!/^\d{12}$/.test(props.account) || !/^\d+$/.test(props.channelId)) throw new Error('Specify AWS account and LINE channel ID');
  const origin = props.shareOrigin ? new URL(props.shareOrigin) : undefined;
  if (origin && (origin.protocol !== 'https:' || origin.origin !== props.shareOrigin)) {
    throw new Error('Share origin must be an HTTPS origin without a path');
  }

  const stack = new Stack(app, stackName, {
    env: { account: props.account, region: stageRegion },
    synthesizer: new BootstraplessSynthesizer(),
  });

  const artifactBucketName = new CfnParameter(stack, 'ArtifactBucket', { type: 'String' });
  const artifactKey = new CfnParameter(stack, 'ArtifactKey', { type: 'String' });
  const artifactBucket = s3.Bucket.fromBucketName(stack, 'ArtifactStore', artifactBucketName.valueAsString);

  const table = new dynamo.Table(stack, 'Data', {
    tableName: 'torioki-staging-data',
    partitionKey: { name: 'pk', type: dynamo.AttributeType.STRING },
    sortKey: { name: 'sk', type: dynamo.AttributeType.STRING },
    billingMode: dynamo.BillingMode.PAY_PER_REQUEST,
    encryption: dynamo.TableEncryption.AWS_MANAGED,
  });

  const appLog = new logs.LogGroup(stack, 'AppLogs', {
    logGroupName: '/aws/lambda/torioki-staging-api', retention: logs.RetentionDays.ONE_WEEK,
  });
  const accessLog = new logs.LogGroup(stack, 'AccessLogs', {
    logGroupName: '/aws/apigateway/torioki-staging', retention: logs.RetentionDays.ONE_WEEK,
  });

  const apiRole = new iam.Role(stack, 'ApiRuntimeRole', {
    roleName: 'torioki-staging-api-runtime',
    assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
  });
  appLog.grantWrite(apiRole);
  const fn = new lambda.Function(stack, 'Api', {
    functionName: 'torioki-staging-api',
    handler: 'handler.handler',
    runtime: lambda.Runtime.NODEJS_22_X,
    code: lambda.Code.fromBucket(artifactBucket, artifactKey.valueAsString),
    logGroup: appLog,
    role: apiRole,
    memorySize: 256,
    timeout: Duration.seconds(10),
    environment: {
      TABLE_NAME: table.tableName,
      LINE_CHANNEL_ID: props.channelId,
      SESSION_KEY_PARAMETER: sessionParameter,
      ...(origin ? { SHARE_ORIGIN: origin.origin } : {}),
    },
  });

  fn.addToRolePolicy(new iam.PolicyStatement({
    actions: [
      'dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:UpdateItem', 'dynamodb:PutItem', 'dynamodb:ConditionCheckItem',
    ],
    resources: [table.tableArn],
  }));
  fn.addToRolePolicy(new iam.PolicyStatement({
    actions: ['ssm:GetParameter'],
    resources: [stack.formatArn({ service: 'ssm', resource: 'parameter', resourceName: sessionParameter.slice(1) })],
  }));

  const http = new api.HttpApi(stack, 'Https', {
    apiName: 'torioki-staging',
    createDefaultStage: false,
    corsPreflight: origin ? {
      allowOrigins: [origin.origin],
      allowHeaders: ['authorization', 'content-type'],
      allowMethods: [api.CorsHttpMethod.GET, api.CorsHttpMethod.POST, api.CorsHttpMethod.PATCH],
    } : undefined,
  });

  const integration = new api.CfnIntegration(stack, 'LambdaIntegration', {
    apiId: http.apiId, integrationType: 'AWS_PROXY', integrationUri: fn.functionArn, payloadFormatVersion: '2.0',
  });
  const route = new api.CfnRoute(stack, 'ApiRoute', {
    apiId: http.apiId, routeKey: 'ANY /api/v1/{proxy+}', target: 'integrations/' + integration.ref,
  });
  const stage = new api.CfnStage(stack, 'ApiStage', {
    apiId: http.apiId, stageName: '$default', autoDeploy: true,
    defaultRouteSettings: { throttlingBurstLimit: 20, throttlingRateLimit: 10 },
    accessLogSettings: {
      destinationArn: accessLog.logGroupArn,
      format: '{"requestId":"$context.requestId","route":"$context.routeKey","status":$context.status,"time":"$context.requestTime"}',
    },
  });
  stage.addResourceDependency(route);
  fn.addPermission('StageInvoke', {
    principal: new iam.ServicePrincipal('apigateway.amazonaws.com'),
    sourceArn: http.arnForExecuteApi(),
  });

  new CfnOutput(stack, 'ApiEndpoint', { value: http.apiEndpoint });
  return stack;
}

export function renderStaging(props: StageProps) {
  const stack = createStagingStack(new App({ autoSynth: false }), props);
  return { template: Template.fromStack(stack).toJSON() };
}
