import { describe, expect, it } from 'vitest';
import { renderCodexStagingAccess } from '../../../infrastructure/src/codex-staging-access.js';

describe('Staging read-only OIDC access', () => {
  const account = '123456789012';
  const stagingDevinOrgId = '11111111-2222-4333-8444-555555555555';
  const { Parameters, Conditions, Resources, Outputs } = renderCodexStagingAccess(account, { stagingDevinOrgId });
  const [roleId] = Outputs.CodexStagingReadOnlyRoleArn.Value['Fn::GetAtt'];
  const role = Resources[roleId].Properties;
  const statements = role.AssumeRolePolicyDocument.Statement;

  it('does not require access to a CDK bootstrap parameter from CloudFormation', () => {
    expect(Parameters.BootstrapVersion).toBeUndefined();
  });

  it.each([{}, { stagingDevinOrgId: '' }])('keeps only Codex for %j', context => {
    const disabled = renderCodexStagingAccess(account, context);
    expect(disabled.Resources.DevinOidcProvider).toBeUndefined();
    expect(disabled.Resources[roleId].Properties.AssumeRolePolicyDocument.Statement).toEqual([statements[0]]);
    expect(role.RoleName).toBe('torioki-codex-staging-read-only');
    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatchObject({
      Action: 'sts:AssumeRoleWithWebIdentity',
      Condition: { StringEquals: {
        'auth.openai.com:aud': 'sts.amazonaws.com',
        'auth.openai.com:sub': { 'Fn::Join': ['', ['oai:v1:oic:', { Ref: 'CodexConnectionId' }]] },
      } },
    });
  });

  it.each(['*', 'org_id:other', ' '])('rejects invalid organization ID %j', value => {
    expect(() => renderCodexStagingAccess(account, { stagingDevinOrgId: value })).toThrow(/stagingDevinOrgId/);
  });

  it('only trusts the selected Devin organization and the STS audience', () => {
    expect(statements[1]).toEqual({
      Action: 'sts:AssumeRoleWithWebIdentity',
      Effect: 'Allow',
      Principal: { Federated: { 'Fn::If': [
        'CreateDevinOidcProvider',
        { 'Fn::GetAtt': ['DevinOidcProvider', 'Arn'] },
        { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':iam::123456789012:oidc-provider/app.devin.ai']] },
      ] } },
      Condition: { StringEquals: {
        'app.devin.ai:aud': 'sts.amazonaws.com',
        'app.devin.ai:sub': 'org_id:' + stagingDevinOrgId,
      } },
    });
  });

  it('reuses a shared provider unless creation is explicitly requested with an organization ID', () => {
    expect(Parameters.DevinOidcProviderMode).toMatchObject({ Default: 'existing', AllowedValues: ['existing', 'create'] });
    expect(Conditions.CreateDevinOidcProvider).toEqual({
      'Fn::Equals': [{ Ref: 'DevinOidcProviderMode' }, 'create'],
    });
    expect(Resources.DevinOidcProvider).toMatchObject({
      Type: 'AWS::IAM::OIDCProvider',
      Condition: 'CreateDevinOidcProvider',
      Properties: { Url: 'https://app.devin.ai', ClientIdList: ['sts.amazonaws.com'] },
    });
  });
});
