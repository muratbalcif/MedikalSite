/** `.invalid` can never receive mail (RFC 2606). */
const NO_EMAIL_DOMAIN = '@cari.anamurmedikal.invalid';

/** users.email is required and unique; customers without one get this, built from their code. */
export function noEmailAddress(customerCode: string): string {
  return `${customerCode.trim().toLowerCase()}${NO_EMAIL_DOMAIN}`;
}

export function hasRealEmail(email: string): boolean {
  return !email.toLowerCase().endsWith(NO_EMAIL_DOMAIN);
}
