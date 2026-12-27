import { createMonitoringAccessStack } from './monitoring-access.js';
import { App, Tags } from 'aws-cdk-lib';
import { createCodexStagingAccessStack } from './codex-staging-access.js';
import { createMonitoringStacks } from './monitoring.js';
import { createFoundationStack } from './foundation.js';
import { applicationTag, createStagingStack } from './staging.js';

const app = new App();
Tags.of(app).add(applicationTag.key, applicationTag.value);
Tags.of(app).add('environment', 'develop');
const account = process.env.TORIOKI_AWS_ACCOUNT ?? '000000000000';
createFoundationStack(app, {
  account,
  repository: process.env.TORIOKI_GITHUB_REPOSITORY ?? process.env.GITHUB_REPOSITORY ?? 'gengen0719/torioki-app',
  existingOidcProvider: process.env.TORIOKI_GITHUB_OIDC === 'existing',
  frontendDistributionId: process.env.TORIOKI_FRONTEND_DISTRIBUTION_ID || undefined,
});
createStagingStack(app, {
  account,
  channelId: process.env.TORIOKI_LINE_CHANNEL_ID ?? '000000',
  shareOrigin: process.env.TORIOKI_SHARE_ORIGIN,
});
createCodexStagingAccessStack(app, account);
createMonitoringStacks(app, account);
createMonitoringAccessStack(app, account);
