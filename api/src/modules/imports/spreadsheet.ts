import { BadRequestException } from '@nestjs/common';
import { parse as parseCsv } from 'csv-parse/sync';
import * as XLSX from 'xlsx';

export function parseSpreadsheet(
  buffer: Buffer,
  filename: string,
): Record<string, string>[] {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.csv')) {
    const records = parseCsv(buffer, {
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
    return XLSX.utils.sheet_to_json<Record<string, string>>(sheet, {
      defval: '',
      raw: false,
    });
  }
  throw new BadRequestException('Only CSV and XLSX files are supported');
}
