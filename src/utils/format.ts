import type { CurrencyCode, Fmt } from '../types/models';

export const CURRENCY_SYMBOL: Record<CurrencyCode, string> = {
  USD: '$',
  AED: 'AED ',
  INR: '₹',
  EUR: '€',
  GBP: '£',
};

export function fmtVal(v: number, f: Fmt): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return 'n.m.';
  switch (f) {
    case 'pct':
      return `${(v * 100).toFixed(1)}%`;
    case 'x':
      return `${v.toFixed(2)}x`;
    case 'int':
      return Math.round(v).toLocaleString('en-US');
    case 'price':
      return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    case 'num2':
      return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    case 'num':
      return v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 1 });
    case 'cur': {
      const a = Math.abs(v);
      const dp = a >= 100 ? 0 : a >= 10 ? 1 : 2;
      const s = a.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
      return v < 0 ? `(${s})` : s;
    }
  }
}

/** "AED 1,234m" style money string for commentary. */
export function money(v: number, cur: CurrencyCode, unit = 'm'): string {
  if (!Number.isFinite(v)) return 'n.m.';
  return `${v < 0 ? '-' : ''}${CURRENCY_SYMBOL[cur]}${fmtVal(Math.abs(v), 'cur')}${unit}`;
}
export const pc = (v: number, dp = 1) => (Number.isFinite(v) ? `${(v * 100).toFixed(dp)}%` : 'n.m.');
export const mx = (v: number, dp = 1) => (Number.isFinite(v) ? `${v.toFixed(dp)}x` : 'n.m.');

/** ExcelJS number format strings. */
export function excelFmt(f: Fmt): string {
  switch (f) {
    case 'cur':
      return '#,##0.0_);(#,##0.0);"-"_)';
    case 'pct':
      return '0.0%;(0.0%);"-"';
    case 'x':
      return '0.00"x"';
    case 'int':
      return '#,##0';
    case 'price':
    case 'num2':
      return '#,##0.00';
    default:
      return '#,##0.0';
  }
}

export const unitWord = (unit: string) => (unit === 'k' ? 'thousands' : unit === 'm' ? 'millions' : 'units');
export const unitShort = (unit: string) => (unit === 'k' ? 'thousand' : unit === 'm' ? 'million' : '');

/** Plain statement of the currency and size of every amount, so a bare number is never ambiguous. */
export function unitLine(currency: CurrencyCode, unit: string): string {
  const sym = CURRENCY_SYMBOL[currency].trim();
  const base = `Amounts are in ${currency} ${unitWord(unit)}. A value of 150 means ${sym}${sym.length > 1 ? ' ' : ''}150 ${unitShort(unit)}.`;
  const extra = currency === 'INR' && unit === 'm' ? ' In Indian terms: 1 crore = 10 million, so INR 18,300 crore is 183,000 million.' : '';
  return `${base}${extra} Percentages show as %, multiples as x, share counts in millions, and per-share prices in whole ${currency}.`;
}

