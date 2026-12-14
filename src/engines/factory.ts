import type { BuildCtx, ChartSpec, Commentary, DatasetDef, DatasetRow, EngineDef, FieldDef, Fmt, KV, KPI, ModelId, Row, Schedule } from '../types/models';
import { K, KP, sensGrid } from './common';

/**
 * Formula-first engine factory.
 * Each row and each result is written once, as a formula in the same row language the Excel export uses.
 * The numbers shown in the app are produced by evaluating that exact text, so the app and the workbook
 * cannot drift apart: what you see on screen is what the Excel formula computes.
 */

export interface RowSpec {
  id: string;
  label: string;
  fmt: Fmt;
  bold?: boolean;
  /** Formula used from column 1 onward (and column 0 too unless f0 is given). */
  f: string;
  /** Column 0 formula. `null` leaves column 0 empty (value 0). */
  f0?: string | null;
}
export interface SchedSpec { id: string; title: string; rows: RowSpec[] }
export interface KvSpec { id: string; label: string; fmt: Fmt; f: string; group: string }
export interface Vars { p: Record<string, number>; V: Record<string, number>; R: Record<string, number[]>; cur: string; n: number }
export interface IndustrySpec {
  id: ModelId; label: string; short: string; description: string; keywords: [RegExp, number][];
  fields: FieldDef[];
  n?: number;
  datasets?: DatasetDef[];
  /** Returns display names for placeholders such as 'Division 1'. Applied to every label in the result. */
  names?: (d: Record<string, DatasetRow[]>) => Record<string, string>;
  firstCol?: string;
  scheds: SchedSpec[];
  kvs: KvSpec[];
  kpis: { label: string; kv: string; sub?: (v: Vars) => string }[];
  charts: { id: string; title: string; kind: ChartSpec['kind']; fmt: Fmt; secondaryFmt?: Fmt; from?: number; series: { name: string; row?: string; constKey?: string; type?: 'bar' | 'line'; secondary?: boolean }[] }[];
  sens?: { title: string; rowLabel: string; colLabel: string; rowKey: string; rowStep: number; rowFmt: Fmt; colKey: string; colVals: (p: Record<string, number>) => number[]; colFmt: Fmt; kv: string; fmt: Fmt };
  text: (v: Vars) => Commentary;
  deck: { projTitle: string; rows: string[]; cashTitle: string; coverage: string[]; valuationTitle: string };
}

/* --------------------------- formula evaluator --------------------------- */

const flat = (a: unknown[]): number[] => a.flatMap((x) => (Array.isArray(x) ? flat(x) : [Number(x)]));
const excelRound = (x: number, d = 0) => { const m = Math.pow(10, d); return (x < 0 ? -1 : 1) * Math.round(Math.abs(x) * m + Number.EPSILON * Math.abs(x) * m) / m; };
const FN = {
  IF: (c: unknown, a: number, b: number) => (c ? a : b),
  MAX: (...a: unknown[]) => Math.max(...flat(a)),
  MIN: (...a: unknown[]) => Math.min(...flat(a)),
  SUM: (...a: unknown[]) => flat(a).reduce((s, x) => s + x, 0),
  AVERAGE: (...a: unknown[]) => { const f = flat(a); return f.reduce((s, x) => s + x, 0) / f.length; },
  ABS: Math.abs, SQRT: Math.sqrt, EXP: Math.exp, LN: Math.log,
  ROUND: excelRound,
  IRR: (...a: unknown[]) => {
    const cf = flat(a);
    const npv = (r: number) => cf.reduce((s, x, i) => s + x / Math.pow(1 + r, i), 0);
    let lo = -0.95, hi = 10;
    if (npv(lo) * npv(hi) > 0) return NaN;
    for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; if (npv(lo) * npv(mid) <= 0) hi = mid; else lo = mid; }
    return (lo + hi) / 2;
  },
  AND: (...a: unknown[]) => a.every(Boolean),
  OR: (...a: unknown[]) => a.some(Boolean),
};
const FN_NAMES = Object.keys(FN);
const FN_VALS = Object.values(FN);

interface Tok { raw: string }
interface Compiled { fn: (...a: unknown[]) => number; toks: Tok[] }
const cache = new Map<string, Compiled>();
function compile(tpl: string): Compiled {
  const hit = cache.get(tpl);
  if (hit) return hit;
  const toks: Tok[] = [];
  let expr = tpl.replace(/\{([^{}]+)\}/g, (_m, raw: string) => { toks.push({ raw }); return `$${toks.length - 1}`; });
  expr = expr.replace(/\^/g, '**').replace(/<>/g, '!==').replace(/(?<![<>!=])=(?!=)/g, '===');
  const params = toks.map((_t, i) => `$${i}`);
  const fn = new Function(...FN_NAMES, ...params, `return (${expr});`) as (...a: unknown[]) => number;
  const c: Compiled = { fn: (...vals: unknown[]) => fn(...FN_VALS, ...vals), toks };
  cache.set(tpl, c);
  return c;
}

interface EvalEnv {
  p: Record<string, number>;
  kv: Record<string, number>;
  rows: Record<string, number[]>;
  ncols: number;
  col?: number;
}
function tokenValue(raw: string, env: EvalEnv, tpl: string): number | number[] {
  if (raw.startsWith('p.')) { const k = raw.slice(2); if (!(k in env.p)) throw new Error(`Unknown assumption "${k}" in: ${tpl}`); return env.p[k]; }
  if (raw.startsWith('kv.')) { const k = raw.slice(3); if (!(k in env.kv)) throw new Error(`Result "${k}" used before it is defined in: ${tpl}`); return env.kv[k]; }
  let id = raw; let kind: 'same' | 'off' | 'at' | 'range' = 'same'; let arg = ''; let m: RegExpMatchArray | null;
  if ((m = raw.match(/^([A-Za-z_]\w*)\[([+-]\d+)\]$/))) { id = m[1]; kind = 'off'; arg = m[2]; }
  else if ((m = raw.match(/^([A-Za-z_]\w*)@(\w+)$/))) { id = m[1]; kind = 'at'; arg = m[2]; }
  else if ((m = raw.match(/^([A-Za-z_]\w*):(.+)$/))) { id = m[1]; kind = 'range'; arg = m[2]; }
  const row = env.rows[id];
  if (!row) throw new Error(`Unknown row "${id}" in: ${tpl}`);
  const last = env.ncols - 1;
  const pc = (s: string) => (s === 'last' ? last : s === 'first' ? 0 : parseInt(s, 10));
  const at = (c: number) => { if (c < 0 || c > last) return 0; const v = row[c]; if (v === undefined) throw new Error(`Row "${id}" used before it is calculated in: ${tpl}`); return v; };
  if (kind === 'same') return at(env.col as number);
  if (kind === 'off') return at((env.col as number) + parseInt(arg, 10));
  if (kind === 'at') return at(pc(arg));
  if (arg === '*') return row.slice(0, ncolsOf(env));
  const [a, b] = arg.split('..');
  return row.slice(Math.max(0, pc(a)), Math.min(last, pc(b ?? a)) + 1);
}
const ncolsOf = (e: EvalEnv) => e.ncols;
function evalFormula(tpl: string, env: EvalEnv): number {
  const c = compile(tpl);
  return c.fn(...c.toks.map((t) => tokenValue(t.raw, env, tpl)));
}

/* ------------------------------- engine ------------------------------- */

export function industryEngine(spec: IndustrySpec): EngineDef {
  const n = spec.n ?? 5;
  const ncols = n + 1;
  const cols = [spec.firstCol ?? 'Y0 (LTM)', ...Array.from({ length: n }, (_, i) => `Y${i + 1}`)];
  const engine: EngineDef = {
    id: spec.id, label: spec.label, short: spec.short, description: spec.description, keywords: spec.keywords,
    unit: 'm', fields: spec.fields, datasets: spec.datasets ?? [],
    build(p, _d, ctx: BuildCtx) {
      const out = base(p, _d, ctx);
      if (!spec.names) return out;
      const map = spec.names(_d);
      const re = new RegExp(Object.keys(map).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
      const walk = (v: unknown): unknown => {
        if (typeof v === 'string') return v.replace(re, (m) => map[m] ?? m);
        if (Array.isArray(v)) return v.map(walk);
        if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, k === 'f' || k === 'id' ? x : walk(x)]));
        return v;
      };
      return walk(out) as typeof out;
    },
  };
  const base = (p: Record<string, number>, _d: Record<string, DatasetRow[]>, ctx: BuildCtx) => {
    {
      const rows: Record<string, number[]> = {};
      for (const s of spec.scheds) for (const r of s.rows) rows[r.id] = new Array(ncols).fill(undefined);
      const kvv: Record<string, number> = {};
      const env: EvalEnv = { p, kv: kvv, rows, ncols };
      for (let c = 0; c < ncols; c++) {
        env.col = c;
        for (const s of spec.scheds) for (const r of s.rows) {
          const f = c === 0 && r.f0 !== undefined ? r.f0 : r.f;
          rows[r.id][c] = f === null ? 0 : evalFormula(f, env);
        }
      }
      env.col = undefined;
      for (const k of spec.kvs) kvv[k.id] = evalFormula(k.f, env);

      const schedules: Schedule[] = spec.scheds.map((s) => ({
        id: s.id, title: s.title, columns: cols,
        rows: s.rows.map((r): Row => ({ id: r.id, label: r.label, values: rows[r.id], fmt: r.fmt, bold: r.bold, f: (c: number) => (c === 0 && r.f0 !== undefined ? r.f0 : r.f) })),
      }));
      const valuation: KV[] = spec.kvs.map((k) => K(k.id, k.label, kvv[k.id], k.fmt, k.f, k.group));
      const vars: Vars = { p, V: kvv, R: rows, cur: ctx.currency, n };
      const kpis: KPI[] = spec.kpis.map((k) => {
        const kv = spec.kvs.find((x) => x.id === k.kv)!;
        return KP(k.label, kvv[k.kv], kv.fmt, `{kv.${k.kv}}`, k.sub ? k.sub(vars) : undefined);
      });
      let sens;
      if (spec.sens && !ctx.noSens) {
        const sp = spec.sens;
        const kvFmt = spec.kvs.find((x) => x.id === sp.kv)!.fmt;
        void kvFmt;
        const rowVals = [-2, -1, 0, 1, 2].map((i) => p[sp.rowKey] + i * sp.rowStep);
        sens = sensGrid({
          title: sp.title, rowLabel: sp.rowLabel, colLabel: sp.colLabel, rowVals, colVals: sp.colVals(p), rowFmt: sp.rowFmt, colFmt: sp.colFmt, fmt: sp.fmt,
          baseRow: 2, baseCol: sp.colVals(p).findIndex((v) => Math.abs(v - p[sp.colKey]) < 1e-12),
          eval: (r, c) => engine.build({ ...p, [sp.rowKey]: r, [sp.colKey]: c }, _d, { ...ctx, noSens: true }).valuation.find((x) => x.id === sp.kv)!.value,
        });
        if (sens.baseCol < 0) sens.baseCol = Math.floor(sens.colVals.length / 2);
      }
      const charts: ChartSpec[] = spec.charts.map((ch) => {
        const from = ch.from ?? 0;
        return {
          id: ch.id, title: ch.title, kind: ch.kind, fmt: ch.fmt, secondaryFmt: ch.secondaryFmt, categories: cols.slice(from),
          series: ch.series.map((s) => ({ name: s.name, type: s.type, secondary: s.secondary, values: s.row ? rows[s.row].slice(from) : new Array(ncols - from).fill(p[s.constKey as string]) })),
        };
      });
      const dk = spec.deck;
      const lab = (id: string) => spec.scheds.flatMap((s) => s.rows).find((r) => r.id === id)!;
      return {
        kpis, schedules, valuation, sens, charts, commentary: spec.text(vars),
        deck: {
          projTitle: dk.projTitle,
          projTable: { columns: cols, rows: dk.rows.map((id) => ({ label: lab(id).label, values: rows[id], fmt: lab(id).fmt, bold: lab(id).bold })) },
          cashTitle: dk.cashTitle,
          coverage: dk.coverage.map((id) => { const k = spec.kvs.find((x) => x.id === id)!; return { label: k.label, value: kvv[id], fmt: k.fmt }; }),
          valuationTitle: dk.valuationTitle,
        },
      };
    }
  };
  return engine;
}
