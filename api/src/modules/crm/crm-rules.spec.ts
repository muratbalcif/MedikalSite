import { Prisma } from '@prisma/client';
import { day } from '../purchasing/supplier-ledger';
import { atLocalTime } from './crm-care.service';
import { numberIn } from './customer-accounts.service';
import { consentProblem } from './messages/crm-messages.service';
import { fillMessage, smsNumber } from './messages/message-text';
import { addMonths, ledgerNote, partStatus, splitAmount } from './receivables';

describe('CRM rules', () => {
  it.each([
    ['Adjustment: Açılış bakiyesi', 'Açılış bakiyesi'],
    ['Reversal of ADJUSTMENT:1b-2: Yanlış kayıt', 'Yanlış kayıt'],
    ['POS sale POS-20270102-1', ''],
    ['Tahsilat TAH-000001', 'Tahsilat TAH-000001'],
  ])('ledger text "%s" is shown as "%s"', (stored, shown) => {
    expect(ledgerNote(stored)).toBe(shown);
  });

  it('splits a debt to the cent', () => {
    const parts = splitAmount(new Prisma.Decimal('100.00'), 3);
    expect(parts.map((part) => part.toFixed(2))).toEqual([
      '33.33',
      '33.33',
      '33.34',
    ]);
  });

  it('keeps the day of the month, also over short months', () => {
    const iso = (months: number) =>
      addMonths(day('2027-01-31'), months).toISOString().slice(0, 10);
    expect([0, 1, 2, 12].map(iso)).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2028-01-31',
    ]);
  });

  it.each([
    ['0.00', '2027-01-01', 'PAID'],
    ['5.00', '2027-01-01', 'OVERDUE'],
    ['5.00', '2027-01-02', 'PARTIAL'],
    ['10.00', '2027-01-02', 'PENDING'],
    ['10.00', null, 'PENDING'],
  ])('open %s due %s is %s', (open, dueDate, status) => {
    expect(partStatus({ amount: '10.00', open, dueDate }, '2027-01-02')).toBe(
      status,
    );
  });

  it('reads the clock of the shop', () => {
    expect(
      atLocalTime('2027-01-05', '14:30', 'Europe/Istanbul').toISOString(),
    ).toBe('2027-01-05T11:30:00.000Z');
  });

  it('finds customer and collection numbers', () => {
    expect(numberIn('mus-00012', 'MUS')).toBe(12);
    expect(numberIn('TAH-000123', 'TAH')).toBe(123);
    expect(numberIn('Musa', 'MUS')).toBeUndefined();
  });

  it('fills a message and never leaves a variable open', () => {
    expect(
      fillMessage('Sayın {customerName}', { customerName: 'Ali' }),
    ).toEqual({ text: 'Sayın Ali', problem: null });
    expect(fillMessage('{dueDate}', {}).problem).toContain('ödeme vadesi');
    expect(fillMessage('{musteri}', {}).problem).toContain('{musteri}');
  });

  it.each([
    ['0532 111 22 33', '905321112233'],
    ['+90 (532) 111-22-33', '905321112233'],
    ['5321112233', '905321112233'],
    ['0324 814 11 22', null],
    ['+49 1512 3456789', '4915123456789'],
    ['', null],
  ])('number %s becomes %s', (phone, expected) => {
    expect(smsNumber(phone)).toBe(expected);
  });

  it('asks consent for advertising and respects a refusal for all', () => {
    const consent = (commercial: boolean, blocked = false) => ({
      commercial,
      blocked,
    });
    expect(consentProblem(null, false)).toBeNull();
    expect(consentProblem(null, true)).toContain('izni yok');
    expect(consentProblem(consent(true), true)).toBeNull();
    expect(consentProblem(consent(false, true), false)).toContain('istemiyor');
  });
});
