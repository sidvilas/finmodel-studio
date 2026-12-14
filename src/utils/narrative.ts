import type { ChartSpec, ModelResult, ModelState, ProjectState, Row, ScenarioKey, Schedule } from '../types/models';
import { ENGINE_MAP, effectiveParams, runAllScenarios } from '../engines';
import { fmtVal, money, mx, pc } from './format';
import { COMMON_ASSUMES, GLOBAL_LIMITS, MODEL_NOTES } from './meta';
import { fullForm, termsIn } from './glossary';

/**
 * Plain-language reading of every part of a model result.
 * Every sentence is built from the numbers the model produced. Nothing here calls an AI and nothing is invented:
 * where the tool cannot explain something, the text says what it is and where the number comes from.
 */

type Fmt = ModelResult['kpis'][number]['fmt'];
export const show = (v: number, f: Fmt, r: ModelResult): string => {
  if (!Number.isFinite(v)) return 'n.m.';
  if (f === 'pct') return pc(v);
  if (f === 'x') return mx(v, 2);
  if (f === 'cur') return money(v, r.currency, r.unit);
  return fmtVal(v, f);
};
const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const cagr = (a: number, b: number, n: number) => (a > 0 && b > 0 && n > 0 ? Math.pow(b / a, 1 / n) - 1 : NaN);

function describeRow(row: Row, sch: Schedule, r: ModelResult): string | null {
  const v = row.values.filter((x) => Number.isFinite(x));
  if (v.length < 3) return null;
  const a = row.values[0], b = row.values[row.values.length - 1];
  if (a === 0 && b === 0) return null;
  const lab = lc(fullForm(row.label));
  const n = row.values.length - 1;
  const g = cagr(a, b, n);
  const first = sch.columns[0], last = sch.columns[sch.columns.length - 1];
  if (row.fmt === 'pct' || row.fmt === 'x') {
    const dir = b > a + 1e-9 ? 'rises' : b < a - 1e-9 ? 'falls' : 'stays flat';
    return `${lab.charAt(0).toUpperCase() + lab.slice(1)} ${dir} from ${show(a, row.fmt, r)} in ${first} to ${show(b, row.fmt, r)} in ${last}.`;
  }
  const flip = row.values.some((x, i) => i > 0 && Math.sign(x) !== Math.sign(row.values[i - 1]) && x !== 0 && row.values[i - 1] !== 0);
  const peakI = row.values.indexOf(Math.max(...row.values));
  const base = `${lab.charAt(0).toUpperCase() + lab.slice(1)} goes from ${show(a, row.fmt, r)} in ${first} to ${show(b, row.fmt, r)} in ${last}`;
  const gtxt = Number.isFinite(g) ? `, about ${pc(g)} a year` : '';
  const ptxt = peakI > 0 && peakI < row.values.length - 1 ? `. It peaks in ${sch.columns[peakI]} at ${show(row.values[peakI], row.fmt, r)} and then declines` : '';
  const ftxt = flip ? '. It changes sign during the period, so check the year it turns' : '';
  return `${base}${gtxt}${ptxt}${ftxt}.`;
}

export interface NarrativeKvGroup { group: string; items: { label: string; value: string; meaning: string }[]; note: string }
export interface Narrative {
  title: string;
  why: string[];
  how: string[];
  assumes: string[];
  doesNot: string[];
  inputs: { group: string; rows: { label: string; value: string; bear?: string; bull?: string; source: string }[] }[];
  chartNotes: Record<string, string>;
  schedNotes: Record<string, string[]>;
  sensNote?: string;
  kvGroups: NarrativeKvGroup[];
  scenario: { head: string[]; rows: string[][]; note: string };
  decision: { test: string; result: string; level: 'pass' | 'watch' | 'fail'; why: string }[];
  next: string[];
  limits: string[];
}

function chartNote(c: ChartSpec, r: ModelResult): string {
  const s = c.series.filter((x) => x.values.length > 1);
  if (!s.length) return '';
  const parts = s.slice(0, 3).map((x) => {
    const a = x.values[0], b = x.values[x.values.length - 1];
    const lab = lc(fullForm(x.name));
    if (c.fmt === 'pct' && !x.secondary) return `${lab} moves from ${pc(a)} to ${pc(b)}`;
    const f = x.secondary && c.secondaryFmt ? c.secondaryFmt : c.fmt;
    return `${lab} moves from ${show(a, f, r)} to ${show(b, f, r)}`;
  });
  let t = `Across ${c.categories[0]} to ${c.categories[c.categories.length - 1]}: ${parts.join('; ')}.`;
  if (s.length > 1) {
    const ch = s.map((x) => ({ n: x.name, d: Math.abs(x.values[x.values.length - 1] - x.values[0]) / (Math.abs(x.values[0]) || 1) }));
    ch.sort((a, b) => b.d - a.d);
    if (ch[0].d > 0.01) t += ` ${fullForm(ch[0].n)} changes the most in relative terms.`;
  }
  t += ' Hover a bar or point for the exact value.';
  return t;
}

function sensNote(r: ModelResult): string | undefined {
  const s = r.sens;
  if (!s) return undefined;
  const flat = s.values.flat().filter(Number.isFinite);
  if (!flat.length) return undefined;
  const mn = Math.min(...flat), mx_ = Math.max(...flat);
  const base = s.values[s.baseRow]?.[s.baseCol];
  const rowSpan = Math.abs(s.values[s.values.length - 1][s.baseCol] - s.values[0][s.baseCol]);
  const colSpan = Math.abs(s.values[s.baseRow][s.values[0].length - 1] - s.values[s.baseRow][0]);
  const driver = rowSpan > colSpan ? s.rowLabel : s.colLabel;
  const other = rowSpan > colSpan ? s.colLabel : s.rowLabel;
  const ratio = Math.max(rowSpan, colSpan) / (Math.min(rowSpan, colSpan) || 1);
  let t = `This grid changes two inputs at a time and recomputes the full model for each cell. The base case is ${show(base, s.fmt, r)}. Across the grid the result runs from ${show(mn, s.fmt, r)} to ${show(mx_, s.fmt, r)}. `;
  t += `Moving ${lc(driver)} across its range moves the result ${ratio > 1.15 ? `about ${ratio.toFixed(1)} times as much as` : 'about as much as'} moving ${lc(other)} across its range, so ${lc(driver)} is the input to pin down first.`;
  if (base !== undefined && Number.isFinite(base) && base !== 0) {
    const worst = (mn - base) / Math.abs(base);
    t += ` The worst cell is ${pc(worst, 0)} against the base case${mn < 0 ? ' and the result turns negative there' : ''}.`;
  }
  return t;
}

export function buildNarrative(project: ProjectState, model: ModelState, results?: Record<ScenarioKey, ModelResult>): Narrative {
  const e = ENGINE_MAP[model.model];
  const sc = results ?? runAllScenarios(model, project.currency);
  const r = sc[project.scenario];
  const notes = MODEL_NOTES[model.model];
  const pBase = effectiveParams(model, 'base');

  const why = [
    `${e.description}`,
    `The headline answer is: ${r.commentary.headline}.`,
    'The point of the analysis is to turn the inputs you gave into a decision: what the numbers say, how sure we can be, and what would change the answer.',
  ];
  const how = [
    `Inputs (below) go through fixed formulas, in the order shown in the schedules. Each schedule feeds the next: ${r.schedules.map((s) => lc(s.title)).join(', then ')}.`,
    'The results are then valued or ranked, tested against a bear and a bull case, and stress-tested in the sensitivity grid.',
    'Every figure is a live formula in the Excel file. The Formula Map sheet shows each formula in words and in Excel. Nothing here is calculated by AI.',
  ];

  // inputs
  const byGroup = new Map<string, Narrative['inputs'][number]['rows']>();
  for (const f of e.fields) {
    const v = pBase[f.key];
    const fmt = f.fmt as Fmt;
    const disp = f.fmt === 'cur' ? money(v, r.currency, r.unit) : fmtVal(v, fmt);
    const adj = (s: 'bear' | 'bull') => {
      if (!f.sc) return undefined;
      const nv = f.sc.mode === 'add' ? v + f.sc[s] : v * (1 + f.sc[s]);
      return f.fmt === 'cur' ? money(nv, r.currency, r.unit) : fmtVal(nv, fmt);
    };
    const src = (project.sources ?? {})[`${model.model}.${f.key}`] ?? (model.params[f.key] !== undefined && model.params[f.key] !== f.def ? 'Entered by you' : 'Shipped default: a typical value, replace with your own');
    const g = f.group ?? 'Inputs';
    if (!byGroup.has(g)) byGroup.set(g, []);
    byGroup.get(g)!.push({ label: fullForm(f.label), value: disp, bear: adj('bear'), bull: adj('bull'), source: src });
  }
  const inputs = [...byGroup].map(([group, rows]) => ({ group, rows }));

  // charts and schedules
  const chartNotes: Record<string, string> = {};
  for (const c of r.charts) chartNotes[c.id] = chartNote(c, r);
  const schedNotes: Record<string, string[]> = {};
  for (const s of r.schedules) {
    const key = s.rows.filter((x) => x.bold && !/^yr$/i.test(x.id));
    const rows = (key.length ? key : s.rows).slice(0, 4);
    const lines = rows.map((x) => describeRow(x, s, r)).filter((x): x is string => !!x);
    const intro = `This schedule builds ${lc(s.title)} line by line (${s.rows.length} lines). Bold lines are totals that feed the next step; the others show how each total is built, so you can follow any number back to its inputs.`;
    schedNotes[s.id] = [intro, ...lines];
  }

  // value groups
  const groups = new Map<string, Narrative['kvGroups'][number]['items']>();
  for (const kv of r.valuation) {
    const g = kv.group ?? 'Other';
    const t = termsIn(kv.label)[0];
    const meaning = t ? t.what : kv.group === 'Integrity' ? 'A self-check. It must be zero. If it is not, the model has an error and results should not be used.' : '';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push({ label: fullForm(kv.label), value: show(kv.value, kv.fmt, r), meaning });
  }
  const GROUP_NOTE: Record<string, string> = {
    Integrity: 'These checks prove the arithmetic closes: balances reconcile and flows add up. All must be zero.',
    Valuation: 'What the business or deal is worth on the stated multiples or discount rate, bridged from enterprise value to equity value.',
    Growth: 'How fast the top line expands across the plan.',
    Profit: 'How much of each unit of revenue turns into operating profit, and how that changes.',
    Cash: 'Whether the plan generates or consumes cash, and how that affects debt.',
    Stress: 'Results if prices fall and costs rise together, to show what breaks first.',
    Return: 'Annual return after tax, comparable across options.',
    Size: 'How big each project is and how much of it your money must fund.',
    Value: 'Step-by-step value bridge from the parts to the equity that reaches shareholders.',
  };
  const kvGroups = [...groups].map(([group, items]) => ({ group, items, note: GROUP_NOTE[group] ?? `Figures grouped under ${lc(group)}.` }));

  // scenarios
  const rows = r.kpis.map((k, i) => [fullForm(k.label), ...(['bear', 'base', 'bull'] as ScenarioKey[]).map((s) => show(sc[s].kpis[i].value, k.fmt, sc[s]))]);
  const k0 = r.kpis[r.kpis.length - 1];
  const kb = sc.bear.kpis[r.kpis.length - 1].value, kbase = sc.base.kpis[r.kpis.length - 1].value, ku = sc.bull.kpis[r.kpis.length - 1].value;
  const pctMove = (x: number) => (Number.isFinite(x) && kbase !== 0 ? pc((x - kbase) / Math.abs(kbase), 0) : 'n.m.');
  const scNote = `The bear and bull cases move every input that has a scenario setting (see the inputs table). For ${lc(fullForm(k0.label))}, the bear case gives ${show(kb, k0.fmt, r)} (${pctMove(kb)} against base) and the bull case ${show(ku, k0.fmt, r)} (${pctMove(ku)}). A wide gap means the answer depends heavily on the assumptions; a narrow gap means it is robust.`;

  // decision tests
  const dec: Narrative['decision'] = [];
  const pk = r.valuation.find((x) => x.id === 'eqv') ?? r.valuation.find((x) => x.id === 'ev') ?? null;
  const bearV = pk ? sc.bear.valuation.find((x) => x.id === pk.id)!.value : kb;
  const baseV = pk ? pk.value : kbase;
  const bf = pk ? pk.fmt : k0.fmt;
  const pkName = pk ? lc(fullForm(pk.label)) : lc(fullForm(k0.label));
  const drop = baseV !== 0 ? (bearV - baseV) / Math.abs(baseV) : 0;
  dec.push({
    test: 'Does the result survive the bear case?',
    result: `${show(baseV, bf, r)} in base, ${show(bearV, bf, r)} in bear (${pc(drop, 0)})`,
    level: bearV <= 0 && baseV > 0 ? 'fail' : drop < -0.4 ? 'watch' : 'pass',
    why: `Measured on ${pkName}. A fall of more than 40%, or a turn to a loss, means the decision rests on assumptions you cannot be sure of.`,
  });
  const integ = r.valuation.filter((x) => x.group === 'Integrity');
  if (integ.length) {
    const bad = integ.filter((x) => Math.abs(x.value) > 1e-6);
    dec.push({ test: 'Do the internal checks close?', result: bad.length ? `${bad.length} of ${integ.length} checks fail` : `All ${integ.length} checks are zero`, level: bad.length ? 'fail' : 'pass', why: 'If a check fails, results should not be used until the cause is found.' });
  }
  if (r.sens) {
    const flat = r.sens.values.flat().filter(Number.isFinite);
    const b = r.sens.values[r.sens.baseRow]?.[r.sens.baseCol];
    const worstCell = Math.min(...flat);
    const dd = b ? (worstCell - b) / Math.abs(b) : 0;
    dec.push({ test: 'How bad is the worst cell in the sensitivity grid?', result: `${show(worstCell, r.sens.fmt, r)} (${pc(dd, 0)} against base)`, level: worstCell < 0 && b > 0 ? 'fail' : dd < -0.5 ? 'watch' : 'pass', why: 'The grid pushes two key inputs to both ends of a plausible range. A negative corner means a real chance of loss.' });
  }
  const warns = (r.commentary.risks ?? []).length;
  dec.push({ test: 'Are the named risks understood?', result: `${warns} risks listed with a mitigation each`, level: 'watch', why: 'The tool cannot judge likelihood. Read each risk and decide whether you can accept it or must mitigate it before committing money.' });

  const next = [
    'Replace every input marked "Shipped default" with a figure you can source: a contract, a budget, or a quote.',
    'Re-run the bear case with your own downside, not the default one, and decide the lowest result you could accept.',
    'Have a finance professional or your adviser review the assumptions that move the sensitivity grid most.',
    'Keep the Excel file: the Formula Map sheet is the audit trail for every number.',
  ];
  const limits = [...(notes?.doesNot ?? []), ...COMMON_ASSUMES.slice(0, 0), ...GLOBAL_LIMITS.slice(0, 4)];

  return {
    title: r.title, why, how, assumes: notes?.assumes ?? [], doesNot: notes?.doesNot ?? [], inputs,
    chartNotes, schedNotes, sensNote: sensNote(r), kvGroups,
    scenario: { head: ['Result', 'Bear', 'Base', 'Bull'], rows, note: scNote }, decision: dec, next, limits,
  };
}
