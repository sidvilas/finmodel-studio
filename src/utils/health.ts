import type { ModelResult, ProjectState } from '../types/models';
import { ENGINE_MAP } from '../engines';
import { fullForm } from './glossary';

export type Level = 'ok' | 'warn' | 'fail';
export interface Check { level: Level; model: string; area: string; msg: string }

const RATE_LIMITS: [RegExp, number, number][] = [
  [/tax rate/i, 0, 0.6],
  [/discount|wacc|cost of (debt|equity)|interest rate|senior interest|mezz/i, 0, 0.4],
  [/terminal growth|perpetual/i, -0.02, 0.06],
  [/churn/i, 0, 0.5],
  [/occupancy|stab/i, 0, 1],
  [/debt weight|debt \/ capital|total debt \(%|consideration in|share of total debt/i, 0, 1],
];

export function healthChecks(p: ProjectState, results: ModelResult[]): Check[] {
  const out: Check[] = [];
  const add = (level: Level, model: string, area: string, msg: string) => out.push({ level, model, area, msg });

  for (const m of p.models) {
    const e = ENGINE_MAP[m.model];
    const r = results.find((x) => x.modelId === m.model);
    if (!r) continue;
    const name = e.short;
    let inputProblems = 0;

    for (const f of e.fields) {
      const v = m.params[f.key] ?? f.def;
      const label = fullForm(f.label);
      if (!Number.isFinite(v)) { add('fail', name, 'Inputs', `"${label}" is not a number.`); inputProblems++; continue; }
      if ((f.fmt === 'cur' || f.fmt === 'price') && f.def > 0 && v < 0) { add('warn', name, 'Inputs', `"${label}" is negative (${v}). Check the sign.`); inputProblems++; }
      for (const [rx, lo, hi] of RATE_LIMITS) {
        if (f.fmt === 'pct' && rx.test(f.label) && (v < lo || v > hi)) { add('warn', name, 'Inputs', `"${label}" is ${(v * 100).toFixed(1)}%, outside the usual range of ${lo * 100}% to ${hi * 100}%.`); inputProblems++; break; }
      }
      if (f.fmt === 'pct' && Math.abs(v) > 3) { add('warn', name, 'Inputs', `"${label}" is ${(v * 100).toFixed(0)}%. If you typed ${v}, enter it as ${v}% (the field expects a percentage).`); inputProblems++; }
      if (!p.caseInfo && (f.fmt === 'cur') && f.def > 0 && v > 0 && (v / f.def > 500 || v / f.def < 1 / 500)) {
        add('warn', name, 'Units', `"${label}" is ${v.toLocaleString('en-US')}, far from the typical ${f.def}. Check units (thousands, millions, crore).`); inputProblems++;
      }
    }

    // results must be finite
    const bad = [...r.kpis.map((k) => ({ l: k.label, v: k.value })), ...r.valuation.map((k) => ({ l: k.label, v: k.value }))].filter((x) => !Number.isFinite(x.v));
    if (bad.length) add('fail', name, 'Results', `${bad.length} result(s) cannot be calculated: ${bad.slice(0, 3).map((b) => fullForm(b.l)).join('; ')}${bad.length > 3 ? ' and more' : ''}. Look for a zero or negative input.`);

    // engine integrity checks (balance sheet, sources and uses, and so on)
    const integ = r.valuation.filter((k) => k.group === 'Integrity' || /\bchecks?\b|\bdifferences?\b/i.test(k.label));
    for (const k of integ) {
      if (Number.isFinite(k.value)) {
        if (Math.abs(k.value) > 0.01) add('fail', name, 'Integrity', `${fullForm(k.label)} = ${k.value.toFixed(3)}. It should be zero.`);
        else add('ok', name, 'Integrity', `${fullForm(k.label)} = 0.`);
      }
    }

    // model-specific
    const kv = (id: string) => r.valuation.find((k) => k.id === id)?.value;
    if (m.model === 'dcf') {
      const ke = (m.params.rf ?? 0) + (m.params.beta ?? 0) * (m.params.erp ?? 0) + (m.params.sizePremium ?? 0);
      const wacc = (m.params.waccOverride ?? 0) > 0 ? m.params.waccOverride : (1 - (m.params.debtWeight ?? 0)) * ke + (m.params.debtWeight ?? 0) * (m.params.kd ?? 0) * (1 - (m.params.taxRate ?? 0));
      const g = m.params.terminalGrowth ?? 0;
      if (wacc <= g) add('fail', name, 'Valuation', `Weighted average cost of capital (${(wacc * 100).toFixed(1)}%) is not above terminal growth (${(g * 100).toFixed(1)}%). Terminal value is not meaningful.`);
      else if (wacc - g < 0.02) add('warn', name, 'Valuation', `Weighted average cost of capital is only ${((wacc - g) * 100).toFixed(1)} points above terminal growth. Terminal value will be very sensitive.`);
      const share = kv('tvShare');
      if (share !== undefined && Number.isFinite(share) && share > 0.8) add('warn', name, 'Valuation', `Terminal value is ${(share * 100).toFixed(0)}% of enterprise value. Most of the value sits beyond the forecast.`);
    }

    // interest against operating earnings: the interest-deduction caps in many countries bite near 30%
    for (const s of r.schedules) {
      const ebitda = s.rows.find((x) => x.id === 'ebitda');
      const intr = s.rows.find((x) => /^(intr|interest|int|intTot|totInt)$/i.test(x.id));
      if (ebitda && intr) {
        let worst = 0;
        for (let i = 0; i < Math.min(ebitda.values.length, intr.values.length); i++) if (ebitda.values[i] > 0 && intr.values[i] > 0) worst = Math.max(worst, intr.values[i] / ebitda.values[i]);
        if (worst > 0.3) add('warn', name, 'Tax', `Interest reaches ${(worst * 100).toFixed(0)}% of Earnings before interest, tax, depreciation and amortisation (EBITDA). Many countries cap interest deductions near 30% of EBITDA. This model deducts all interest, so the tax shield may be overstated.`);
        break;
      }
    }

    if (!inputProblems && !bad.length) add('ok', name, 'Inputs', 'All inputs are numbers within normal ranges.');
  }
  return out;
}

export const worst = (c: Check[]): Level => (c.some((x) => x.level === 'fail') ? 'fail' : c.some((x) => x.level === 'warn') ? 'warn' : 'ok');
