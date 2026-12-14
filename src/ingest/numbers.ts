// Forgiving number reader for real-world spreadsheets, CSVs and PDF text.
// Handles: 1,200  1.200,50  (500)  12%  $1.2M  ₹18.5 L  AED 3.5k  ~120  120+  120-150  "approx 80 FTE"  n/a  -

export type Ccy = 'USD' | 'INR' | 'AED' | 'GBP' | 'EUR';

export interface Qty {
  n: number | null;
  pct?: boolean;
  ccy?: Ccy;
  note?: string; // something worth telling the user (a range was averaged, etc.)
  ok: boolean; // false when the text is not a number at all
}

const EMPTY = /^(?:|-+|–|—|n\/?a|na|nil|none|null|tbd|tba|tbc|\?+|x|\.+|not applicable|not available|no data)$/i;

export function detectCcy(s: string): Ccy | undefined {
  if (/₹|\binr\b|\brs\.?\b|\brupees?\b|\blpa\b|\blakhs?\b|\blacs?\b|\bcrores?\b|\bcr\b/i.test(s)) return 'INR';
  if (/\baed\b|\bdhs?\b|dirhams?|د\.إ/i.test(s)) return 'AED';
  if (/£|\bgbp\b/i.test(s)) return 'GBP';
  if (/€|\beur\b|\beuros?\b/i.test(s)) return 'EUR';
  if (/\$|\busd\b|\bus\$/i.test(s)) return 'USD';
  return undefined;
}

function mult(s: string): number {
  if (/\bcrores?\b|\bcr\b/i.test(s)) return 1e7;
  if (/\blakhs?\b|\blacs?\b|\blpa\b|\d\s*l\b|\d\s*lk\b/i.test(s)) return 1e5;
  if (/\b(?:bn|billion|b)\b|\d\s*b\b|\d\s*bn\b/i.test(s)) return 1e9;
  if (/\b(?:mn|mm|mil|million|m)\b|\d\s*m\b|\d\s*(?:mn|mm)\b/i.test(s)) return 1e6;
  if (/\b(?:thousand|k)\b|\d\s*k\b/i.test(s)) return 1e3;
  return 1;
}

/** Turn "1.234,56", "1,234.56", "1 234", "1.234.567", "12,5" into a JS number. */
export function plainNumber(raw: string, integerLike = false): number | null {
  let t = raw.replace(/[\s  ']/g, '');
  if (!/^[+-]?[\d.,]+$/.test(t)) return null;
  let sign = 1;
  if (t.startsWith('-')) { sign = -1; t = t.slice(1); } else if (t.startsWith('+')) t = t.slice(1);
  const dots = (t.match(/\./g) ?? []).length;
  const commas = (t.match(/,/g) ?? []).length;
  let out: string;
  if (dots && commas) {
    // the later separator is the decimal one
    out = t.lastIndexOf('.') > t.lastIndexOf(',') ? t.replace(/,/g, '') : t.replace(/\./g, '').replace(',', '.');
  } else if (commas) {
    if (commas === 1 && /,\d{1,2}$/.test(t) && !integerLike) out = t.replace(',', '.');
    else if (/^\d{1,3}(,\d{3})+$/.test(t)) out = t.replace(/,/g, '');
    else if (commas === 1 && /,\d{3}$/.test(t)) out = t.replace(',', '');
    else out = t.replace(',', '.');
  } else if (dots) {
    if (dots > 1) out = /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : '';
    else if (integerLike && /^\d{1,3}\.\d{3}$/.test(t)) out = t.replace('.', '');
    else out = t;
  } else out = t;
  if (!out) return null;
  const v = Number(out);
  return Number.isFinite(v) ? sign * v : null;
}

export function parseQty(v: unknown, opts: { integerLike?: boolean } = {}): Qty {
  if (typeof v === 'number') return Number.isFinite(v) ? { n: v, ok: true } : { n: null, ok: false };
  if (v === null || v === undefined) return { n: null, ok: true };
  if (typeof v === 'boolean') return { n: null, ok: false };
  let s = String(v).replace(/[\u2212\u2012\u2013]/g, (c) => (c === '\u2212' ? '-' : c)).trim();
  if (EMPTY.test(s)) return { n: null, ok: true };
  const isMult = /^\s*-?\d[\d.,]*\s*[x×]\s*$/i.test(s);
  if (isMult) { const m = plainNumber(s.replace(/[x×\s]/gi, '')); return m === null ? { n: null, ok: false } : { n: m, ok: true }; }
  const ccy = detectCcy(s);
  let note: string | undefined;
  // footnote marks and approximation words
  s = s.replace(/[*†‡§¹²³⁴⁵]+$/g, '').replace(/^(?:approx\.?|approximately|about|around|circa|c\.|est\.?|~|≈|ca\.?)\s*/i, '').trim();
  s = s.replace(/\s*(?:\+|plus)$/i, '').replace(/^[<>≥≤]=?\s*/, '');
  // negative in brackets
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  // percent
  const isPct = /%|\bpercent\b|\bpct\b/i.test(s);
  // range: 120-150, 120 to 150
  const rng = /^(-?[\d.,]+)\s*(?:-|–|—|to)\s*(-?[\d.,]+)(.*)$/i.exec(s.replace(/[$€£₹]/g, ''));
  if (rng && /\d/.test(rng[1]) && !/^-/.test(s)) {
    const a = plainNumber(rng[1], opts.integerLike), b = plainNumber(rng[2], opts.integerLike);
    if (a !== null && b !== null && b >= a) {
      note = `range ${rng[1]}-${rng[2]} read as its midpoint`;
      const m = mult(rng[3] ?? '') || 1;
      return { n: ((a + b) / 2) * m * (neg ? -1 : 1), pct: isPct, ccy, note, ok: true };
    }
  }
  // number with unit words
  const m = /^(?:[$€£₹]|us\$|usd|inr|aed|gbp|eur|rs\.?|dhs?|\s)*(-?\s?\d[\d.,']*(?:[  ]\d{3}(?!\d)(?:[.,]\d+)?)*)(.*)$/i.exec(s);
  if (!m) return { n: null, ok: false };
  const numTxt = m[1].replace(/\s+$/, '');
  const tail = m[2] ?? '';
  // a leftover that is clearly not a unit means this is not a number (e.g. "3rd floor" or "Q4 2025")
  const tailClean = tail.replace(/%|\bpercent\b|\bpct\b/gi, '').trim();
  if (tailClean && !/^(?:[kmb]|mn|mm|bn|mil|million|billion|thousand|lakhs?|lacs?|lpa|l|lk|crores?|cr|usd|inr|aed|gbp|eur|fte|ftes|fte's|hc|heads?|people|staff|employees?|seats?|positions?|roles?|resources?|k\s*usd|per\s+\w+|\/\s*\w+|p\.?a\.?|pa|annum|yr|year|months?|mths?|dhs?|rs\.?|rupees?|dirhams?|euros?|\)|\.|,|;)*(?:\s+.*)?$/i.test(tailClean)) {
    return { n: null, ok: false };
  }
  // reject things like dates 12/03/2025 and ids
  if (/\d[/]\d/.test(s) && !/\d\s*\/\s*(?:yr|year|month|mth|annum|fte|head)/i.test(s)) return { n: null, ok: false };
  const base = plainNumber(numTxt.replace(/\s/g, ''), opts.integerLike);
  if (base === null) return { n: null, ok: false };
  const k = mult(s);
  let n = base * k;
  if (neg) n = -n;
  return { n, pct: isPct, ccy, note, ok: true };
}

/** True when the cell is a plausible headcount value (non-negative, whole-ish). */
export const isCount = (q: Qty): boolean => q.ok && q.n !== null && q.n >= 0 && q.n < 1e6;
