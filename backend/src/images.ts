import { randomUUID } from 'node:crypto';
import { DeleteObjectCommand, PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import { ApiError } from './events.js';

const maxBytes = 2 * 1024 * 1024;
const webpMarker = Buffer.from('WEBP');
const formats = {
  'image/jpeg': { extension: 'jpg', magic: Buffer.from([0xff, 0xd8, 0xff]) },
  'image/png': { extension: 'png', magic: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  'image/webp': { extension: 'webp', magic: Buffer.from('RIFF') },
} as const;

export interface ImageStore {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  prefix: string;
}

export function createImageStore(client: S3Client, bucket: string, prefix: string): ImageStore {
  return {
    prefix,
    async put(key, body, contentType) {
      await client.send(new PutObjectCommand({
        Bucket: bucket, Key: key, Body: body, ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }));
    },
    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}

export async function deleteEventImage(store: ImageStore, bandId: string, imageUrl: string) {
  const pathPrefix = '/' + store.prefix + bandId + '/';
  if (!imageUrl.startsWith(pathPrefix)) return;
  const filename = imageUrl.slice(pathPrefix.length);
  const match = /^[\w-]+\.(?:jpe?g|png|webp)$/.exec(filename);
  if (match?.[0] !== filename) return;
  await store.delete(imageUrl.slice(1));
}

export async function uploadEventImage(store: ImageStore, bandId: string, input: Record<string, unknown>) {
  const { contentType, data } = input;
  const invalid = () => new ApiError(400, 'INVALID_IMAGE', 'A JPEG, PNG or WebP image of up to 2 MiB is required');
  if (typeof contentType !== 'string' || !Object.hasOwn(formats, contentType)
    || typeof data !== 'string' || !data || data.length > Math.ceil(maxBytes / 3) * 4) throw invalid();
  const body = Buffer.from(data, 'base64');
  const format = formats[contentType as keyof typeof formats];
  if (body.length > maxBytes || body.toString('base64') !== data
    || !body.subarray(0, format.magic.length).equals(format.magic)
    || (contentType === 'image/webp' && !body.subarray(8, 12).equals(webpMarker))) throw invalid();
  const key = store.prefix + bandId + '/' + randomUUID() + '.' + format.extension;
  await store.put(key, body, contentType);
  return { imageUrl: '/' + key };
}
