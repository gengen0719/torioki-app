import { describe, expect, it } from 'vitest';
import { renderStaging } from '../../../infrastructure/src/staging.js';

const { template } = renderStaging({ account: '123456789012', channelId: '123456' });
const resources = Object.values(template.Resources) as Array<{ Type: string; Properties: Record<string, unknown> }>;
const resource = (type: string) => resources.find(item => item.Type === type)?.Properties;

describe('ステージングのLIFF配信', () => {
  it('画面バケットを非公開にする', () => expect(resource('AWS::S3::Bucket')).toMatchObject({
    PublicAccessBlockConfiguration: { BlockPublicAcls: true, BlockPublicPolicy: true },
  }));
  it('専用CloudFrontから配信する', () => expect(resource('AWS::CloudFront::Distribution')).toBeDefined());
  it('stores event images in the existing frontend bucket with a prefix-scoped Lambda policy', () => {
    const buckets = Object.entries(template.Resources).filter(([, item]) =>
      (item as { Type: string }).Type === 'AWS::S3::Bucket');
    expect(buckets).toHaveLength(1);
    const [bucket] = buckets[0];
    expect(resource('AWS::Lambda::Function')).toMatchObject({
      Environment: { Variables: { IMAGE_BUCKET: { Ref: bucket }, IMAGE_PREFIX: 'event-images/' } },
    });
    const policies = resources.filter(item => item.Type === 'AWS::IAM::Policy');
    const statements = policies.flatMap(item => (item.Properties.PolicyDocument as { Statement: { Action: string | string[]; Resource: unknown }[] }).Statement);
    expect(statements.filter(item => item.Action.includes('s3:PutObject'))).toEqual([{
      Action: 's3:PutObject',
      Effect: 'Allow',
      Resource: { 'Fn::Join': ['', [{ 'Fn::GetAtt': [bucket, 'Arn'] }, '/event-images/*']] },
    }]);
    expect(statements.filter(item => item.Action.includes('s3:DeleteObject'))).toEqual([{
      Action: 's3:DeleteObject',
      Effect: 'Allow',
      Resource: { 'Fn::Join': ['', [{ 'Fn::GetAtt': [bucket, 'Arn'] }, '/event-images/*']] },
    }]);
  });
  it('CloudFrontからだけIAM認証付きの関数URLへアクセスさせる', () => {
    expect(resource('AWS::Lambda::Url')).toMatchObject({ AuthType: 'AWS_IAM' });
    expect(resources.filter(item => item.Type === 'AWS::Lambda::Permission').map(item => item.Properties))
      .toEqual(expect.arrayContaining(['lambda:InvokeFunctionUrl', 'lambda:InvokeFunction'].map(Action =>
        expect.objectContaining({ Action, Principal: 'cloudfront.amazonaws.com', SourceArn: expect.anything() }),
      )));
    expect(resources.some(item => item.Type.startsWith('AWS::ApiGateway'))).toBe(false);
  });
  it('APIをキャッシュせず、SPA書き換えと分離する', () => {
    expect(resource('AWS::CloudFront::Distribution')).toMatchObject({
      DistributionConfig: {
        CacheBehaviors: [expect.objectContaining({
          PathPattern: '/api/v1/*',
          CachePolicyId: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad',
          AllowedMethods: expect.arrayContaining(['PUT', 'DELETE']),
        })],
      },
    });
  });
  it('画面URLとバケットをデプロイに渡す', () => expect(template.Outputs).toMatchObject({
    FrontendOrigin: expect.anything(), FrontendBucket: expect.anything(),
  }));
  it('既存のアプリ用バケットへの操作は追加しない', () => expect(JSON.stringify(template)).not.toContain('housework-calendar'));
  it('招待一覧のScanを専用テーブルに限定する', () => {
    const policies = resources.filter(item => item.Type === 'AWS::IAM::Policy');
    const statements = policies.flatMap(item => (item.Properties.PolicyDocument as { Statement: { Action: string[]; Resource: unknown }[] }).Statement);
    expect(statements.filter(item => item.Action.includes('dynamodb:Scan'))).toEqual([
      expect.objectContaining({ Resource: { 'Fn::GetAtt': [expect.stringMatching(/^Data/), 'Arn'] } }),
    ]);
  });
});
