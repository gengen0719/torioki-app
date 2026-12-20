import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

// Exercise the real approval path without AWS credentials, a CDK build or a deployment.
function approval(upload: string) {
  const script = fileURLToPath(new URL('../../../infrastructure/scripts/deploy-monitoring.sh', import.meta.url));
  return spawnSync('bash', ['-c', `
    GITHUB_STEP_SUMMARY=$(mktemp) || exit 2
    trap 'cat "$GITHUB_STEP_SUMMARY"; rm -f "$GITHUB_STEP_SUMMARY"' EXIT
    npm() { return 0; }
    sleep() { exit 0; }
    aws() {
      case "$1 $2 $4" in
        "sts get-caller-identity "*) echo 123456789012 ;;
        "cloudformation describe-stacks ToriokiStaging")
          echo '[{"OutputKey":"FrontendDistributionId","OutputValue":"E123"},
                 {"OutputKey":"FrontendBucket","OutputValue":"torioki-staging-web-123456789012"},
                 {"OutputKey":"MonitoringApprovalPrefix","OutputValue":"_monitoring-approval/"}]' ;;
        "cloudformation describe-stacks ToriokiStagingMonitoring") echo AccessDenied >&2; return 1 ;;
        "s3api put-object torioki-staging-web-123456789012") echo "$UPLOAD" ;;
        *) exit 2 ;;
      esac
    }
    source "$1"
  `, 'approval-test', script], {
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH, UPLOAD: upload,
      GITHUB_SHA: 'abc', GITHUB_RUN_ID: '123', GITHUB_RUN_ATTEMPT: '1',
      TORIOKI_AWS_ACCOUNT: '123456789012', TORIOKI_EXECUTION_ROLE: 'role/execution', TORIOKI_DEPLOY_ROLE: 'role/deploy',
    },
  });
}

it('pins the approval URL to the version returned by PutObject, including reserved characters', () => {
  const result = approval('{"VersionId":"a+b/c="}');
  expect(result.status, result.stderr).toBe(0);
  // The runner decodes escaped workflow commands once, outside the two URL layers.
  const notice = result.stdout.match(/::notice .*?::(https:\/\/\S+)/)![1]
    .replaceAll('%0D', '\r').replaceAll('%0A', '\n').replaceAll('%25', '%');
  const summary = result.stdout.match(/\]\((https:\/\/\S+)\)/)![1];
  expect(notice).toBe(summary);
  const link = new URL(notice);
  const params = new URLSearchParams(link.hash.split('?')[1]);
  const template = new URL(params.get('templateURL')!);
  expect(template.pathname).toBe('/_monitoring-approval/abc-123-1.json');
  expect(template.searchParams.get('versionId')).toBe('a+b/c=');
});

it.each(['{}', '{"VersionId":null}', '{"VersionId":""}', '{"VersionId":"null"}'])(
  'refuses a mutable approval link for %s', upload => {
    const result = approval(upload);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('S3 did not return a version ID');
    expect(result.stdout).not.toContain('quickcreate');
  },
);
