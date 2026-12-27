/** Error code from an R2 (S3) XML body. Nothing else in the body is safe to show. */
export function r2ErrorCode(body: string): string | null {
  return /<Code>([A-Za-z]{1,64})<\/Code>/.exec(body)?.[1] ?? null;
}

const REASONS: Record<string, string> = {
  AccessDenied: "depolama anahtarının bu bucket'a yazma yetkisi yok",
  SignatureDoesNotMatch: "imza uyuşmuyor, depolama anahtarlarını kontrol edin",
  InvalidAccessKeyId: "depolama anahtarı geçersiz",
  ExpiredRequest: "yükleme süresi doldu, tekrar deneyin",
  NoSuchBucket: "depolama alanı (bucket) bulunamadı",
};

export function r2UploadMessage(status: number, code: string | null): string {
  const reason = code && REASONS[code];
  return `Görsel yüklenemedi${reason ? `: ${reason}` : ""} (R2 ${status}${code ? ` ${code}` : ""})`;
}
