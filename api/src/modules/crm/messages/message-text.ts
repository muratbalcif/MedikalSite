export const MESSAGE_VARIABLES = [
  'customerName',
  'appointmentDate',
  'amount',
  'dueDate',
  'deviceModel',
  'warrantyEndDate',
  'businessName',
] as const;
export type MessageValues = Partial<
  Record<(typeof MESSAGE_VARIABLES)[number], string | null>
>;

const LABELS: Record<string, string> = {
  customerName: 'müşteri adı',
  appointmentDate: 'yaklaşan randevu',
  amount: 'açık borç tutarı',
  dueDate: 'ödeme vadesi',
  deviceModel: 'cihaz',
  warrantyEndDate: 'garanti bitişi',
  businessName: 'işletme adı',
};

/** Variables in braces that do not exist, e.g. a typing mistake. */
export function unknownVariables(body: string): string[] {
  const known: readonly string[] = MESSAGE_VARIABLES;
  return [...body.matchAll(/\{([^{}]*)\}/g)]
    .map((match) => match[1])
    .filter((name) => !known.includes(name));
}

/** Fills the text; `problem` says why it must not be sent. */
export function fillMessage(
  body: string,
  values: MessageValues,
): { text: string; problem: string | null } {
  const unknown = unknownVariables(body);
  if (unknown.length) {
    return { text: body, problem: `Bilinmeyen değişken: {${unknown[0]}}` };
  }
  const missing = new Set<string>();
  const text = body
    .replace(/\{(\w+)\}/g, (raw, name: keyof MessageValues) => {
      const value = values[name];
      if (!value) missing.add(LABELS[name]);
      return value || raw;
    })
    .trim();
  return {
    text,
    problem: missing.size
      ? `Müşteride bilgi yok: ${[...missing].join(', ')}`
      : null,
  };
}

/** Turkish mobile numbers in any writing, others only with their + code. */
export function smsNumber(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  const local = /^(?:0090|90|0)?(5\d{9})$/.exec(digits);
  if (local) return `90${local[1]}`;
  return phone?.trim().startsWith('+') &&
    !digits.startsWith('90') &&
    /^[1-9]\d{7,14}$/.test(digits)
    ? digits
    : null;
}
