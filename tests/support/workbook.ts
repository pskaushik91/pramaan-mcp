/** Writes a workbook from the description in tests/expected/discovery/describe.json (the test builds it with SheetJS). */
import { writeFileSync } from 'node:fs';
import * as XLSX from 'xlsx';

type CellSpec = string | null | { n: number; z?: string } | { b: boolean };
export interface WorkbookSheetSpec {
  rows: CellSpec[][];
  /** 1-based sheet row numbers. */
  hiddenRows?: number[];
  merges?: string[];
}

export function writeWorkbook(file: string, sheets: Record<string, WorkbookSheetSpec>, bookType: 'xlsx' | 'xlsb' | 'ods' = 'xlsx'): void {
  const book = XLSX.utils.book_new();
  for (const [name, spec] of Object.entries(sheets)) {
    const sheet: XLSX.WorkSheet = {};
    let maxColumn = 0;
    spec.rows.forEach((row, r) =>
      row.forEach((value, c) => {
        if (value === null) return;
        const address = XLSX.utils.encode_cell({ r, c });
        sheet[address] =
          typeof value === 'string'
            ? { t: 's', v: value }
            : 'b' in value
              ? { t: 'b', v: value.b }
              : // The .ods writer of SheetJS drops a number format unless the displayed text is given, so it is given.
                { t: 'n', v: value.n, ...(value.z ? { z: value.z, w: XLSX.SSF.format(value.z, value.n) } : {}) };
        maxColumn = Math.max(maxColumn, c);
      }),
    );
    sheet['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(spec.rows.length - 1, 0), c: maxColumn } });
    if (spec.hiddenRows) {
      const rows: XLSX.RowInfo[] = [];
      for (const row of spec.hiddenRows) rows[row - 1] = { hidden: true };
      sheet['!rows'] = rows;
    }
    if (spec.merges) sheet['!merges'] = spec.merges.map((range) => XLSX.utils.decode_range(range));
    XLSX.utils.book_append_sheet(book, sheet, name);
  }
  writeFileSync(file, XLSX.write(book, { type: 'buffer', bookType }) as Buffer);
}
