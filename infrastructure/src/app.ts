import { App } from 'aws-cdk-lib';
import { createStagingStack } from './staging.js';

const app = new App();
createStagingStack(app, {
  account: process.env.TORIOKI_AWS_ACCOUNT ?? '000000000000',
  channelId: process.env.TORIOKI_LINE_CHANNEL_ID ?? '000000',
  shareOrigin: process.env.TORIOKI_SHARE_ORIGIN,
});
