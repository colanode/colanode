import { describe, expect, it } from 'vitest';

import { storageConfigSchema } from '@colanode/server/lib/config/storage';

describe('storageConfigSchema', () => {
  it('rejects missing storage configuration', () => {
    expect(storageConfigSchema.safeParse(undefined).success).toBe(false);
    expect(storageConfigSchema.safeParse({}).success).toBe(false);
  });

  it('rejects file storage provider without an explicit directory', () => {
    expect(
      storageConfigSchema.safeParse({
        provider: {
          type: 'file',
        },
      }).success
    ).toBe(false);

    expect(
      storageConfigSchema.safeParse({
        provider: {
          type: 'file',
          directory: '   ',
        },
      }).success
    ).toBe(false);
  });

  it('accepts explicit file storage provider with persistent directory', () => {
    const parsed = storageConfigSchema.parse({
      provider: {
        type: 'file',
        directory: '/var/lib/colanode/storage',
      },
    });

    expect(parsed.provider).toEqual({
      type: 'file',
      directory: '/var/lib/colanode/storage',
    });
    expect(parsed.tus).toEqual({
      locker: { type: 'memory' },
      cache: { type: 'none' },
    });
  });

  it('accepts S3 storage provider configuration', () => {
    const parsed = storageConfigSchema.parse({
      provider: {
        type: 's3',
        endpoint: 'https://r2.example.com',
        accessKey: 'test-access-key',
        secretKey: 'test-secret-key',
        bucket: 'colanode',
        region: 'auto',
        forcePathStyle: true,
      },
    });

    expect(parsed.provider).toEqual({
      type: 's3',
      endpoint: 'https://r2.example.com',
      accessKey: 'test-access-key',
      secretKey: 'test-secret-key',
      bucket: 'colanode',
      region: 'auto',
      forcePathStyle: true,
    });
  });
});
