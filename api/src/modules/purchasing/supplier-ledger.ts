import { ConflictException } from '@nestjs/common';
import { Prisma, SupplierTransactionType } from '@prisma/client';

export const code = (prefix: string, number: number, width = 6) =>
  `${prefix}-${String(number).padStart(width, '0')}`;
export const supplierCode = (number: number) => code('TED', number, 5);
export const paymentCode = (number: number) => code('TOD', number);
export const purchaseCode = (row: { type: string; number: number }) =>
  code(row.type === 'RETURN' ? 'AIF' : 'ALF', row.number);

/** The number in a code such as TED-00012, for searches. */
export const codeNumber = (text?: string): number | undefined => {
  const match = /^(?:TED|TOD|ALF|AIF)-?0*(\d{1,9})$/i.exec(text?.trim() ?? '');
  return match ? Number(match[1]) : undefined;
};

export const LONG = { timeout: 120_000, maxWait: 10_000 };
export const day = (date: string) => new Date(`${date}T00:00:00.000Z`);
export const isUnique = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002';

/** Equal requests at once: the second waits here and then finds the first. */
export const oneAtATime = (tx: Prisma.TransactionClient, requestId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${requestId}))`;

/** What is owed grows by credit and falls by debit. */
export async function postToLedger(
  tx: Prisma.TransactionClient,
  entry: {
    supplierId: string;
    type: SupplierTransactionType;
    date: Date;
    debit?: Prisma.Decimal;
    credit?: Prisma.Decimal;
    description: string;
    reference: string;
    documentId?: string;
    createdById: string;
  },
): Promise<void> {
  await tx.supplierTransaction.create({ data: entry });
}

/** Rows stay as they are; the mistake gets an opposite row of today. */
export async function reverseInLedger(
  tx: Prisma.TransactionClient,
  reference: string,
  reason: string,
  createdById: string,
  today: Date,
): Promise<void> {
  const row = await tx.supplierTransaction.findUniqueOrThrow({
    where: { reference },
  });
  try {
    await tx.supplierTransaction.create({
      data: {
        supplierId: row.supplierId,
        type: row.type,
        date: today,
        debit: row.credit,
        credit: row.debit,
        description: `Ters kayıt: ${row.description} (${reason})`,
        reference: `REVERSAL:${row.id}`,
        documentId: row.documentId,
        reversalOfId: row.id,
        createdById,
      },
    });
  } catch (error) {
    if (isUnique(error)) throw new ConflictException('Kayıt zaten geri alındı');
    throw error;
  }
}
