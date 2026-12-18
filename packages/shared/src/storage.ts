import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface ObjectStore {
  putObject(key: string, data: Buffer, contentType?: string): Promise<{ key: string; sha256: string; size: number }>;
  getObject(key: string): Promise<Buffer | null>;
  exists(key: string): Promise<boolean>;
  deleteObject(key: string): Promise<void>;
}

export class LocalObjectStore implements ObjectStore {
  private readonly rootDir: string;

  constructor(rootDir = path.resolve(process.cwd(), 'data', 'minio')) {
    this.rootDir = rootDir;
    fs.mkdirSync(this.rootDir, { recursive: true });
  }

  private resolveKey(key: string): string {
    const safeKey = key.replace(/\.\./g, '_').replace(/^\/+/, '');
    return path.join(this.rootDir, safeKey);
  }

  async putObject(key: string, data: Buffer, _contentType?: string): Promise<{ key: string; sha256: string; size: number }> {
    const target = this.resolveKey(key);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    const sha256 = crypto.createHash('sha256').update(data).digest('hex');
    return { key, sha256, size: data.length };
  }

  async getObject(key: string): Promise<Buffer | null> {
    const target = this.resolveKey(key);
    if (!fs.existsSync(target)) return null;
    return fs.readFileSync(target);
  }

  async exists(key: string): Promise<boolean> {
    return fs.existsSync(this.resolveKey(key));
  }

  async deleteObject(key: string): Promise<void> {
    const target = this.resolveKey(key);
    if (fs.existsSync(target)) fs.unlinkSync(target);
  }
}

export const globalObjectStore = new LocalObjectStore();
