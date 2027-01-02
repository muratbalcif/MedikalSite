import { BadRequestException } from '@nestjs/common';
import { parse as parseCsv } from 'csv-parse/sync';
import * as XLSX from 'xlsx';
import { COLUMN_TITLES } from './import-headers';

export function parseSpreadsheet(
  buffer: Buffer,
  filename: string,
): Record<string, string>[] {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.csv')) {
    const header = buffer.toString('utf8').split('\n', 1)[0];
    const records = parseCsv(buffer, {
      // Turkish Excel saves CSV with semicolons.
      delimiter: header.includes(';') ? ';' : ',',
      columns: true,
      skip_empty_lines: true,
      trim: true,
      bom: true,
    }) as Record<string, string>[];
    return records;
  }
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    if (lower.endsWith('.xlsx') && (buffer[0] !== 0x50 || buffer[1] !== 0x4b)) {
      throw new BadRequestException('Invalid XLSX file content');
    }
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    for (const cell of Object.values(sheet) as XLSX.CellObject[]) {
      if (cell.t !== 'n') continue;
      const shown = cell.w ?? '';
      // Excel shows a typed-in barcode as 8.69E+12; read its real digits.
      const scientific = Number.isInteger(cell.v) && /E\+/i.test(shown);
      // "1,250" and "₺1,250.00" are the number 1250, not 1.25. Dates differ
      // from their digits, and codes such as 00123 have no separator.
      const grouped =
        /[,₺$€]|TL/.test(shown) &&
        Math.abs(Number(shown.replace(/[^\d.-]/g, '')) - Number(cell.v)) <= 0.5;
      if (scientific || grouped) cell.w = String(cell.v);
    }
    return XLSX.utils.sheet_to_json<Record<string, string>>(sheet, {
      defval: '',
      raw: false,
    });
  }
  throw new BadRequestException('Only CSV and XLSX files are supported');
}

/** Every cell is text, so Excel runs no formula and keeps long barcodes. */
export function errorWorkbook(
  rows: {
    rowNumber: number;
    errors: string[];
    input: Record<string, string>;
  }[],
): Buffer {
  const keys = Object.keys(COLUMN_TITLES).filter((key) =>
    rows.some((row) => key in row.input),
  );
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Satır', 'Hata', ...keys.map((key) => COLUMN_TITLES[key])],
    ...rows.map((row) => [
      String(row.rowNumber),
      row.errors.join('; '),
      ...keys.map((key) => row.input[key] ?? ''),
    ]),
  ]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Hatalı satırlar');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
