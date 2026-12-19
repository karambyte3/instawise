import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';

const HOUR = 3600_000;

/**
 * Private S3-compatible bucket (Cloudflare R2 in production). Clients only get short-lived
 * presigned URLs for objects they own; the bucket is never public (SPECS §10).
 */
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly s3: S3Client;
  /** Signs URLs for the host browsers use (same as s3 unless S3_PUBLIC_ENDPOINT is set). */
  private readonly signer: S3Client;
  private readonly bucket: string;
  private readonly logger = new Logger(StorageService.name);

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    const c = config.s3;
    this.bucket = c.bucket;
    const client = (endpoint: string) =>
      new S3Client({
        endpoint,
        region: c.region,
        forcePathStyle: c.forcePathStyle,
        credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey },
      });
    this.s3 = client(c.endpoint);
    this.signer = c.publicEndpoint === c.endpoint ? this.s3 : client(c.publicEndpoint);
  }

  async onModuleInit() {
    if (!this.config.s3.autoCreateBucket) return;
    try {
      await this.s3.send(new CreateBucketCommand({ Bucket: this.bucket }));
    } catch (e) {
      const name = (e as Error).name;
      if (name !== 'BucketAlreadyOwnedByYou' && name !== 'BucketAlreadyExists') throw e;
    }
    await this.s3.send(
      new PutBucketCorsCommand({
        Bucket: this.bucket,
        CORSConfiguration: {
          CORSRules: [{ AllowedOrigins: [this.config.appOrigin], AllowedMethods: ['GET', 'PUT'], AllowedHeaders: ['*'], MaxAgeSeconds: 3600 }],
        },
      }),
    );
    this.logger.log('Dev bucket ready');
  }

  uploadUrl(key: string, contentType: string, contentLength: number, ttlSec: number): Promise<string> {
    return getSignedUrl(this.signer, new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: contentType, ContentLength: contentLength }), {
      expiresIn: ttlSec,
    });
  }

  /**
   * Read URL valid for 1–2 h. Signed at the start of the hour so the URL stays stable within
   * that hour and browsers can cache the image.
   */
  downloadUrl(key: string): Promise<string> {
    const signingDate = new Date(Math.floor(Date.now() / HOUR) * HOUR);
    return getSignedUrl(this.signer, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn: 7200, signingDate });
  }

  /**
   * Read URL for Meta's servers to fetch a publish-ready file (SPECS §10: temporary access only to
   * the assets being published). Signed for the public endpoint, valid for `ttlSec`.
   */
  externalFetchUrl(key: string, ttlSec: number): Promise<string> {
    return getSignedUrl(this.signer, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn: ttlSec });
  }

  async getBytes(key: string): Promise<Uint8Array> {
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return r.Body ? await r.Body.transformToByteArray() : new Uint8Array();
  }

  async head(key: string): Promise<{ size: number; contentType?: string } | null> {
    try {
      const h = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { size: Number(h.ContentLength ?? 0), contentType: h.ContentType };
    } catch (e) {
      const name = (e as Error).name;
      if (name === 'NotFound' || name === 'NoSuchKey') return null;
      throw e;
    }
  }

  async firstBytes(key: string, count = 16): Promise<Uint8Array> {
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: `bytes=0-${count - 1}` }));
    return r.Body ? await r.Body.transformToByteArray() : new Uint8Array();
  }

  /** Server-side write (imported media cache). */
  async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: bytes, ContentType: contentType }));
  }

  async delete(key: string): Promise<void> {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}
