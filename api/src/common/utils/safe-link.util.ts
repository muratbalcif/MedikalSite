/** Root-relative path (never protocol-relative) or an http(s)/tel/mailto URL. */
export const SAFE_LINK_PATTERN =
  /^(\/(?![/\\])|https?:\/\/|tel:|mailto:)[^\s"'<>]*$/i;

/** Same, limited to what an <img> may load. */
export const SAFE_IMAGE_PATTERN = /^(\/(?![/\\])|https?:\/\/)[^\s"'<>]*$/i;

export function isSafeLink(value: string): boolean {
  return SAFE_LINK_PATTERN.test(value);
}
