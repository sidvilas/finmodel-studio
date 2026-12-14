import { readFileSync, readdirSync } from 'node:fs';
import { readBytes } from '../src/ingest/readers';
import { analyseSheets } from '../src/utils/excelParser';
import { reviewItems } from '../src/utils/uploads';
import type { SheetData } from '../src/types/models';

const dir = process.argv[2] ?? 'fixtures';
const pdfjs = async () => (await import('pdfjs-dist/legacy/build/pdf.mjs')) as never;
// expected: revenue, ebitda, debt, cash, in millions of the file's own currency. null = must say "nothing read" (and not guess).
const EXP: Record<string, Record<string, number> | null | 'error'> = {
  '01_clean.xlsx': { revenue: 1250, ebitda: 250, debt: 400, cash: 80 },
  '02_cover_thousands.xlsx': { revenue: 1250, ebitda: 250, debt: 400, cash: 80 },
  '03_text_numbers.xlsx': { revenue: 1250, ebitda: 250, debt: 400, cash: 80 },
  '04_eu_semicolon.csv': { revenue: 1250, ebitda: 250, debt: 400, cash: 80 },
  '05_india_crore.xlsx': { revenue: 12500, ebitda: 2500, debt: 4000, cash: 800 },
  '06_sheet_per_statement.xlsx': { revenue: 1250, ebitda: 250, debt: 400, cash: 80 },
  '07_other_wording.xlsx': { revenue: 1250, ebitda: 250, debt: 400, cash: 80 },
  '08_junk_hidden.xlsx': { revenue: 1250, ebitda: 250, debt: 400, cash: 80 },
  '09_paste.tsv': { revenue: 1250, ebitda: 250, debt: 400, cash: 80 },
  '10_table.docx': { revenue: 1250, ebitda: 250, debt: 400, cash: 80 },
  '11_table.pdf': { revenue: 1250, ebitda: 250, debt: 400, cash: 80 },
  '12_table.html': { revenue: 1250, ebitda: 250, debt: 400, cash: 80 },
  '13_data.json': { revenue: 1250, ebitda: 250, debt: 400, cash: 80 },
  '14_transposed.xlsx': { revenue: 1250, ebitda: 250, debt: 400, cash: 80 },
  '15_unrelated.xlsx': null,
  '16_scanned.pdf': 'error',
  '17_corrupt.xlsx': 'error',
  '18_empty.csv': 'error',
  '19_key_facts.xlsx': { taxRate: 0.25, interestRate: 0.075, exitMultiple: 11, wacc: 0.095, terminalGrowth: 0.025 },
  '20_unit_suffix.xlsx': { revenue: 1250, ebitda: 250, debt: 400, cash: 80 },
};
let pass = 0, fail = 0, silentWrong = 0;
for (const f of readdirSync(dir).filter((x) => /\.(xlsx|csv|tsv|txt|pdf|docx|json|html)$/i.test(x)).sort()) {
  const bytes = new Uint8Array(readFileSync(`${dir}/${f}`));
  const rr = await readBytes(f, bytes, pdfjs);
  const sheets: SheetData[] = rr.grids.filter((g) => g.rows.length).map((g) => ({ name: g.label, rows: g.rows }));
  const err = rr.warnings.some((w) => w.level === 'error') || sheets.length === 0;
  const wb = sheets.length ? analyseSheets(f, sheets) : null;
  const e = wb?.entities ?? {};
  const exp = EXP[f];
  let verdict = '', ok = false;
  if (exp === 'error') { ok = err; verdict = ok ? 'clear error shown' : 'EXPECTED an error message'; }
  else if (exp === null) { const n = Object.keys(e).length; ok = n === 0; verdict = ok ? 'nothing guessed' : `GUESSED ${JSON.stringify(e)}`; if (!ok) silentWrong++; }
  else if (exp) {
    const bad: string[] = [];
    for (const [k, v] of Object.entries(exp)) { const got = e[k]; if (got === undefined || Math.abs(got - v) > Math.max(1e-6, Math.abs(v) * 0.002)) bad.push(`${k}: got ${got === undefined ? 'none' : Math.round(got * 1e4) / 1e4}, want ${v}`); }
    ok = bad.length === 0; verdict = ok ? 'all values right' : bad.join(' | ');
    if (!ok && bad.some((b) => !b.includes('got none'))) silentWrong++;
  } else verdict = 'no expectation';
  const rv = wb ? reviewItems(wb.sheets).length : 0;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${f.padEnd(30)} ${verdict}${rv ? `  [${rv} lines for review]` : ''}${err && exp !== 'error' ? '  [' + (rr.warnings[0]?.msg ?? 'no table') + ']' : ''}`);
  ok ? pass++ : fail++;
}
console.log(`\n${pass} passed, ${fail} failed. Wrong values read WITHOUT a warning: ${silentWrong}`);

// template round trip: the exact-read route must give exact values
import { buildTemplate } from '../src/utils/uploads';
const tb = new Uint8Array(await buildTemplate().arrayBuffer());
const tr = await readBytes('template.xlsx', tb, pdfjs);
const tw = analyseSheets('template.xlsx', tr.grids.filter((g) => g.rows.length).map((g) => ({ name: g.label, rows: g.rows })));
const te = tw.entities;
const okT = Math.abs((te.revenue ?? 0) - 1250) < 1e-6 && Math.abs((te.ebitda ?? 0) - 250) < 1e-6 && Math.abs((te.debt ?? 0) - 400) < 1e-6 && Math.abs((te.taxRate ?? 0) - 0.25) < 1e-9 && Math.abs((te.wacc ?? 0) - 0.095) < 1e-9 && Math.abs((te.exitMultiple ?? 0) - 11) < 1e-9;
console.log(`${okT ? 'PASS' : 'FAIL'}  template round trip ${okT ? 'exact' : JSON.stringify(te)}`);
