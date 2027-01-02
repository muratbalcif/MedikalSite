import { Prisma } from '@prisma/client';

/** One thing a customer must pay: an installment, or a debt without a plan. */
export type DebtPart = {
  customerId: string;
  /** Debit row of the ledger; null when a debit belongs to no document. */
  debtId: string | null;
  installmentId: string | null;
  position: number | null;
  count: number | null;
  source: 'POS' | 'ORDER' | 'MANUAL' | 'OTHER';
  sourceId: string | null;
  label: string;
  date: string;
  dueDate: string | null;
  amount: string;
  open: string;
  /** Open part of the whole document, before money that is on account. */
  debtOpen: string;
};

/** Document of a ledger row: its order, its POS sale, or the row itself. */
const documentOf = (t: 'l' | 'o') => {
  const row = Prisma.raw(t);
  return Prisma.sql`CASE
    WHEN ${row}."orderId" IS NOT NULL THEN 'O' || ${row}."orderId"
    WHEN ${row}."referenceType" = 'POS_SALE' THEN 'P' || ${row}."referenceId"
    WHEN ${row}."referenceType" = 'POS_PAYMENT' THEN 'P' || (
      SELECT p."saleId" FROM pos_payments p WHERE p.id = ${row}."referenceId"::uuid)
    WHEN ${row}.reference LIKE 'REVERSAL:POS_RETURN:%' THEN 'P' || (
      SELECT r."saleId" FROM pos_returns r WHERE r.id = ${row}."referenceId"::uuid)
    WHEN ${row}.reference LIKE 'REFUND:POS:%' THEN 'P' || (
      SELECT r."saleId" FROM pos_return_payments p
      JOIN pos_returns r ON r.id = p."returnId" WHERE p.id = ${row}."referenceId"::uuid)
    WHEN ${row}.type IN ('SALE', 'ADJUSTMENT')
      AND ${row}.reference NOT LIKE 'REVERSAL:%' THEN 'L' || ${row}.id
  END`;
};

/** Day in the shop. Times are stored in UTC without a zone. */
export const localDay = (column: Prisma.Sql, zone: string) =>
  Prisma.sql`(${column} AT TIME ZONE 'UTC' AT TIME ZONE ${zone})::date`;

/**
 * What every customer still owes, part by part. Rules:
 * - a document is its debit less its own payments and returns,
 * - collections count where they were allocated,
 * - a return of a sale with a plan takes the oldest installments first,
 * - money on account (advance, credit notes) covers the oldest parts first.
 * So the open parts of a customer always add up to the balance, or to 0 when
 * the shop owes the customer.
 */
export const debtParts = (zone: string, customerId?: string) => Prisma.sql`
  WITH ledger AS (
    SELECT t.*, CASE WHEN t.type = 'PAYMENT' THEN -t.amount ELSE t.amount END AS signed
    FROM account_transactions t
    WHERE ${customerId ? Prisma.sql`t."userId" = ${customerId}::uuid` : Prisma.sql`TRUE`}
  ), tagged AS (
    SELECT l.*, COALESCE(${documentOf('l')}, ${documentOf('o')}) AS doc
    FROM ledger l
    LEFT JOIN ledger o ON l.reference = 'REVERSAL:' || o.reference
  ), docs AS (
    SELECT "userId", doc, sum(signed) AS net,
      (array_agg(id ORDER BY sequence) FILTER (WHERE type IN ('SALE', 'ADJUSTMENT')
        AND reference NOT LIKE 'REVERSAL:%'))[1] AS debt
    FROM tagged WHERE doc IS NOT NULL GROUP BY 1, 2
  ), settled AS (
    SELECT a."debtId", a."installmentId", sum(a.amount) AS amount
    FROM customer_payment_allocations a
    JOIN customer_payments p ON p.id = a."paymentId" AND p."reversedAt" IS NULL
    GROUP BY 1, 2
  ), debts AS (
    SELECT d."userId", d.debt, left(d.doc, 1) AS kind, substr(d.doc, 2) AS source_id, t.amount,
      GREATEST(d.net - COALESCE(paid.amount, 0), 0) AS open,
      COALESCE(t.date, ${localDay(Prisma.sql`t."createdAt"`, zone)}) AS day,
      COALESCE(t."dueDate", ${localDay(Prisma.sql`o."dueDate"`, zone)}) AS due,
      COALESCE(s."saleNumber", o."orderNumber", regexp_replace(t.description, '^Adjustment: ', '')) AS label
    FROM docs d
    JOIN account_transactions t ON t.id = d.debt
    LEFT JOIN (SELECT "debtId", sum(amount) AS amount FROM settled GROUP BY 1) paid ON paid."debtId" = d.debt
    LEFT JOIN orders o ON d.doc = 'O' || o.id
    LEFT JOIN pos_sales s ON d.doc = 'P' || s.id
  ), planned AS (
    SELECT i.*, i.amount - COALESCE(s.amount, 0) AS rest
    FROM customer_installments i
    LEFT JOIN settled s ON s."installmentId" = i.id
    WHERE i."cancelledAt" IS NULL
  ), plans AS (
    SELECT p.*, sum(rest) OVER (PARTITION BY "debtId") AS total,
      COALESCE(sum(rest) OVER (PARTITION BY "debtId" ORDER BY "dueDate", position
        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS before
    FROM planned p
  ), parts AS (
    SELECT d.*, p.id AS installment, p.position, p.count, p."dueDate" AS part_due, p.amount AS part_amount,
      p.rest - LEAST(p.rest, GREATEST(0, p.total - d.open - p.before)) AS part_open
    FROM plans p JOIN debts d ON d.debt = p."debtId"
    UNION ALL
    SELECT d.*, NULL, NULL, NULL, d.due, d.amount, d.open - COALESCE(p.total, 0)
    FROM debts d
    LEFT JOIN (SELECT "debtId", sum(rest) AS total FROM planned GROUP BY 1) p ON p."debtId" = d.debt
    WHERE p.total IS NULL OR d.open > p.total
  ), balances AS (
    SELECT l.*, COALESCE(d.open, 0) AS documents
    FROM (SELECT "userId", sum(signed) AS balance, max(${localDay(Prisma.sql`"createdAt"`, zone)}) AS day
      FROM ledger GROUP BY 1) l
    LEFT JOIN (SELECT "userId", sum(open) AS open FROM debts GROUP BY 1) d ON d."userId" = l."userId"
  ), ordered AS (
    SELECT p.*, b.documents - b.balance AS credit,
      COALESCE(sum(part_open) OVER (PARTITION BY p."userId"
        ORDER BY COALESCE(part_due, p.day), p.day, debt, position NULLS LAST
        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS before
    FROM parts p JOIN balances b ON b."userId" = p."userId"
  )
  SELECT "userId" AS "customerId", debt AS "debtId", installment AS "installmentId",
    position, count,
    CASE kind WHEN 'P' THEN 'POS' WHEN 'O' THEN 'ORDER' ELSE 'MANUAL' END AS source,
    source_id AS "sourceId", label, day, part_due AS due, part_amount AS amount,
    part_open - LEAST(part_open, GREATEST(0, credit - before)) AS open, open AS "debtOpen"
  FROM ordered
  UNION ALL
  SELECT "userId", NULL, NULL, NULL, NULL, 'OTHER', NULL, 'Diğer borç', day, NULL,
    balance - documents, balance - documents, balance - documents
  FROM balances WHERE balance > documents`;

export const PART_COLUMNS = Prisma.sql`
  d."customerId", d."debtId", d."installmentId", d.position, d.count, d.source,
  d."sourceId", d.label, to_char(d.day, 'YYYY-MM-DD') AS date,
  to_char(d.due, 'YYYY-MM-DD') AS "dueDate", d.amount::numeric(14,2)::text AS amount,
  d.open::numeric(14,2)::text AS open, d."debtOpen"::numeric(14,2)::text AS "debtOpen"`;

/** Oldest first; a debt without a due date counts from its own day. */
export const PART_ORDER = Prisma.sql`COALESCE(d.due, d.day), d.day, d."debtId", d.position`;

export type PartStatus =
  'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'CANCELLED';

export function partStatus(
  part: { amount: string; open: string; dueDate: string | null },
  today: string,
): PartStatus {
  const open = new Prisma.Decimal(part.open);
  if (open.isZero()) return 'PAID';
  if (part.dueDate && part.dueDate < today) return 'OVERDUE';
  return open.lessThan(part.amount) ? 'PARTIAL' : 'PENDING';
}

/** Equal parts to the cent; the last one takes the rest. */
export function splitAmount(
  total: Prisma.Decimal,
  count: number,
): Prisma.Decimal[] {
  const each = total.div(count).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);
  return Array.from({ length: count }, (_, i) =>
    i === count - 1 ? total.sub(each.mul(count - 1)) : each,
  );
}

/** Same day of a later month; the 31st becomes the last day of a short one. */
export function addMonths(day: Date, months: number): Date {
  const result = new Date(day);
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const last = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(day.getUTCDate(), last));
  return result;
}

/**
 * The ledger writes English texts for itself. People see the kind and the
 * document number beside it, so only the note of a person is left.
 */
export const ledgerNote = (description: string): string =>
  description
    .replace(/^(Adjustment|Reversal of \S+): /, '')
    .replace(
      /^(POS |Sale for order |Cancel reversal for |Refund for payment |Bank transfer ).*$/,
      '',
    );
