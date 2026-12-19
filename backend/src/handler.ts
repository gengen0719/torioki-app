import type { LambdaFunctionURLHandler } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm';
import { S3Client } from '@aws-sdk/client-s3';
import { createApi } from './api.js';
import { createLineVerifier, createSessionService } from './auth.js';
import { createDynamoStore } from './store.js';
import { createImageStore } from './images.js';

async function loadApi() {
  const { TABLE_NAME, SESSION_KEY_PARAMETER, LINE_CHANNEL_ID, SHARE_ORIGIN, IMAGE_BUCKET, IMAGE_PREFIX } = process.env;
  if (!TABLE_NAME || !SESSION_KEY_PARAMETER || !LINE_CHANNEL_ID) throw new Error('Missing runtime configuration');
  const parameter = await new SSMClient({}).send(
    new GetParameterCommand({ Name: SESSION_KEY_PARAMETER, WithDecryption: true }),
  );
  if (!parameter.Parameter?.Value) throw new Error('Missing session key');
  return createApi({
    store: createDynamoStore(DynamoDBDocumentClient.from(new DynamoDBClient({ maxAttempts: 1 })), TABLE_NAME),
    imageStore: IMAGE_BUCKET && IMAGE_PREFIX ? createImageStore(new S3Client({}), IMAGE_BUCKET, IMAGE_PREFIX) : undefined,
    sessions: createSessionService(parameter.Parameter.Value),
    verifyLine: createLineVerifier(LINE_CHANNEL_ID),
    now: Date.now,
    log: entry => console.error(JSON.stringify(entry)),
    shareOrigin: SHARE_ORIGIN,
  });
}

let api: ReturnType<typeof loadApi> | undefined;

export const handler: LambdaFunctionURLHandler = async event => {
  try {
    api ??= loadApi();
    const viewerHost = event.headers['x-torioki-viewer-host'];
    return await (await api)({
      method: event.requestContext.http.method,
      path: event.rawPath,
      query: event.rawQueryString,
      authorization: event.headers['x-torioki-authorization'],
      shareOrigin: viewerHost && /^[a-z0-9.-]+$/i.test(viewerHost) ? 'https://' + viewerHost : undefined,
      body: event.isBase64Encoded && event.body ? Buffer.from(event.body, 'base64').toString() : event.body,
      requestId: event.requestContext.requestId,
    });
  } catch {
    api = undefined;
    console.error(JSON.stringify({
      requestId: event.requestContext.requestId, operation: 'configuration', outcome: 'INTERNAL_ERROR', timestamp: new Date().toISOString(),
    }));
    return {
      statusCode: 500,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      body: JSON.stringify({ code: 'INTERNAL_ERROR', message: 'The operation could not be completed' }),
    };
  }
};
