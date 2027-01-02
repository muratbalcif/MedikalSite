import * as XLSX from 'xlsx';

/** A table that screens, Excel and print share. Money is text. */
export type Cell = string | number | null;
export type Column = {
  label: string;
  kind: 'text' | 'money' | 'number' | 'date';
};
export type Report = {
  title: string;
  columns: Column[];
  rows: Cell[][];
};

export const MAX_ROWS = 10_000;
export const text = (label: string): Column => ({ label, kind: 'text' });
export const money = (label: string): Column => ({ label, kind: 'money' });
export const number = (label: string): Column => ({ label, kind: 'number' });
export const date = (label: string): Column => ({ label, kind: 'date' });

export function toWorkbook({ columns, rows }: Report): Buffer {
  const sheet = XLSX.utils.aoa_to_sheet([
    columns.map((column) => column.label),
    ...rows.map((row) =>
      row.map((cell, index) =>
        cell === null
          ? null
          : columns[index].kind === 'money'
            ? { t: 'n', v: Number(cell), z: '#,##0.00' }
            : columns[index].kind === 'number'
              ? Number(cell)
              : cell,
      ),
    ),
  ]);
  sheet['!cols'] = columns.map((column, index) => ({
    wch: index === 0 || column.kind === 'text' ? 28 : 18,
  }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Rapor');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
