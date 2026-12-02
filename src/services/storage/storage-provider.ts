import { Readable } from 'node:stream';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';

export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');
export interface StorageProvider {
  put(key: string, body: Buffer, mimeType: string): Promise<void>;
  get(key: string): Promise<Readable>;
  delete(key: string): Promise<void>;
}

export class LocalStorageProvider implements StorageProvider {
  private readonly directory: string;
  constructor(directory: string) {
    this.directory = resolve(directory);
  }
  private path(key: string): string {
    if (!/^[a-f0-9-]{36}$/.test(key)) throw new Error('Invalid storage key');
    return join(this.directory, key);
  }
  async put(key: string, body: Buffer): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    await writeFile(this.path(key), body, { flag: 'wx', mode: 0o600 });
  }
  async get(key: string): Promise<Readable> {
    // Open before returning so missing files produce an application error, not a broken response.
    return Readable.from(await readFile(this.path(key)));
  }
  async delete(key: string): Promise<void> {
    await unlink(this.path(key)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}

export class S3StorageProvider implements StorageProvider {
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string
  ) {}
  async put(key: string, body: Buffer, mimeType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: mimeType })
    );
  }
  async get(key: string): Promise<Readable> {
    const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!(result.Body instanceof Readable)) throw new Error('Storage returned no stream');
    return result.Body;
  }
  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

export function createStorageProvider(): StorageProvider {
  const driver = process.env.ATTACHMENT_STORAGE ?? 'local';
  if (driver === 'local')
    return new LocalStorageProvider(process.env.ATTACHMENT_LOCAL_DIR ?? '.data/uploads');
  if (driver !== 's3') throw new Error('ATTACHMENT_STORAGE must be local or s3');
  const bucket = process.env.S3_BUCKET;
  if (!bucket) throw new Error('S3_BUCKET is required');
  return new S3StorageProvider(
    new S3Client({
      region: process.env.S3_REGION ?? 'us-east-1',
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
    }),
    bucket
  );
}

export function attachmentMaxBytes(): number {
  const size = Number(process.env.ATTACHMENT_MAX_BYTES ?? 20 * 1024 * 1024);
  if (!Number.isSafeInteger(size) || size < 1)
    throw new Error('ATTACHMENT_MAX_BYTES must be a positive integer');
  return size;
}
