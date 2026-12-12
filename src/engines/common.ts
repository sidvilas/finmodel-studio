import type {
  BuildCtx,
  Commentary,
  DatasetRow,
  FieldDef,
  Fmt,
  KV,
  KPI,
  Row,
  ScenarioKey,
  Sens,
} from '../types/models';

/* ------------------------------ math ------------------------------ */

export const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
export const mean = (a: number[]) => (a.length ? sum(a) / a.length : 0);
export function percentile(a: number[], p: number): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const pos = (s.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
export const median = (a: number[]) => percentile(a, 0.5);

export function npv(rate: number, flows: number[]): number {
  // Excel NPV: first flow discounted one period
  return flows.reduce((s, c, i) => s + c / Math.pow(1 + rate, i + 1), 0);
}
export function irr(flows: number[]): number {
  const f = (r: number) => flows.reduce((s, c, i) => s + c / Math.pow(1 + r, i), 0);
  let lo = -0.95;
  let hi = 10;
  const flo = f(lo);
  const fhi = f(hi);
  if (!Number.isFinite(flo) || !Number.isFinite(fhi) || flo * fhi > 0) return NaN;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fm = f(mid);
    if (Math.abs(fm) < 1e-10) return mid;
    if (flo * fm < 0) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}
export function pmt(rate: number, n: number, pv: number): number {
  if (rate === 0) return -pv / n;
  return (-pv * rate) / (1 - Math.pow(1 + rate, -n));
}
export function normCdf(x: number): number {
  return 0.5 * (1 + erf(x / Math.SQRT2));
}
function erf(x: number): number {
  // Numerical Recipes erfc Chebyshev (|err| < 1.2e-7) then series for small x for precision
  const ax = Math.abs(x);
  if (ax < 3) {
    let term = ax;
    let s = ax;
    for (let n = 1; n < 80; n++) {
      term *= (-ax * ax) / n;
      s += term / (2 * n + 1);
    }
    return (x < 0 ? -1 : 1) * (2 / Math.sqrt(Math.PI)) * s;
  }
  const t = 1 / (1 + 0.5 * ax);
  const y =
    t *
    Math.exp(
      -ax * ax -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))
    );
  return x >= 0 ? 1 - y : y - 1;
}
export const normPdf = (x: number) => Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI);

/* --------------------------- scenario handling --------------------------- */

export function applyScenario(fields: FieldDef[], p: Record<string, number>, s: ScenarioKey): Record<string, number> {
  const out = { ...p };
  if (s === 'base') return out;
  for (const f of fields) {
    if (!f.sc) continue;
    const d = f.sc[s];
    out[f.key] = f.sc.mode === 'add' ? p[f.key] + d : p[f.key] * (1 + d);
  }
  return out;
}

/* ------------------------------ builders ------------------------------ */

export function R(
  id: string,
  label: string,
  values: number[],
  fmt: Fmt,
  opts: Partial<Row> = {}
): Row {
  return { id, label, values, fmt, ...opts };
}
export const K = (id: string, label: string, value: number, fmt: Fmt, f?: string, group?: string): KV => ({
  id,
  label,
  value,
  fmt,
  f,
  group,
});
export const KP = (label: string, value: number, fmt: Fmt, f?: string, sub?: string): KPI => ({
  label,
  value,
  fmt,
  f,
  sub,
});

/** Evaluate a metric over a rows x cols grid by re-running the engine with overridden params. */
export function sensGrid(opts: {
  title: string;
  rowLabel: string;
  colLabel: string;
  rowVals: number[];
  colVals: number[];
  rowFmt: Fmt;
  colFmt: Fmt;
  fmt: Fmt;
  f?: string;
  eval: (r: number, c: number) => number;
  baseRow?: number;
  baseCol?: number;
}): Sens {
  const values = opts.rowVals.map((r) => opts.colVals.map((c) => {
    const v = opts.eval(r, c);
    return Number.isFinite(v) ? v : NaN;
  }));
  return {
    title: opts.title,
    rowLabel: opts.rowLabel,
    colLabel: opts.colLabel,
    rowVals: opts.rowVals,
    colVals: opts.colVals,
    rowFmt: opts.rowFmt,
    colFmt: opts.colFmt,
    values,
    fmt: opts.fmt,
    f: opts.f,
    baseRow: opts.baseRow ?? Math.floor(opts.rowVals.length / 2),
    baseCol: opts.baseCol ?? Math.floor(opts.colVals.length / 2),
  };
}

export const around = (base: number, step: number, n = 5): number[] =>
  Array.from({ length: n }, (_, i) => base + (i - Math.floor(n / 2)) * step);

export const yearCols = (n: number, firstLabel = 'Y0 (LTM)') => [firstLabel, ...Array.from({ length: n }, (_, i) => `Y${i + 1}`)];

export const getRows = (d: Record<string, DatasetRow[]>, key: string): DatasetRow[] => d[key] ?? [];
export const num = (r: DatasetRow, k: string): number => {
  const v = r[k];
  return typeof v === 'number' ? v : Number(v) || 0;
};

export function mkCommentary(c: Commentary): Commentary {
  return c;
}

export const defaultCtx = (currency: BuildCtx['currency'] = 'USD'): BuildCtx => ({ currency });

/** Formula applies from column k onwards; earlier columns stay hard-coded. */
export const fromCol = (k: number, f: string) => (c: number): string | null => (c >= k ? f : null);
