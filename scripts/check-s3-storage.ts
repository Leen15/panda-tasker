import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  S3Client,
  CreateBucketCommand,
  DeleteBucketCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';
import { S3StorageProvider } from '../src/services/storage/storage-provider.js';

// Explicit opt-in smoke check against the local Compose MinIO, never an AWS endpoint.
const endpoint = process.env.S3_ENDPOINT;
if (!endpoint || !['127.0.0.1', 'localhost'].includes(new URL(endpoint).hostname)) {
  throw new Error('This check requires a localhost S3_ENDPOINT');
}
const client = new S3Client({
  endpoint,
  region: process.env.S3_REGION ?? 'us-east-1',
  forcePathStyle: true,
});
const bucket = `e2e-panda-m3-${randomUUID()}`;
await client.send(new CreateBucketCommand({ Bucket: bucket }));
const storage = new S3StorageProvider(client, bucket);
const key = randomUUID();
try {
  const data = Buffer.from('E2E S3-compatible attachment\n');
  await storage.put(key, data, 'text/plain');
  const stream = await storage.get(key);
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
  assert.deepEqual(Buffer.concat(chunks), data);
  await storage.delete(key);
  await storage.delete(key);
  const remaining = await client.send(new ListObjectsV2Command({ Bucket: bucket }));
  assert.equal(remaining.KeyCount, 0);
  console.log('MinIO S3: upload, exact-byte download, idempotent delete PASS; bucket empty');
} finally {
  await storage.delete(key);
  await client.send(new DeleteBucketCommand({ Bucket: bucket }));
  client.destroy();
}
