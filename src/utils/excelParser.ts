import * as XLSX from 'xlsx';
import type { DatasetRow, DetectedItem, Entities, ParsedWorkbook, SheetData } from '../types/models';
import { parseQty } from '../ingest/numbers';
import { SAMPLES, type SampleDef } from './sampleData';

export { SAMPLES };
export type { SampleDef };

/* ------------------------------- dictionaries ------------------------------- */

export interface LineItemDef { key: string; label: string; re: RegExp }
/** Order matters: most specific patterns first. */
export const LINE_ITEMS: LineItemDef[] = [
  { key: 'ebitda', label: 'EBITDA', re: /^ebitda\b|operating profit before dep|earnings before interest,? tax(es)?,? dep/i },
  { key: 'netIncome', label: 'Net income', re: /net (income|profit|earnings)|^pat\b|profit after tax/i },
  { key: 'ebit', label: 'EBIT', re: /^ebit\b|^operating (income|profit)/i },
  { key: 'da', label: 'D&A', re: /depreciation|amorti[sz]ation|^d&a/i },
  { key: 'interest', label: 'Interest expense', re: /interest (expense|cost)|finance cost|^net interest/i },
  { key: 'tax', label: 'Income tax', re: /income tax|tax expense|provision for tax|^taxes?$/i },
  { key: 'cogs', label: 'COGS', re: /cost of (goods|sales|revenue|materials|products|services)|^cogs|direct cost/i },
  { key: 'opex', label: 'Operating expenses', re: /operating expenses|^opex|sg&a|selling.*admin|overheads?$|^g&a/i },
  { key: 'revenue', label: 'Revenue', re: /^(total |net |gross )?(revenues?|sales|turnover|net sales)\b|^total income|^top[- ]?line/i },
  { key: 'capex', label: 'Capex', re: /capex|capital expenditure|purchase of (property|ppe|fixed assets)/i },
  { key: 'debt', label: 'Debt', re: /^(total |gross |long[- ]term |bank )?(debt|borrowings|loans?)\b(?!.*service)|notes payable/i },
  { key: 'cash', label: 'Cash', re: /^cash( and cash equivalents| & equivalents| balance)?$/i },
  { key: 'receivables', label: 'Receivables', re: /receivable|debtors/i },
  { key: 'inventory', label: 'Inventory', re: /inventor/i },
  { key: 'payables', label: 'Payables', re: /payable|creditors/i },
];

interface KeyFact { re: RegExp; entity: string; kind: 'pct' | 'num' | 'money' | 'mult' }
const KEY_FACTS: KeyFact[] = [
  { re: /land (cost|price|value)/i, entity: 'landCost', kind: 'money' },
  { re: /hard cost.*(psf|per sq)/i, entity: 'hardCostPsf', kind: 'num' },
  { re: /gfa|gross floor area|gross built/i, entity: 'gfa', kind: 'num' },
  { re: /exit cap|cap rate/i, entity: 'capRate', kind: 'pct' },
  { re: /rent.*(psf|per sq)/i, entity: 'rentPsf', kind: 'num' },
  { re: /occupancy/i, entity: 'occupancy', kind: 'pct' },
  { re: /loan[- ]to[- ]cost|\bltc\b|gearing/i, entity: 'debtPct', kind: 'pct' },
  { re: /debt.*(% of|percent)|debt funding|leverage %/i, entity: 'debtPct', kind: 'pct' },
  { re: /purchase price|acquisition price|transaction value/i, entity: 'purchasePrice', kind: 'money' },
  { re: /entry multiple/i, entity: 'entryMultiple', kind: 'mult' },
  { re: /exit multiple/i, entity: 'exitMultiple', kind: 'mult' },
  { re: /interest rate|cost of debt|coupon/i, entity: 'interestRate', kind: 'pct' },
  { re: /tax rate/i, entity: 'taxRate', kind: 'pct' },
  { re: /^wacc|discount rate/i, entity: 'wacc', kind: 'pct' },
  { re: /terminal growth|perpetual growth/i, entity: 'terminalGrowth', kind: 'pct' },
  { re: /rent growth|revenue growth|growth rate/i, entity: 'growth', kind: 'pct' },
  { re: /ebitda margin/i, entity: 'ebitdaMargin', kind: 'pct' },
  { re: /gross margin/i, entity: 'grossMargin', kind: 'pct' },
  { re: /churn/i, entity: 'churn', kind: 'pct' },
  { re: /^cac\b/i, entity: 'cac', kind: 'num' },
  { re: /arpa/i, entity: 'arpa', kind: 'num' },
  { re: /new customers/i, entity: 'newCust', kind: 'num' },
  { re: /opening customers|customers at start/i, entity: 'openCust', kind: 'num' },
  { re: /spot price|current share price|underlying price|409a/i, entity: 'spot', kind: 'num' },
  { re: /^strike|exercise price/i, entity: 'strike', kind: 'num' },
  { re: /volatility/i, entity: 'vol', kind: 'pct' },
  { re: /risk[- ]free/i, entity: 'riskFree', kind: 'pct' },
  { re: /time to expiry|maturity|expiry \(years\)/i, entity: 'maturity', kind: 'num' },
  { re: /capacity \(mw\)|installed capacity/i, entity: 'mw', kind: 'num' },
  { re: /capacity factor/i, entity: 'capacityFactor', kind: 'pct' },
  { re: /tariff|ppa price/i, entity: 'tariff', kind: 'num' },
  { re: /target dscr/i, entity: 'dscr', kind: 'mult' },
  { re: /capex per mw/i, entity: 'capexPerMw', kind: 'num' },
  { re: /shares outstanding|diluted shares/i, entity: 'shares', kind: 'num' },
  { re: /^share price/i, entity: 'sharePrice', kind: 'num' },
];

const MONTHS_RE = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[- ']?\d{0,4}$/i;
function isPeriod(c: unknown): boolean {
  if (typeof c === 'number') return Number.isInteger(c) && c >= 1990 && c <= 2100;
  if (typeof c !== 'string') return false;
  const s = c.trim();
  return /^(fy|cy|h[12]|q[1-4])?\s*[-']?\s*(19|20)?\d{2}\s*[aebfp]?$/i.test(s) && /\d/.test(s) && s.length <= 9 && !/^\d{1,2}$/.test(s)
    || /^y\d+$/i.test(s) || MONTHS_RE.test(s) || /^(ltm|ttm)$/i.test(s);
}

const UNIT_WORD = /\d\s*(bn|b|mn|mm|m|million|billion|k|thousand|cr|crore|crores|l|lk|lakh|lakhs)\b/i;
/** Reads numbers the way people type them: 1,200  (500)  12%  $1.2M  AED 3.5k  1.234,50  "approx 80". Unit words become millions. */
const num = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v !== 'string') return null;
  const q = parseQty(v);
  if (!q.ok || q.n === null) return null;
  let n = q.n;
  if (q.pct) return n / 100;
  if (UNIT_WORD.test(v) || /\b(crores?|lakhs?)\b/i.test(v)) n = n / 1e6;
  return n;
};
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v));

/* ------------------------------- parsing core ------------------------------- */

export function sheetsFromBuffer(buf: ArrayBuffer): SheetData[] {
  const wb = XLSX.read(buf, { type: 'array' });
  return wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const rows = XLSX.utils.sheet_to_json<(string | number | null)[]>(ws, { header: 1, blankrows: true, defval: null, raw: true });
    return { name, rows: rows as (string | number | null)[][] };
  });
}

export async function parseWorkbookFile(file: File): Promise<ParsedWorkbook> {
  const lower = file.name.toLowerCase();
  let sheets: SheetData[];
  if (lower.endsWith('.csv')) {
    const text = await file.text();
    const wb = XLSX.read(text, { type: 'string' });
    sheets = wb.SheetNames.map((name) => ({
      name: name === 'Sheet1' ? file.name.replace(/\.csv$/i, '') : name,
      rows: XLSX.utils.sheet_to_json<(string | number | null)[]>(wb.Sheets[name], { header: 1, blankrows: true, defval: null, raw: true }) as (string | number | null)[][],
    }));
  } else {
    sheets = sheetsFromBuffer(await file.arrayBuffer());
  }
  return analyseSheets(file.name, sheets);
}

export function parseSample(s: SampleDef): ParsedWorkbook {
  return analyseSheets(s.fileName, s.sheets);
}

/** Build an .xlsx Blob for a sample so visitors can also download and re-upload it. */
export function sampleToBlob(s: SampleDef): Blob {
  const wb = XLSX.utils.book_new();
  for (const sh of s.sheets) {
    const ws = XLSX.utils.aoa_to_sheet(sh.rows.map((r) => r.map((c) => (c === null ? '' : c))));
    ws['!cols'] = [{ wch: 36 }, ...Array(10).fill({ wch: 16 })];
    XLSX.utils.book_append_sheet(wb, ws, sh.name.slice(0, 31));
  }
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

function unitScale(sheet: SheetData): number {
  const head = sheet.rows.slice(0, 6).flat().map(str).join(' ').toLowerCase();
  if (/in thousands|'000|\b000s\b|\bk\)|usd k|aed k|\(k\)/.test(head)) return 0.001;
  if (/in billions|\bbn\b|billion/.test(head)) return 1000;
  if (/crore|\bcr\b/.test(head)) return 10;
  if (/lakh/.test(head)) return 0.1;
  return 1;
}

/** Years down the first column and line items across the top: flip it so the normal reader can use it. */
export function transposeIfNeeded(sh: SheetData): SheetData {
  const hasPeriodRow = sh.rows.slice(0, 14).some((r) => r.filter(isPeriod).length >= 2);
  if (hasPeriodRow) return sh;
  for (let r = 0; r < Math.min(sh.rows.length, 14); r++) {
    const labels = sh.rows[r].filter((c) => typeof c === 'string' && LINE_ITEMS.some((d) => d.re.test(c.trim())));
    if (labels.length < 3) continue;
    const below = sh.rows.slice(r + 1, r + 12).filter((row) => isPeriod(row[0]));
    if (below.length < 2) continue;
    const width = Math.max(...sh.rows.slice(r).map((x) => x.length));
    const rows: (string | number | null)[][] = [];
    const head = sh.rows.slice(0, r);
    for (let c = 0; c < width; c++) rows.push(sh.rows.slice(r).map((x) => x[c] ?? null));
    return { name: sh.name, rows: [...head, ...rows] };
  }
  return sh;
}

export function analyseSheets(fileName: string, sheetsIn: SheetData[]): ParsedWorkbook {
  const sheets = sheetsIn.map(transposeIfNeeded);
  const items: DetectedItem[] = [];
  const datasets: ParsedWorkbook['datasets'] = {};
  const warnings: string[] = [];
  const facts: Entities = {};

  for (const sh of sheets) {
    const tbl = detectTable(sh);
    if (tbl) {
      datasets[tbl.key] = tbl.rows;
      continue;
    }
    const scale = unitScale(sh);
    // locate period header
    let headerIdx = -1;
    let periodCols: number[] = [];
    for (let r = 0; r < Math.min(sh.rows.length, 14); r++) {
      const cols = sh.rows[r].map((c, i) => (isPeriod(c) ? i : -1)).filter((i) => i >= 0);
      if (cols.length >= 2) { headerIdx = r; periodCols = cols; break; }
    }
    const periods = headerIdx >= 0 ? periodCols.map((i) => str(sh.rows[headerIdx][i])) : [];
    for (let r = 0; r < sh.rows.length; r++) {
      if (r === headerIdx) continue;
      const row = sh.rows[r];
      const labelIdx = row.findIndex((c) => typeof c === 'string' && c.trim().length > 0);
      if (labelIdx < 0) continue;
      const label = str(row[labelIdx]);
      let values: number[];
      if (periodCols.length) {
        values = periodCols.map((ci) => num(row[ci])).filter((v): v is number => v !== null);
        if (values.length !== periodCols.length) values = values.length >= 2 ? values : [];
      } else {
        values = row.slice(labelIdx + 1).map(num).filter((v): v is number => v !== null);
      }
      if (!values.length) continue;
      const li = LINE_ITEMS.find((d) => d.re.test(label));
      if (li && (periodCols.length || values.length >= 2)) {
        if (!items.some((x) => x.key === li.key)) items.push({ key: li.key, label, sheet: sh.name, periods: periods.length ? periods : values.map((_, i) => `P${i + 1}`), values: values.map((v) => v * scale) });
        continue;
      }
      // key fact: label + single value
      const kf = KEY_FACTS.find((k) => k.re.test(label));
      if (kf && facts[kf.entity] === undefined) {
        let v = values[0];
        if (kf.kind === 'pct' && Math.abs(v) > 1) v /= 100;
        if (kf.kind === 'money') v *= scale;
        facts[kf.entity] = v;
      } else if (li && values.length === 1) {
        if (!items.some((x) => x.key === li.key)) items.push({ key: li.key, label, sheet: sh.name, periods: ['Value'], values: [values[0] * scale] });
      }
    }
  }
  const entities: Entities = { ...deriveEntities(items), ...facts };
  if (!sheets.length) warnings.push('No worksheets were found in the file.');
  if (!items.length && !Object.keys(datasets).length && !Object.keys(facts).length) {
    warnings.push('No recognisable financial line items or tables were detected. Describe your inputs in the prompt box, or add the BYOK AI enhancer in Settings.');
  }
  return { fileName, sheets, items, datasets, entities, warnings };
}

/* --------------------------- entity derivation --------------------------- */

const last = (a: number[]) => a[a.length - 1];
export function deriveEntities(items: DetectedItem[]): Entities {
  const g = (k: string) => items.find((i) => i.key === k);
  const e: Entities = {};
  const rev = g('revenue');
  if (rev) {
    let scale = 1;
    if (Math.abs(last(rev.values)) > 5e6) scale = 1e-6; // looks like whole units, convert to millions
    const rv = rev.values.map((v) => v * scale);
    e.revenue = last(rv);
    if (rv.length >= 2 && rv[0] > 0 && last(rv) > 0) e.growth = Math.pow(last(rv) / rv[0], 1 / (rv.length - 1)) - 1;
    const at = (key: string) => { const it = g(key); return it ? last(it.values) * scale : undefined; };
    const cogs = at('cogs'), opex = at('opex'), ebitda = at('ebitda'), da = at('da'), capex = at('capex'), tax = at('tax'), ni = at('netIncome'), debt = at('debt'), cash = at('cash');
    if (cogs !== undefined) { e.grossMargin = (e.revenue - Math.abs(cogs)) / e.revenue; e.cogsPct = Math.abs(cogs) / e.revenue; }
    if (ebitda !== undefined) { e.ebitda = ebitda; e.ebitdaMargin = ebitda / e.revenue; }
    else if (cogs !== undefined && opex !== undefined) { e.ebitda = e.revenue - Math.abs(cogs) - Math.abs(opex); e.ebitdaMargin = e.ebitda / e.revenue; }
    if (da !== undefined) e.daPct = Math.abs(da) / e.revenue;
    if (capex !== undefined) e.capexPct = Math.abs(capex) / e.revenue;
    if (tax !== undefined && ni !== undefined && ni + tax > 0) e.taxRate = Math.abs(tax) / (ni + Math.abs(tax));
    if (ni !== undefined) e.netIncome = ni;
    if (debt !== undefined) e.debt = debt;
    if (cash !== undefined) e.cash = cash;
    if (debt !== undefined || cash !== undefined) e.netDebt = (debt ?? 0) - (cash ?? 0);
  } else {
    const eb = g('ebitda');
    if (eb) e.ebitda = last(eb.values);
    const d = g('debt'), c = g('cash');
    if (d) e.debt = last(d.values);
    if (c) e.cash = last(c.values);
    if (d || c) e.netDebt = (d ? last(d.values) : 0) - (c ? last(c.values) : 0);
  }
  return e;
}

/* ----------------------------- table detection ----------------------------- */

type TableKey = 'peers' | 'deals' | 'unitmix' | 'chain' | 'divisions' | 'entities';
const SYN = {
  name: /^(company|name|ticker|peer|entity|division|segment|target|unit type|type|asset)\b/i,
  price: /share price|^price/i,
  shares: /shares|share count/i,
  mcap: /market cap|mkt cap|equity value/i,
  debt: /^(total )?debt|borrowings/i,
  cash: /^cash/i,
  ev: /^ev\b|enterprise value|transaction (value|ev)/i,
  revenue: /revenue|sales/i,
  ebitda: /ebitda/i,
  netIncome: /net income|net profit|^pat\b|earnings/i,
  date: /date|announced|period/i,
  premium: /premium/i,
  units: /^units?\b|count|no\. of/i,
  sqft: /sq\s?ft|area|size/i,
  rent: /rent/i,
  strike: /strike/i,
  vol: /vol|^iv\b|implied/i,
  basis: /basis|method|approach/i,
  metric: /^metric|ebitda|revenue|ebit\b|nav|earnings/i,
  multiple: /multiple/i,
  ccy: /currency|ccy/i,
  fx: /^fx( rate)?$|exchange rate|rate to/i,
  fxPrior: /prior|budget|previous/i,
  cogs: /cogs|cost of/i,
  opex: /opex|operating exp/i,
  da: /d&a|deprec/i,
  interest: /interest/i,
  taxRate: /tax/i,
  ic: /interco|inter-co/i,
};

interface Table { key: TableKey; rows: DatasetRow[] }
function colMap(header: string[], defs: Record<string, RegExp>): Record<string, number> {
  const m: Record<string, number> = {};
  header.forEach((h, i) => {
    for (const [k, re] of Object.entries(defs)) if (m[k] === undefined && re.test(h)) { m[k] = i; break; }
  });
  return m;
}

function detectTable(sh: SheetData): Table | null {
  const nm = sh.name.toLowerCase();
  // header row = first row with >=3 non-empty cells, at least 2 strings
  let h = -1;
  for (let r = 0; r < Math.min(sh.rows.length, 12); r++) {
    const row = sh.rows[r];
    const nonEmpty = row.filter((c) => c !== null && c !== '');
    const strings = row.filter((c) => typeof c === 'string' && c.trim());
    if (nonEmpty.length >= 3 && strings.length >= 3 && !row.some(isPeriod)) { h = r; break; }
  }
  if (h < 0) return null;
  const header = sh.rows[h].map(str);
  const body: (string | number | null)[][] = [];
  for (let r = h + 1; r < sh.rows.length; r++) {
    const row = sh.rows[r];
    if (!row || row[0] === null || row[0] === '') break;
    body.push(row);
  }
  if (!body.length) return null;
  const hs = header.join(' ').toLowerCase();
  const n = (row: (string | number | null)[], i: number | undefined) => (i === undefined ? 0 : num(row[i]) ?? 0);
  const s = (row: (string | number | null)[], i: number | undefined) => (i === undefined ? '' : str(row[i]));

  if (/rent roll|unit mix|units/.test(nm) || (/unit/.test(hs) && /sq\s?ft|area/.test(hs) && /rent/.test(hs))) {
    const m = colMap(header, { type: SYN.name, units: SYN.units, sqft: SYN.sqft, rent: SYN.rent });
    const rows: DatasetRow[] = body.map((r) => {
      const units = n(r, m.units), sqft = n(r, m.sqft);
      let rent = n(r, m.rent);
      const rh = (header[m.rent] ?? '').toLowerCase();
      if (!/psf|per sq|sqft|sq ft/.test(rh) && sqft > 0) rent = (/month/.test(rh) ? rent * 12 : rent) / sqft;
      return { type: s(r, m.type), units, sqft, rentPsf: Math.round(rent * 100) / 100 };
    }).filter((r) => (r.units as number) > 0);
    return rows.length ? { key: 'unitmix', rows } : null;
  }
  if (/strike/.test(nm) && !/spot/.test(hs) || (/strike/.test(hs) && /vol|iv|implied/.test(hs))) {
    const m = colMap(header, { strike: SYN.strike, vol: SYN.vol });
    if (m.strike === undefined) return null;
    const rows = body.map((r) => ({ strike: n(r, m.strike), vol: n(r, m.vol) > 1 ? n(r, m.vol) / 100 : n(r, m.vol) })).filter((r) => r.strike > 0 && r.vol > 0);
    return rows.length ? { key: 'chain', rows } : null;
  }
  if (/divis|segment|sotp/.test(nm) || (/division|segment/.test(hs) && /multiple/.test(hs))) {
    const m = colMap(header, { name: SYN.name, basis: SYN.basis, metric: SYN.metric, multiple: SYN.multiple });
    if (m.multiple === undefined) return null;
    const rows = body.map((r) => ({
      name: s(r, m.name) || 'Division',
      basis: s(r, m.basis) || (m.metric !== undefined && /revenue/i.test(header[m.metric]) ? 'EV/Revenue' : 'EV/EBITDA'),
      metric: n(r, m.metric),
      multiple: n(r, m.multiple),
    }));
    return { key: 'divisions', rows };
  }
  if (/entit|subsidiar|regional/.test(nm) || (/entity/.test(hs) && /fx|currency/.test(hs))) {
    const m = colMap(header, { name: SYN.name, ccy: SYN.ccy, fxPrior: SYN.fxPrior, fx: SYN.fx, revenue: SYN.revenue, cogs: SYN.cogs, opex: SYN.opex, da: SYN.da, interest: SYN.interest, taxRate: SYN.taxRate, icSales: SYN.ic });
    if (m.revenue === undefined) return null;
    const rows = body.slice(0, 4).map((r) => ({
      name: s(r, m.name), ccy: s(r, m.ccy), fx: n(r, m.fx) || 1, fxPrior: n(r, m.fxPrior) || n(r, m.fx) || 1,
      revenue: n(r, m.revenue), cogs: n(r, m.cogs), opex: n(r, m.opex), da: n(r, m.da), interest: n(r, m.interest),
      taxRate: n(r, m.taxRate) > 1 ? n(r, m.taxRate) / 100 : n(r, m.taxRate), icSales: n(r, m.icSales),
    }));
    return { key: 'entities', rows };
  }
  if (/precedent|transaction|deal/.test(nm) || (/target/.test(hs) && /premium|ev/.test(hs))) {
    const m = colMap(header, { target: SYN.name, date: SYN.date, ev: SYN.ev, revenue: SYN.revenue, ebitda: SYN.ebitda, premium: SYN.premium });
    if (m.ev === undefined) return null;
    const rows = body.map((r) => {
      const pr = n(r, m.premium);
      return { target: s(r, m.target), date: s(r, m.date), ev: n(r, m.ev), revenue: n(r, m.revenue), ebitda: n(r, m.ebitda), premium: pr > 1 ? pr / 100 : pr };
    });
    return { key: 'deals', rows };
  }
  if (/peer|comps?|multiple|trading|compar/.test(nm) || (/ebitda/.test(hs) && /(market cap|price|\bev\b|enterprise)/.test(hs))) {
    const m = colMap(header, { name: SYN.name, price: SYN.price, shares: SYN.shares, mcap: SYN.mcap, debt: SYN.debt, cash: SYN.cash, ev: SYN.ev, revenue: SYN.revenue, ebitda: SYN.ebitda, netIncome: SYN.netIncome });
    if (m.ebitda === undefined && m.revenue === undefined) return null;
    const rows = body.map((r) => {
      let price = n(r, m.price), shares = n(r, m.shares), debt = n(r, m.debt), cash = n(r, m.cash);
      const mcap = n(r, m.mcap), ev = n(r, m.ev);
      if (!price || !shares) {
        if (mcap) { price = mcap; shares = 1; if (ev && !debt) debt = Math.max(0, ev - mcap); }
        else if (ev) { price = ev; shares = 1; debt = 0; cash = 0; }
      }
      return { name: s(r, m.name), price, shares, debt, cash, revenue: n(r, m.revenue), ebitda: n(r, m.ebitda), netIncome: n(r, m.netIncome) };
    });
    return { key: 'peers', rows };
  }
  return null;
}
