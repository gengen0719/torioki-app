import { App, BootstraplessSynthesizer, CfnOutput, CfnParameter, Duration, Stack, aws_dynamodb as dynamo, aws_iam as iam, aws_lambda as lambda, aws_logs as logs, aws_s3 as s3 } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { AllowedMethods, CachePolicy, Distribution, Function as EdgeFunction, FunctionCode, FunctionEventType, OriginRequestPolicy, ViewerProtocolPolicy } from 'aws-cdk-lib/aws-cloudfront';
import { FunctionUrlOrigin, S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';

export const stageRegion = 'ap-northeast-1';
export const stackName = 'ToriokiStaging';
export const stagingApiName = 'torioki-staging-api';
export const stagingDataName = 'torioki-staging-data';
export const stagingRuntimeRoleName = 'torioki-staging-api-runtime';
export const stagingRuntimeBoundaryName = 'torioki-staging-api-runtime-boundary';
export const stagingImagePrefix = 'event-images/';
export const sessionParameter = '/torioki/staging/session-key';
export const applicationTag = { key: 'application', value: 'gengen0719:torioki-app' };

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
  // This bucket is updated by the staging workflow, unlike the bootstrap artifact store.
  const approvalPrefix = '_monitoring-approval/';
  const frontendBucket = new s3.Bucket(stack, 'Frontend', {
    bucketName: 'torioki-staging-web-' + props.account,
    blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
    encryption: s3.BucketEncryption.S3_MANAGED,
    enforceSSL: true,
    versioned: true,
    lifecycleRules: [{
      prefix: approvalPrefix, expiration: Duration.days(7), noncurrentVersionExpiration: Duration.days(1),
    }],
  });
  frontendBucket.addToResourcePolicy(new iam.PolicyStatement({
    effect: iam.Effect.DENY,
    principals: [new iam.ServicePrincipal('cloudfront.amazonaws.com')],
    actions: ['s3:GetObject', 's3:GetObjectVersion'],
    resources: [frontendBucket.arnForObjects(approvalPrefix + '*')],
  }));
  new CfnOutput(stack, 'MonitoringApprovalPrefix', { value: approvalPrefix });
  const table = new dynamo.Table(stack, 'Data', {
    tableName: stagingDataName,
    partitionKey: { name: 'pk', type: dynamo.AttributeType.STRING },
    sortKey: { name: 'sk', type: dynamo.AttributeType.STRING },
    billingMode: dynamo.BillingMode.PAY_PER_REQUEST,
    encryption: dynamo.TableEncryption.AWS_MANAGED,
  });

  const appLog = new logs.LogGroup(stack, 'AppLogs', {
    logGroupName: '/aws/lambda/' + stagingApiName, retention: logs.RetentionDays.ONE_WEEK,
  });
  const apiRole = new iam.Role(stack, 'ApiRuntimeRole', {
    roleName: stagingRuntimeRoleName,
    assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    permissionsBoundary: iam.ManagedPolicy.fromManagedPolicyName(stack, 'ApiRuntimeBoundary', stagingRuntimeBoundaryName),
  });
  appLog.grantWrite(apiRole);
  const fn = new lambda.Function(stack, 'Api', {
    functionName: stagingApiName,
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
      SHARE_ORIGIN: origin?.origin ?? '',
      IMAGE_BUCKET: frontendBucket.bucketName,
      IMAGE_PREFIX: stagingImagePrefix,
    },
  });

  fn.addToRolePolicy(new iam.PolicyStatement({
    actions: ['s3:PutObject'],
    resources: [frontendBucket.arnForObjects(stagingImagePrefix + '*')],
  }));
  fn.addToRolePolicy(new iam.PolicyStatement({
    actions: ['s3:DeleteObject'],
    resources: [frontendBucket.arnForObjects(stagingImagePrefix + '*')],
  }));
  fn.addToRolePolicy(new iam.PolicyStatement({
    actions: [
      'dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:Scan', 'dynamodb:UpdateItem', 'dynamodb:PutItem', 'dynamodb:DeleteItem', 'dynamodb:ConditionCheckItem',
    ],
    resources: [table.tableArn],
  }));
  fn.addToRolePolicy(new iam.PolicyStatement({
    actions: ['ssm:GetParameter'],
    resources: [stack.formatArn({ service: 'ssm', resource: 'parameter', resourceName: sessionParameter.slice(1) })],
  }));

  const functionUrl = fn.addFunctionUrl({ authType: lambda.FunctionUrlAuthType.AWS_IAM });
  const spaRewrite = new EdgeFunction(stack, 'SpaRewrite', {
    functionName: 'ToriokiStagingSpaRewrite',
    code: FunctionCode.fromInline(String.raw`
function handler(event) {
  var request = event.request;
  if (/^\/(events|invitations|admin|attendee)(\/|$)/.test(request.uri)) request.uri = '/index.html';
  return request;
}
`),
  });
  const apiHeaders = new EdgeFunction(stack, 'ApiHeaders', {
    functionName: 'ToriokiStagingApiHeaders',
    code: FunctionCode.fromInline(`
function handler(event) {
  var request = event.request;
  var headers = request.headers;
  // CloudFront uses Authorization to sign the Lambda origin request.
  delete headers['x-torioki-authorization'];
  if (headers.authorization) {
    headers['x-torioki-authorization'] = headers.authorization;
    delete headers.authorization;
  }
  headers['x-torioki-viewer-host'] = headers.host;
  return request;
}
`),
  });
  const frontend = new Distribution(stack, 'FrontendDistribution', {
    defaultRootObject: 'index.html',
    defaultBehavior: {
      origin: S3BucketOrigin.withOriginAccessControl(frontendBucket),
      viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      functionAssociations: [{ function: spaRewrite, eventType: FunctionEventType.VIEWER_REQUEST }],
    },
    additionalBehaviors: {
      '/api/v1/*': {
        origin: FunctionUrlOrigin.withOriginAccessControl(functionUrl),
        viewerProtocolPolicy: ViewerProtocolPolicy.HTTPS_ONLY,
        allowedMethods: AllowedMethods.ALLOW_ALL,
        cachePolicy: CachePolicy.CACHING_DISABLED,
        originRequestPolicy: OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        functionAssociations: [{ function: apiHeaders, eventType: FunctionEventType.VIEWER_REQUEST }],
      },
    },
  });
  const frontendOrigin = 'https://' + frontend.distributionDomainName;

  new CfnOutput(stack, 'ApiEndpoint', { value: frontendOrigin });
  new CfnOutput(stack, 'FrontendOrigin', { value: frontendOrigin });
  new CfnOutput(stack, 'FrontendBucket', { value: frontendBucket.bucketName });
  new CfnOutput(stack, 'FrontendDistributionId', { value: frontend.distributionId });
  return stack;
}

export function renderStaging(props: StageProps) {
  const stack = createStagingStack(new App({ autoSynth: false }), props);
  return { template: Template.fromStack(stack).toJSON() };
}
