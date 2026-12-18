import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AppEnv } from '../config/env.js';
import { AppError } from '../lib/errors.js';

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export class MediaAdapter {
  constructor(private readonly env: AppEnv) {
    if (this.env.MEDIA_STORAGE_PROVIDER === 'local') {
      fs.mkdirSync(path.resolve(this.env.MEDIA_LOCAL_DIR), { recursive: true });
    }
  }

  public saveBase64Image(params: {
    filename: string;
    mimeType: string;
    base64Data: string;
  }): { mediaId: string; url: string; storedFilename: string } {
    const ext = MIME_TO_EXT[params.mimeType];
    if (!ext) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Unsupported image MIME type. Allowed: image/jpeg, image/png, image/webp',
        422,
      );
    }

    const stripped = params.base64Data.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    const buffer = Buffer.from(stripped, 'base64');
    if (buffer.length === 0) {
      throw new AppError('VALIDATION_ERROR', 'Empty image payload', 422);
    }
    if (buffer.length > MAX_UPLOAD_BYTES) {
      throw new AppError('VALIDATION_ERROR', 'Image exceeds 5 MB upload limit', 422);
    }
    if (!this.hasValidMagicBytes(buffer, params.mimeType)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Image binary signature does not match declared MIME type.',
        422,
      );
    }

    const mediaId = `med_${randomUUID()}`;
    const safePrefix = path
      .basename(params.filename, path.extname(params.filename))
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 24);
    const storedFilename = `${mediaId}${safePrefix ? `_${safePrefix}` : ''}.${ext}`;
    const targetPath = path.resolve(this.env.MEDIA_LOCAL_DIR, storedFilename);
    fs.writeFileSync(targetPath, buffer);

    const base = this.env.MEDIA_PUBLIC_BASE_URL.replace(/\/+$/, '');
    return {
      mediaId,
      storedFilename,
      url: `${base}/${storedFilename}`,
    };
  }

  public readLocalFile(filename: string): { buffer: Buffer; mimeType: string } | null {
    const safeName = path.basename(filename);
    if (safeName !== filename || !/^[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(safeName)) {
      return null;
    }
    const targetPath = path.resolve(this.env.MEDIA_LOCAL_DIR, safeName);
    if (!fs.existsSync(targetPath)) {
      return null;
    }
    const ext = path.extname(safeName).slice(1);
    const mimeType =
      ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    return { buffer: fs.readFileSync(targetPath), mimeType };
  }

  private hasValidMagicBytes(buffer: Buffer, mimeType: string): boolean {
    if (buffer.length < 12) {
      return false;
    }
    if (mimeType === 'image/jpeg') {
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    }
    if (mimeType === 'image/png') {
      return (
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );
    }
    if (mimeType === 'image/webp') {
      return (
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    }
    return false;
  }
}
