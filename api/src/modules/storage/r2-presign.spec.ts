import { R2StorageService } from './r2-storage.service';

/** Uses the real AWS signer; r2-storage.service.spec.ts mocks it. */
describe('R2 presigned PUT url', () => {
  const values: Record<string, unknown> = {
    R2_ACCOUNT_ID: 'acct',
    R2_ACCESS_KEY_ID: 'key-id',
    R2_SECRET_ACCESS_KEY: 'top-secret',
    R2_BUCKET: 'bucket\n',
    R2_PUBLIC_URL: 'https://media.example.com',
    R2_PRESIGN_TTL_SECONDS: 120,
  };
  const service = new R2StorageService({
    get: (key: string) => values[key],
  } as never);
  const presign = async (contentType: string) => {
    const result = await service.createPresignedUpload({
      filename: 'a.webp',
      contentType,
      folder: 'categories',
      contentLength: 1234,
    });
    return { ...result, url: new URL(result.uploadUrl) };
  };

  it('signs exactly the headers a browser upload sends', async () => {
    const { url } = await presign('image/webp');
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe(
      'content-length;content-type;host',
    );
  });

  it('carries no checksum of an empty body', async () => {
    const { url } = await presign('image/webp');
    expect([...url.searchParams.keys()].join(' ')).not.toMatch(/checksum/i);
  });

  it('points at the configured bucket, key and lifetime without the secret', async () => {
    const { url, objectKey } = await presign('image/png');
    expect(url.host).toBe('bucket.acct.r2.cloudflarestorage.com');
    expect(url.pathname).toBe(`/${objectKey}`);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('120');
    expect(url.href).not.toContain('top-secret');
  });
});
