import { describe, expect, it } from 'vitest';
import { renderStaging } from '../../../infrastructure/src/staging.js';

describe('Tokyo staging stack', () => {
  const { template } = renderStaging({
    account: '123456789012',
    channelId: '123456',
    shareOrigin: 'https://staging.example.test',
  });
  const resources = Object.values(template.Resources) as Array<{ Type: string; Properties: Record<string, any> }>;
  const find = (type: string) => resources.find(resource => resource.Type === type)!.Properties;

  it('creates an on-demand table without PITR or TTL', () => {
    expect(find('AWS::DynamoDB::Table')).toMatchObject({ BillingMode: 'PAY_PER_REQUEST' });
    expect(find('AWS::DynamoDB::Table')).not.toHaveProperty('PointInTimeRecoverySpecification');
    expect(find('AWS::DynamoDB::Table')).not.toHaveProperty('TimeToLiveSpecification');
  });
  it('versions approval templates and denies CloudFront access to every version', () => {
    expect(find('AWS::S3::Bucket').VersioningConfiguration).toEqual({ Status: 'Enabled' });
    const prefix = template.Outputs.MonitoringApprovalPrefix.Value;
    expect(prefix).toBe('_monitoring-approval/');
    expect(find('AWS::S3::BucketPolicy').PolicyDocument.Statement).toContainEqual(expect.objectContaining({
      Effect: 'Deny', Principal: { Service: 'cloudfront.amazonaws.com' },
      Action: ['s3:GetObject', 's3:GetObjectVersion'],
      Resource: { 'Fn::Join': ['', [expect.anything(), '/' + prefix + '*']] },
    }));
  });
  it('limits the session key parameter grant to the stage-specific name', () => {
    const serialized = JSON.stringify(template);
    expect(serialized).toContain('parameter/torioki/staging/session-key');
    expect(serialized).not.toContain('ssm:GetParametersByPath');
  });
  it('sets the intended Lambda memory and timeout', () => {
    expect(find('AWS::Lambda::Function')).toMatchObject({ MemorySize: 256, Timeout: 10, Runtime: 'nodejs22.x' });
  });
  it('retains Lambda logs for seven days without a separate API access log', () => {
    expect(resources.filter(resource => resource.Type === 'AWS::Logs::LogGroup')
      .map(resource => resource.Properties.RetentionInDays)).toEqual([7]);
  });
  it('has no dependency on the default CDK bootstrap roles', () => {
    expect(JSON.stringify(template)).not.toContain('hnb659fds');
  });
});
