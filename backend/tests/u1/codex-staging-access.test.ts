import { describe, expect, it } from 'vitest';
import { renderCodexStagingAccess } from '../../../infrastructure/src/codex-staging-access.js';

describe('Staging read-only OIDC access', () => {
  const { Parameters, Conditions, Resources, Outputs } = renderCodexStagingAccess('123456789012');
  const [roleId] = Outputs.CodexStagingReadOnlyRoleArn.Value['Fn::GetAtt'];
  const role = Resources[roleId].Properties;
  const statements = role.AssumeRolePolicyDocument.Statement;

  it('keeps the original role and Codex connection when Devin is disabled', () => {
    expect(role.RoleName).toBe('torioki-codex-staging-read-only');
    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatchObject({
      Action: 'sts:AssumeRoleWithWebIdentity',
      Condition: { StringEquals: {
        'auth.openai.com:aud': 'sts.amazonaws.com',
        'auth.openai.com:sub': { 'Fn::Join': ['', ['oai:v1:oic:', { Ref: 'CodexConnectionId' }]] },
      } },
    });
    expect(Parameters.DevinOrgId.Default).toBe('');
    expect(Conditions.EnableDevin).toEqual({ 'Fn::Not': [{ 'Fn::Equals': [{ Ref: 'DevinOrgId' }, ''] }] });
    expect(statements[1]['Fn::If']).toEqual(['EnableDevin', expect.any(Object), { Ref: 'AWS::NoValue' }]);
  });

  it('only trusts the selected Devin organization and the STS audience', () => {
    const pattern = new RegExp('^' + Parameters.DevinOrgId.AllowedPattern + '$');
    expect('11111111-2222-4333-8444-555555555555').toMatch(pattern);
    for (const invalid of ['*', 'org_id:other', ' ']) expect(invalid).not.toMatch(pattern);
    expect(statements[1]['Fn::If'][1]).toEqual({
      Action: 'sts:AssumeRoleWithWebIdentity',
      Effect: 'Allow',
      Principal: { Federated: { 'Fn::If': [
        'CreateDevinOidcProvider',
        { 'Fn::GetAtt': ['DevinOidcProvider', 'Arn'] },
        { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':iam::123456789012:oidc-provider/app.devin.ai']] },
      ] } },
      Condition: { StringEquals: {
        'app.devin.ai:aud': 'sts.amazonaws.com',
        'app.devin.ai:sub': { 'Fn::Join': ['', ['org_id:', { Ref: 'DevinOrgId' }]] },
      } },
    });
  });

  it('reuses a shared provider unless creation is explicitly requested with an organization ID', () => {
    expect(Parameters.DevinOidcProviderMode).toMatchObject({ Default: 'existing', AllowedValues: ['existing', 'create'] });
    expect(Conditions.CreateDevinOidcProvider).toEqual({
      'Fn::And': [{ Condition: 'EnableDevin' }, { 'Fn::Equals': [{ Ref: 'DevinOidcProviderMode' }, 'create'] }],
    });
    expect(Resources.DevinOidcProvider).toMatchObject({
      Type: 'AWS::IAM::OIDCProvider',
      Condition: 'CreateDevinOidcProvider',
      Properties: { Url: 'https://app.devin.ai', ClientIdList: ['sts.amazonaws.com'] },
    });
  });
});
