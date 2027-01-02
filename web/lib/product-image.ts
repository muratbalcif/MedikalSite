/**
 * Seed catalog uses a non-resolving placeholder CDN host.
 * Map those URLs to a local asset so next/image never tries to optimize them.
 */
const PLACEHOLDER = "/images/product-placeholder.svg";

const OPTIMIZABLE_HOSTS = [
  process.env.NEXT_PUBLIC_R2_PUBLIC_URL,
  "http://localhost",
  "https://cdn.anamurmedikal.local",
].flatMap((url) => (url ? [new URL(url).hostname] : []));

/**
 * next/image throws for hosts missing from next.config remotePatterns. Admins may
 * paste any https URL, so those are served as-is instead of breaking the page.
 */
export function isOptimizableImage(src: string): boolean {
  if (src.startsWith("/")) return true;
  try {
    const { hostname } = new URL(src);
    return (
      OPTIMIZABLE_HOSTS.includes(hostname) ||
      hostname.endsWith(".r2.dev") ||
      hostname.endsWith(".cloudflarestorage.com")
    );
  } catch {
    return false;
  }
}

export function resolveProductImageSrc(url: string | null | undefined): string {
  if (!url) return PLACEHOLDER;
  try {
    const { hostname } = new URL(url);
    if (hostname === "cdn.furkansogutma.local") return PLACEHOLDER;
    return url;
  } catch {
    return PLACEHOLDER;
  }
}

/** The main photo first, the others in the order the shop gave them. */
export function primaryFirst<T extends { isPrimary: boolean }>(images: T[]): T[] {
  return [...images].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
}
