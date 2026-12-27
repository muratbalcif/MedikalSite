/**
 * Uploads, reads and deletes one tiny image through the same presigned flow the
 * admin uses. Prints statuses and R2 error codes only, never keys or signed URLs.
 *
 *   node dist/cli/r2-check.js      (inside the API container)
 */
import { ConfigService } from '@nestjs/config';
import { R2StorageService } from '../modules/storage/r2-storage.service';

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function main(): Promise<void> {
  const storage = new R2StorageService(new ConfigService());
  const { uploadUrl, objectKey, publicUrl, expiresIn } =
    await storage.createPresignedUpload({
      filename: 'check.png',
      contentType: 'image/png',
      folder: 'r2-check',
      contentLength: PIXEL.length,
    });
  console.log('Bucket:', process.env.R2_BUCKET?.trim());
  console.log('Public URL:', storage.getPublicBaseUrl());
  console.log('Süre (sn):', expiresIn);

  const put = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/png' },
    body: PIXEL,
  });
  const code = /<Code>([A-Za-z]{1,64})<\/Code>/.exec(await put.text())?.[1];
  console.log('PUT:', put.status, code ?? '');
  if (!put.ok) {
    process.exitCode = 1;
    return;
  }
  const get = await fetch(publicUrl);
  console.log('Public GET:', get.status);
  if (!get.ok) process.exitCode = 1;
  await storage.deleteObject(objectKey);
}

main().catch((error: unknown) => {
  // fetch errors keep the signed URL out of `message`; do not print the object.
  console.error(error instanceof Error ? error.message : 'R2 check failed');
  process.exit(1);
});
