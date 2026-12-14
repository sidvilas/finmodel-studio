import type { ParsedWorkbook, SheetData } from '../types/models';
import { readFiles, readPasted, loadPdfLib, type ReadResult } from '../ingest/readers';
import type { RawGrid, Warning } from '../ingest/types';
import { analyseSheets } from './excelParser';
import { LINE_ITEMS } from './excelParser';
import { AUTO_ACCEPT, classify } from './classifier';

export const ACCEPTED = '.xlsx,.xls,.xlsm,.csv,.tsv,.txt,.pdf,.docx,.json,.html,.htm';

export interface UploadResult {
  wb: ParsedWorkbook | null;
  /** Free text found in Word, PDF or text files. Fed to the prompt reader. */
  text: string;
  /** Plain text of the whole document, for the accounting rules scan. */
  docText: string;
  warnings: Warning[];
  files: string[];
  review: ReviewItem[];
}
export interface ReviewItem { sheet: string; row: number; label: string; rule: string | null; guess: string; p: number; kind: 'disagree' | 'classifier-only' }

const gridsToSheets = (grids: RawGrid[]): SheetData[] => grids.filter((g) => g.rows.length).map((g) => ({ name: `${g.source} | ${g.label}`.slice(0, 60), rows: g.rows }));

/** Second opinion on every labelled numeric row. Rules and classifier must agree to read a line without asking. */
export function reviewItems(sheets: SheetData[]): ReviewItem[] {
  const out: ReviewItem[] = [];
  for (const sh of sheets) sh.rows.forEach((row, ri) => {
    const labelIdx = row.findIndex((c) => typeof c === 'string' && c.trim().length > 2);
    if (labelIdx < 0) return;
    const nums = row.slice(labelIdx + 1).filter((c) => typeof c === 'number').length;
    if (nums < 1) return;
    const label = String(row[labelIdx]).trim();
    const rule = LINE_ITEMS.find((d) => d.re.test(label))?.key ?? null;
    const c = classify(label);
    if (rule && c.cls !== rule && c.p >= 0.6) out.push({ sheet: sh.name, row: ri + 1, label, rule, guess: c.cls, p: c.p, kind: 'disagree' });
    else if (!rule && c.cls !== 'other' && c.p >= AUTO_ACCEPT) out.push({ sheet: sh.name, row: ri + 1, label, rule: null, guess: c.cls, p: c.p, kind: 'classifier-only' });
  });
  return out.slice(0, 40);
}

const merge = (reads: ReadResult[]): ReadResult => ({ grids: reads.flatMap((r) => r.grids), warnings: reads.flatMap((r) => r.warnings) });

export async function readUploads(files: File[], pasted = ''): Promise<UploadResult> {
  const parts: ReadResult[] = [];
  if (files.length) parts.push(await readFiles(files, loadPdfLib));
  if (pasted.trim()) parts.push(readPasted(pasted));
  const r = merge(parts);
  const sheets = gridsToSheets(r.grids);
  const names = [...files.map((f) => f.name), ...(pasted.trim() ? ['pasted text'] : [])];
  const text = r.grids.flatMap((g) => g.texts ?? []).join('\n');
  const docText = r.grids.map((g) => (g.texts && g.texts.length ? g.texts.join('\n') : g.rows.map((row) => row.filter((c) => c !== null).join(' ')).join('\n'))).join('\n');
  const wb = sheets.length ? analyseSheets(names.join(', '), sheets) : null;
  return { wb, text, docText, warnings: r.warnings, files: names, review: wb ? reviewItems(wb.sheets) : [] };
}

/* ---------------- optional input template: the exact-read route ---------------- */
import * as XLSX from 'xlsx';
import type { ParsedWorkbook as PW } from '../types/models';

export const TEMPLATE_ROWS: [string, number[]][] = [
  ['Revenue', [1000, 1120, 1250]], ['Cost of goods sold', [560, 630, 700]], ['Operating expenses', [250, 275, 300]], ['EBITDA', [190, 215, 250]],
  ['Depreciation and amortisation', [40, 45, 50]], ['Interest expense', [28, 30, 30]], ['Income tax', [30, 35, 42.5]], ['Net income', [92, 105, 127.5]],
  ['Capex', [60, 65, 70]], ['Cash', [60, 70, 80]], ['Trade receivables', [150, 165, 180]], ['Inventory', [110, 120, 135]], ['Trade payables', [95, 105, 115]], ['Total debt', [380, 390, 400]],
];
export const TEMPLATE_FACTS: [string, number | string][] = [['Tax rate', 0.25], ['Interest rate', 0.075], ['WACC', 0.095], ['Terminal growth', 0.025], ['Exit multiple', 11]];

/** A workbook in the exact layout the reader expects. Fill it in and the read is exact, with no guessing. */
export function buildTemplate(): Blob {
  const wb = XLSX.utils.book_new();
  const fin: (string | number)[][] = [['Amounts in millions of your reporting currency'], [], ['Line item', 'FY2023', 'FY2024', 'FY2025'], ...TEMPLATE_ROWS.map(([l, v]) => [l, ...v])];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(fin), 'Financials');
  const facts: (string | number)[][] = [['Key assumption', 'Value'], ...TEMPLATE_FACTS.map(([a, b]) => [a, b])];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(facts), 'Assumptions');
  const help: string[][] = [['How to use this template'], ['1. Replace the example numbers with yours. Keep the labels in column A as they are.'], ['2. Keep years in the header row. Add or remove year columns freely (two or more).'], ['3. Costs can be positive or negative. They are read by size.'], ['4. Percentages as 25% or 0.25. Multiples as 11 or 11x.'], ['5. Upload this file. Every line is then read exactly, and nothing is left for review.'], ['The example numbers are placeholders, not data about any company.']];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(help), 'Read me');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/** Re-reads the workbook after the user's choices on the review list. */
export function applyReview(wb: PW, choices: Record<string, string>): PW {
  const sheets = wb.sheets.map((sh) => ({ name: sh.name, rows: sh.rows.map((r) => [...r]) }));
  for (const [k, v] of Object.entries(choices)) {
    const [sheet, rowStr] = k.split('||'); const sh = sheets.find((s) => s.name === sheet); const ri = Number(rowStr) - 1;
    if (!sh || !sh.rows[ri]) continue;
    const li = sh.rows[ri].findIndex((c) => typeof c === 'string' && c.trim().length > 2);
    if (li < 0) continue;
    if (v === 'ignore') sh.rows[ri][li] = 'ignored line';
    else { const def = LINE_ITEMS.find((d) => d.key === v); if (def) sh.rows[ri][li] = def.label; }
  }
  return analyseSheets(wb.fileName, sheets);
}
