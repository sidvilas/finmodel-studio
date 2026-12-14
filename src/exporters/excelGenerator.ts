import { unitLine } from '../utils/format';
import ExcelJS from 'exceljs';
import type { Commentary, Fmt, ModelId, ModelResult, ModelState, ProjectState, ScenarioKey, Schedule } from '../types/models';
import { ENGINE_MAP, SCENARIO_LABEL, effectiveParams, runAllScenarios } from '../engines';
import { excelFmt, CURRENCY_SYMBOL } from '../utils/format';
import { safeName, saveBlob } from '../utils/download';
import { GLOSSARY, fullForm, termsIn } from '../utils/glossary';
import { explain, firstTemplate, type TraceLine } from '../utils/trace';
import { APP_NAME, APP_VERSION, COMMON_ASSUMES, ENGINE_LIBRARY_VERSION, FRAMEWORKS, FRAMEWORK_DIFFS, FX_NOTE, GLOBAL_LIMITS, MODEL_NOTES, RULES_LIBRARY, fingerprint } from '../utils/meta';
import { fxTable } from '../utils/currency';
import { healthChecks } from '../utils/health';

/* ------------------------------ palette ------------------------------ */
const NAVY = 'FF0B2545';
const SLATE = 'FF334155';
const GOLD = 'FFC9A227';
const LIGHT = 'FFE8EDF3';
const PALE = 'FFF6F8FB';
const BLUE = 'FF0000FF';
const BLACK = 'FF000000';
const GREEN = 'FF008000';
const WHITE = 'FFFFFFFF';
const INPUT_FILL = 'FFFFF9E0';
const FONT = 'Arial';

const S_EXEC = 'Executive Summary';
const S_ASSUME = 'Assumptions & Drivers';
const S_SCHED = 'Model Schedules';
const S_VAL = 'Valuation & Returns';
const S_SENS = 'Sensitivity Analysis';

const SCEN_LIST = ['Downside (Bear)', 'Base Case', 'Upside (Bull)'];
const SCEN_KEYS: ScenarioKey[] = ['bear', 'base', 'bull'];

export interface ExcelOptions {
  /** Replacement commentary per model (e.g. written by the BYOK LLM). */
  commentary?: Partial<Record<ModelId, Commentary>>;
  /** Write cached results next to formulas (default true). Turn off to force a full recalculation in any reader. */
  cacheResults?: boolean;
}

/* ------------------------------ helpers ------------------------------ */
const q = (sheet: string) => `'${sheet}'`;
export function colLetter(n: number): string {
  let s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
const COL0 = 2; // schedule column 0 sits in Excel column B
const sc = (c: number) => colLetter(COL0 + c);

interface RowLoc { sid: string; row: number; ncols: number }
interface ModelMap {
  p: Record<string, string>; // key -> absolute ref on Assumptions
  kv: Record<string, string>; // id -> absolute ref on Valuation
  rows: Map<string, RowLoc[]>;
  scheds: Map<string, { ncols: number }>;
}
interface Ctx {
  sheet: string;
  model: ModelMap;
  sid?: string;
  col?: number;
  axisR?: string;
  axisC?: string;
}

function qualify(sheet: string, ctxSheet: string, ref: string): string {
  return sheet === ctxSheet ? ref : `${q(sheet)}!${ref}`;
}

function findRow(mm: ModelMap, id: string, sid?: string): RowLoc | undefined {
  const arr = mm.rows.get(id);
  if (!arr) return undefined;
  return arr.find((r) => r.sid === sid) ?? arr[0];
}

/** Resolve the row-formula DSL into a real Excel formula (no leading '='). */
export function resolveFormula(tpl: string, ctx: Ctx): string {
  return tpl.replace(/\{([^{}]+)\}/g, (_m, tok: string) => {
    if (ctx.axisR !== undefined && tok === 'r') return ctx.axisR;
    if (ctx.axisC !== undefined && tok === 'c') return ctx.axisC;
    if (tok.startsWith('p.')) {
      const k = tok.slice(2);
      const ref = ctx.model.p[k];
      if (!ref) throw new Error(`Unknown assumption "${k}" in formula: ${tpl}`);
      return qualify(S_ASSUME, ctx.sheet, ref);
    }
    if (tok.startsWith('kv.')) {
      const k = tok.slice(3);
      const ref = ctx.model.kv[k];
      if (!ref) throw new Error(`Unknown valuation item "${k}" in formula: ${tpl}`);
      return qualify(S_VAL, ctx.sheet, ref);
    }
    // row tokens
    let id = tok;
    let kind: 'same' | 'off' | 'at' | 'range' = 'same';
    let arg = '';
    let m: RegExpMatchArray | null;
    if ((m = tok.match(/^([A-Za-z_][\w]*)\[([+-]\d+)\]$/))) { id = m[1]; kind = 'off'; arg = m[2]; }
    else if ((m = tok.match(/^([A-Za-z_][\w]*)@(\w+)$/))) { id = m[1]; kind = 'at'; arg = m[2]; }
    else if ((m = tok.match(/^([A-Za-z_][\w]*):(.+)$/))) { id = m[1]; kind = 'range'; arg = m[2]; }
    const loc = findRow(ctx.model, id, ctx.sid);
    if (!loc) throw new Error(`Unknown row "${id}" in formula: ${tpl}`);
    const last = loc.ncols - 1;
    const parseCol = (s: string): number => (s === 'last' ? last : s === 'first' ? 0 : parseInt(s, 10));
    const sheetQ = (ref: string) => qualify(S_SCHED, ctx.sheet, ref);
    if (kind === 'same') {
      if (ctx.col === undefined) throw new Error(`Row token {${tok}} needs a column context in: ${tpl}`);
      if (ctx.col > last) return '0';
      return sheetQ(`${sc(ctx.col)}${loc.row}`);
    }
    if (kind === 'off') {
      if (ctx.col === undefined) throw new Error(`Row token {${tok}} needs a column context in: ${tpl}`);
      const c = ctx.col + parseInt(arg, 10);
      if (c < 0 || c > last) return '0';
      return sheetQ(`${sc(c)}${loc.row}`);
    }
    if (kind === 'at') {
      const c = parseCol(arg);
      if (!(c >= 0 && c <= last)) return '0';
      return sheetQ(`$${sc(c)}$${loc.row}`);
    }
    if (arg === '*') return sheetQ(`$${sc(0)}$${loc.row}:$${sc(last)}$${loc.row}`);
    const [a, b] = arg.split('..');
    const c0 = parseCol(a), c1 = parseCol(b ?? a);
    return sheetQ(`$${sc(Math.max(0, c0))}$${loc.row}:$${sc(Math.min(last, c1))}$${loc.row}`);
  });
}

const PURE_LINK = /^'?[A-Za-z &]+'?!\$?[A-Z]{1,3}\$?\d+$/;
const fontFor = (formula: string | null, opts: { bold?: boolean; italic?: boolean; size?: number } = {}): Partial<ExcelJS.Font> => ({
  name: FONT, size: opts.size ?? 10, bold: opts.bold, italic: opts.italic,
  color: { argb: formula === null ? BLUE : PURE_LINK.test(formula) ? GREEN : BLACK },
});

const thin: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FFB8C2CF' } };
const hair: Partial<ExcelJS.Border> = { style: 'hair', color: { argb: 'FFB8C2CF' } };

function barRow(ws: ExcelJS.Worksheet, row: number, c0: number, c1: number, text: string, fill = NAVY, size = 11) {
  for (let c = c0; c <= c1; c++) {
    const cell = ws.getCell(row, c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
    cell.font = { name: FONT, size, bold: true, color: { argb: fill === NAVY || fill === SLATE ? WHITE : NAVY } };
  }
  ws.getCell(row, c0).value = text;
  ws.getRow(row).height = size + 8;
}

function headerRow(ws: ExcelJS.Worksheet, row: number, labels: string[], c0 = 1) {
  labels.forEach((l, i) => {
    const cell = ws.getCell(row, c0 + i);
    cell.value = l;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    cell.font = { name: FONT, size: 10, bold: true, color: { argb: WHITE } };
    cell.alignment = { horizontal: i === 0 && c0 === 1 ? 'left' : 'center', vertical: 'middle', wrapText: true };
  });
  ws.getRow(row).height = 20;
}

function setCell(ws: ExcelJS.Worksheet, row: number, col: number, v: number | string | null, fmt: Fmt | null, formula: string | null, cache: boolean, extra: { bold?: boolean; italic?: boolean; align?: ExcelJS.Alignment['horizontal']; fill?: string } = {}) {
  const cell = ws.getCell(row, col);
  if (formula !== null) {
    const hasNum = typeof v === 'number' && Number.isFinite(v);
    cell.value = (cache && hasNum ? { formula, result: v as number } : { formula }) as ExcelJS.CellFormulaValue;
  } else if (typeof v === 'number' && !Number.isFinite(v)) {
    cell.value = 'n.m.';
  } else {
    cell.value = v;
  }
  cell.font = fontFor(formula, extra);
  if (fmt) cell.numFmt = excelFmt(fmt);
  cell.alignment = { horizontal: extra.align ?? (typeof v === 'string' && formula === null ? 'left' : 'right'), vertical: 'middle' };
  if (extra.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: extra.fill } };
}

const unitText = (r: ModelResult): string => {
  const sym = CURRENCY_SYMBOL[r.currency].trim() || r.currency;
  return r.unit === 'm' ? `${r.currency} millions` : r.unit === 'k' ? `${r.currency} thousands` : sym;
};

/* ------------------------------ main build ------------------------------ */

export async function buildWorkbook(project: ProjectState, results: ModelResult[], opts: ExcelOptions = {}): Promise<ExcelJS.Workbook> {
  const cache = opts.cacheResults !== false;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Financial Model Studio';
  wb.created = new Date();
  wb.calcProperties = { fullCalcOnLoad: true };

  const wsE = wb.addWorksheet(S_EXEC, { views: [{ showGridLines: false, state: 'frozen', ySplit: 5 }], properties: { tabColor: { argb: NAVY } } });
  const wsA = wb.addWorksheet(S_ASSUME, { views: [{ showGridLines: false, state: 'frozen', ySplit: 3 }], properties: { tabColor: { argb: BLUE } } });
  const wsS = wb.addWorksheet(S_SCHED, { views: [{ showGridLines: false, state: 'frozen', xSplit: 1, ySplit: 3 }], properties: { tabColor: { argb: SLATE } } });
  const wsV = wb.addWorksheet(S_VAL, { views: [{ showGridLines: false, state: 'frozen', ySplit: 3 }], properties: { tabColor: { argb: GOLD } } });
  const wsX = wb.addWorksheet(S_SENS, { views: [{ showGridLines: false, state: 'frozen', ySplit: 3 }], properties: { tabColor: { argb: 'FF7C3AED' } } });
  for (const ws of [wsE, wsA, wsS, wsV, wsX]) ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  const SCEN_IDX = `${q(S_EXEC)}!$C$5`;
  const trace: TraceLine[] = [];
  const states = new Map<ModelId, ModelState>(project.models.map((m) => [m.model, m]));
  const maps = new Map<ModelId, ModelMap>();

  /* ---------- Assumptions & Drivers ---------- */
  wsA.columns = [{ width: 62 }, { width: 14 }, { width: 14 }, { width: 13 }, { width: 13 }, { width: 40 }, { width: 46 }];
  barRow(wsA, 1, 1, 7, `Assumptions & Drivers  |  ${project.name}`, NAVY, 13);
  wsA.getCell(2, 1).value = 'Blue = hard-coded input. Black = formula. Green = link to another sheet. Change Base inputs in column C; the Live column follows the scenario chosen on the Executive Summary.';
  wsA.getCell(2, 1).font = { name: FONT, size: 9, italic: true, color: { argb: SLATE } };
  headerRow(wsA, 3, ['Driver', 'Live', 'Base input', 'Bear adj.', 'Bull adj.', 'Scenario rule', 'Where the base input came from']);
  let ar = 4;
  for (const r of results) {
    const e = ENGINE_MAP[r.modelId];
    const st = states.get(r.modelId)!;
    const eff = effectiveParams(st, project.scenario);
    const mm: ModelMap = { p: {}, kv: {}, rows: new Map(), scheds: new Map() };
    maps.set(r.modelId, mm);
    ar += 1;
    barRow(wsA, ar, 1, 7, e.label, SLATE, 11);
    let group = '';
    for (const f of e.fields) {
      if (f.group !== group) {
        group = f.group;
        ar += 1;
        barRow(wsA, ar, 1, 7, group, LIGHT, 10);
      }
      ar += 1;
      const base = st.params[f.key] ?? f.def;
      const a = wsA.getCell(ar, 1);
      a.value = fullForm(f.label);
      a.font = { name: FONT, size: 10, color: { argb: BLACK } };
      a.alignment = { indent: 1 };
      let liveF: string;
      if (f.sc) {
        liveF = f.sc.mode === 'add' ? `C${ar}+CHOOSE(${SCEN_IDX},D${ar},0,E${ar})` : `C${ar}*(1+CHOOSE(${SCEN_IDX},D${ar},0,E${ar}))`;
      } else liveF = `C${ar}`;
      setCell(wsA, ar, 2, eff[f.key], f.fmt, liveF, cache, { bold: true });
      setCell(wsA, ar, 3, base, f.fmt, null, cache, { fill: INPUT_FILL });
      if (f.sc) {
        const af: Fmt = f.sc.mode === 'add' ? f.fmt : 'pct';
        setCell(wsA, ar, 4, f.sc.bear, af, null, cache);
        setCell(wsA, ar, 5, f.sc.bull, af, null, cache);
        const note = wsA.getCell(ar, 6);
        note.value = f.sc.mode === 'add' ? 'Added to base input' : 'Multiplier on base input: base x (1 + adj)';
        note.font = { name: FONT, size: 9, italic: true, color: { argb: SLATE } };
      }
      const srcTxt = project.sources?.[`${r.modelId}.${f.key}`] ?? (Math.abs(base - f.def) > 1e-12 ? 'Entered or edited by the user' : 'Shipped default (indicative, replace with your own)');
      const sc2 = wsA.getCell(ar, 7);
      sc2.value = srcTxt;
      sc2.font = { name: FONT, size: 9, italic: true, color: { argb: base !== f.def || project.sources?.[`${r.modelId}.${f.key}`] ? BLUE : SLATE } };
      for (let c = 1; c <= 7; c++) wsA.getCell(ar, c).border = { bottom: hair };
      mm.p[f.key] = `$B$${ar}`;
      trace.push({ model: e.label, where: 'Result', section: 'Assumption', item: fullForm(f.label), cell: `${S_ASSUME}!B${ar}`, words: f.sc ? (f.sc.mode === 'add' ? 'Base input plus the scenario adjustment (Bear, Base or Bull)' : 'Base input multiplied by one plus the scenario adjustment') : 'Equals the base input', excel: liveF, inputs: fullForm(f.label), links: '', kind: 'input', basis: srcTxt });
    }
    ar += 1;
  }

  /* ---------- layout pass: Schedules ---------- */
  let maxCols = 1;
  for (const r of results) for (const s of r.schedules) maxCols = Math.max(maxCols, s.columns.length);
  wsS.columns = [{ width: 46 }, ...Array.from({ length: maxCols + 1 }, () => ({ width: 13 }))];
  barRow(wsS, 1, 1, maxCols + 1, `Model Schedules  |  ${project.name}`, NAVY, 13);
  wsS.getCell(2, 1).value = 'Every calculated row is a live formula driven by the Assumptions & Drivers sheet. Hard-coded history and dataset rows are blue.';
  wsS.getCell(2, 1).font = { name: FONT, size: 9, italic: true, color: { argb: SLATE } };
  wsS.getCell(3, 1).value = 'Line item';
  wsS.getCell(3, 1).font = { name: FONT, size: 10, bold: true, color: { argb: WHITE } };
  wsS.getCell(3, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };

  const schedStart = new Map<string, number>(); // `${model}|${sid}` -> header row
  const modelAnchor = new Map<ModelId, { sched: number; val: number }>();
  let sr = 4;
  for (const r of results) {
    const mm = maps.get(r.modelId)!;
    sr += 1;
    modelAnchor.set(r.modelId, { sched: sr, val: 0 });
    barRow(wsS, sr, 1, maxCols + 1, `${r.title}  (${unitText(r)})`, SLATE, 11);
    for (const s of r.schedules) {
      sr += 2;
      schedStart.set(`${r.modelId}|${s.id}`, sr);
      mm.scheds.set(s.id, { ncols: s.columns.length });
      for (const row of s.rows) {
        sr += 1;
        const arr = mm.rows.get(row.id) ?? [];
        arr.push({ sid: s.id, row: sr, ncols: s.columns.length });
        mm.rows.set(row.id, arr);
      }
    }
    sr += 1;
  }

  /* ---------- layout pass: Valuation ---------- */
  wsV.columns = [{ width: 58 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 40 }];
  barRow(wsV, 1, 1, 5, `Valuation & Returns  |  ${project.name}`, NAVY, 13);
  wsV.getCell(2, 1).value = 'Formulas link to Model Schedules and Assumptions & Drivers. Football-field ranges are engine outputs written as values.';
  wsV.getCell(2, 1).font = { name: FONT, size: 9, italic: true, color: { argb: SLATE } };
  headerRow(wsV, 3, ['Metric', 'Value', '', '', 'Group']);
  let vr = 4;
  const kvRows: { r: ModelResult; items: { id: string; row: number }[] }[] = [];
  for (const r of results) {
    const mm = maps.get(r.modelId)!;
    vr += 1;
    modelAnchor.get(r.modelId)!.val = vr;
    barRow(wsV, vr, 1, 5, `${r.title}  (${unitText(r)})`, SLATE, 11);
    const items: { id: string; row: number }[] = [];
    let grp = '';
    for (const kv of r.valuation) {
      if (kv.group && kv.group !== grp) { grp = kv.group; vr += 1; barRow(wsV, vr, 1, 5, grp, LIGHT, 10); }
      vr += 1;
      mm.kv[kv.id] = `$B$${vr}`;
      items.push({ id: kv.id, row: vr });
    }
    kvRows.push({ r, items });
    if (r.football && r.football.length) vr += r.football.length + 3;
    vr += 1;
  }

  /* ---------- write Schedules ---------- */
  for (const r of results) {
    const mm = maps.get(r.modelId)!;
    for (const s of r.schedules) {
      const top = schedStart.get(`${r.modelId}|${s.id}`)!;
      wsS.getCell(top - 1, 1).value = s.title;
      wsS.getCell(top - 1, 1).font = { name: FONT, size: 10, bold: true, color: { argb: NAVY } };
      for (let c = 1; c <= s.columns.length + 1; c++) wsS.getCell(top - 1, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LIGHT } };
      headerRow(wsS, top, ['', ...s.columns]);
      wsS.getCell(top, 1).value = unitText(r);
      wsS.getCell(top, 1).alignment = { horizontal: 'left' };
      s.rows.forEach((row, i) => {
        const rowNum = top + 1 + i;
        const lab = wsS.getCell(rowNum, 1);
        lab.value = fullForm(row.label);
        lab.font = { name: FONT, size: 10, bold: row.bold, color: { argb: BLACK } };
        lab.alignment = { indent: row.indent ? 2 : 0 };
        let traced = false;
        for (let c = 0; c < s.columns.length; c++) {
          let tpl: string | null = null;
          if (typeof row.f === 'function') tpl = row.f(c);
          else if (typeof row.f === 'string' && c >= (row.fFrom ?? 0)) tpl = row.f;
          const formula = tpl === null ? null : resolveFormula(tpl, { sheet: S_SCHED, model: mm, sid: s.id, col: c });
          setCell(wsS, rowNum, COL0 + c, row.values[c], row.fmt, formula, cache, { bold: row.bold });
          if (!traced && tpl !== null && formula !== null) {
            traced = true;
            const ex = explain(tpl, r, s.id);
            const ft = firstTemplate(row, s.columns.length);
            const lastCol = ft ? s.columns.length - 1 : c;
            trace.push({ model: ENGINE_MAP[r.modelId].label, where: 'Schedule', section: s.title, item: fullForm(row.label), cell: `${S_SCHED}!${sc(c)}${rowNum}`, words: ex.words, excel: formula, inputs: ex.inputs.join('; '), links: ex.links.join('; '), kind: 'formula', basis: `Applies from ${s.columns[c]} to ${s.columns[lastCol]}` });
          }
          if (row.bold) wsS.getCell(rowNum, COL0 + c).border = { top: thin };
        }
        if (row.bold) lab.border = { top: thin };
        if (!traced) trace.push({ model: ENGINE_MAP[r.modelId].label, where: 'Schedule', section: s.title, item: fullForm(row.label), cell: `${S_SCHED}!${sc(0)}${rowNum}`, words: 'Entered value (history or data you supplied), not a formula', excel: '', inputs: '', links: '', kind: 'value', basis: 'Input data' });
      });
    }
  }

  /* ---------- write Valuation ---------- */
  for (const { r, items } of kvRows) {
    const mm = maps.get(r.modelId)!;
    r.valuation.forEach((kv, i) => {
      const row = items[i].row;
      const lab = wsV.getCell(row, 1);
      lab.value = fullForm(kv.label);
      lab.font = { name: FONT, size: 10, color: { argb: BLACK } };
      lab.alignment = { indent: 1 };
      const formula = kv.f ? resolveFormula(kv.f, { sheet: S_VAL, model: mm }) : null;
      if (kv.f && formula) { const ex = explain(kv.f, r); trace.push({ model: ENGINE_MAP[r.modelId].label, where: 'Result', section: kv.group ?? 'Valuation and returns', item: fullForm(kv.label), cell: `${S_VAL}!B${row}`, words: ex.words, excel: formula, inputs: ex.inputs.join('; '), links: ex.links.join('; '), kind: 'formula', basis: 'Single result' }); }
      else trace.push({ model: ENGINE_MAP[r.modelId].label, where: 'Result', section: kv.group ?? 'Valuation and returns', item: fullForm(kv.label), cell: `${S_VAL}!B${row}`, words: 'Calculated by the model engine and written as a value (no closed-form Excel formula)', excel: '', inputs: '', links: '', kind: 'value', basis: 'Engine output' });
      setCell(wsV, row, 2, kv.value, kv.fmt, formula, cache, { bold: true });
      const g = wsV.getCell(row, 5);
      g.value = kv.group ?? '';
      g.font = { name: FONT, size: 9, italic: true, color: { argb: SLATE } };
      for (let c = 1; c <= 5; c++) wsV.getCell(row, c).border = { bottom: hair };
    });
    if (r.football && r.football.length) {
      const last = items.length ? items[items.length - 1].row : modelAnchor.get(r.modelId)!.val;
      const top = last + 2;
      wsV.getCell(top, 1).value = 'Football field (valuation range)';
      wsV.getCell(top, 1).font = { name: FONT, size: 10, bold: true, color: { argb: NAVY } };
      headerRow(wsV, top + 1, ['Methodology', 'Low', 'High', 'Midpoint', ''] );
      r.football.forEach((b, i) => {
        const rr = top + 2 + i;
        const l = wsV.getCell(rr, 1);
        l.value = b.label;
        l.font = { name: FONT, size: 10, color: { argb: BLACK } };
        l.alignment = { indent: 1 };
        setCell(wsV, rr, 2, b.low, 'cur', null, cache);
        setCell(wsV, rr, 3, b.high, 'cur', null, cache);
        const mid = b.mid ?? (b.low + b.high) / 2;
        if (b.mid === undefined) setCell(wsV, rr, 4, mid, 'cur', `AVERAGE(B${rr}:C${rr})`, cache);
        else setCell(wsV, rr, 4, mid, 'cur', null, cache);
      });
    }
  }

  /* ---------- Sensitivity ---------- */
  wsX.columns = [{ width: 24 }, { width: 16 }, ...Array.from({ length: 9 }, () => ({ width: 13 }))];
  barRow(wsX, 1, 1, 11, `Sensitivity Analysis  |  ${project.name}`, NAVY, 13);
  wsX.getCell(2, 1).value = 'Axis values (blue) can be edited. Grid cells recalculate from the live schedules when the engine supplies a closed-form formula, otherwise they are engine outputs.';
  wsX.getCell(2, 1).font = { name: FONT, size: 9, italic: true, color: { argb: SLATE } };
  wsX.getCell(3, 1).value = '';
  let xr = 4;
  for (const r of results) {
    const mm = maps.get(r.modelId)!;
    const s = r.sens;
    xr += 1;
    barRow(wsX, xr, 1, 11, `${r.title}  (${unitText(r)})`, SLATE, 11);
    if (!s) {
      xr += 1;
      wsX.getCell(xr, 1).value = 'No sensitivity grid for this model.';
      wsX.getCell(xr, 1).font = { name: FONT, size: 10, italic: true, color: { argb: SLATE } };
      xr += 1;
      continue;
    }
    xr += 1;
    wsX.getCell(xr, 1).value = s.title;
    wsX.getCell(xr, 1).font = { name: FONT, size: 10, bold: true, color: { argb: NAVY } };
    xr += 1;
    const hdr = xr;
    wsX.getCell(hdr, 1).value = `${s.rowLabel} (down) / ${s.colLabel} (across)`;
    wsX.getCell(hdr, 1).font = { name: FONT, size: 9, italic: true, color: { argb: SLATE } };
    wsX.getCell(hdr, 1).alignment = { wrapText: true };
    wsX.getRow(hdr).height = 28;
    s.colVals.forEach((cv, j) => {
      setCell(wsX, hdr, 3 + j, cv, s.colFmt, null, cache, { bold: true, align: 'center', fill: LIGHT });
    });
    s.rowVals.forEach((rv, i) => {
      const rr = hdr + 1 + i;
      setCell(wsX, rr, 2, rv, s.rowFmt, null, cache, { bold: true, align: 'center', fill: LIGHT });
      s.colVals.forEach((_cv, j) => {
        const axisR = `$B${rr}`;
        const axisC = `${colLetter(3 + j)}$${hdr}`;
        const formula = s.f ? resolveFormula(s.f, { sheet: S_SENS, model: mm, axisR, axisC }) : null;
        const cell = wsX.getCell(rr, 3 + j);
        setCell(wsX, rr, 3 + j, s.values[i][j], s.fmt, formula, cache, { align: 'right' });
        cell.border = { top: hair, bottom: hair, left: hair, right: hair };
        if (i === s.baseRow && j === s.baseCol) {
          cell.font = { ...cell.font, bold: true };
          cell.border = { top: { style: 'medium', color: { argb: NAVY } }, bottom: { style: 'medium', color: { argb: NAVY } }, left: { style: 'medium', color: { argb: NAVY } }, right: { style: 'medium', color: { argb: NAVY } } };
        }
      });
    });
    const ref = `C${hdr + 1}:${colLetter(2 + s.colVals.length)}${hdr + s.rowVals.length}`;
    wsX.addConditionalFormatting({
      ref,
      rules: [{
        type: 'colorScale', priority: 1,
        cfvo: [{ type: 'min' }, { type: 'percentile', value: 50 }, { type: 'max' }],
        color: [{ argb: 'FFF8B4B4' }, { argb: 'FFFFF3C4' }, { argb: 'FFB7E4C7' }],
      }],
    });
    xr = hdr + s.rowVals.length + 2;
  }

  /* ---------- Executive Summary ---------- */
  wsE.columns = [{ width: 3 }, { width: 46 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 18 }];
  barRow(wsE, 1, 2, 7, `${project.name}  |  Financial Model & Valuation`, NAVY, 16);
  wsE.getRow(1).height = 32;
  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  wsE.getCell(2, 2).value = `Prepared for ${project.client}  |  Currency: ${project.currency}  |  ${today}`;
  wsE.getCell(2, 2).font = { name: FONT, size: 10, color: { argb: SLATE } };
  wsE.getCell(4, 2).value = 'Scenario (select)';
  wsE.getCell(4, 2).font = { name: FONT, size: 10, bold: true, color: { argb: NAVY } };
  const sel = wsE.getCell(4, 3);
  sel.value = SCENARIO_LABEL[project.scenario];
  sel.font = { name: FONT, size: 10, bold: true, color: { argb: BLUE } };
  sel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: INPUT_FILL } };
  sel.border = { top: thin, bottom: thin, left: thin, right: thin };
  sel.dataValidation = { type: 'list', allowBlank: false, formulae: [`"${SCEN_LIST.join(',')}"`], showErrorMessage: true, errorTitle: 'Scenario', error: 'Choose Downside (Bear), Base Case or Upside (Bull).' };
  wsE.mergeCells(4, 3, 4, 4);
  wsE.getCell(4, 5).value = 'Drives every Live assumption in the workbook';
  wsE.getCell(4, 5).font = { name: FONT, size: 9, italic: true, color: { argb: SLATE } };
  wsE.getCell(5, 2).value = 'Scenario index (1 = Bear, 2 = Base, 3 = Bull)';
  wsE.getCell(5, 2).font = { name: FONT, size: 9, color: { argb: SLATE } };
  const idx = wsE.getCell(5, 3);
  idx.value = { formula: `MATCH(C4,{"${SCEN_LIST.join('","')}"},0)`, result: SCEN_KEYS.indexOf(project.scenario) + 1 } as ExcelJS.CellFormulaValue;
  if (!cache) idx.value = { formula: `MATCH(C4,{"${SCEN_LIST.join('","')}"},0)` } as ExcelJS.CellFormulaValue;
  idx.font = { name: FONT, size: 10, color: { argb: BLACK } };
  idx.alignment = { horizontal: 'center' };

  let er = 6;
  const wrapText = (row: number, text: string, opts: { bold?: boolean; italic?: boolean; color?: string; size?: number } = {}) => {
    wsE.mergeCells(row, 2, row, 7);
    const c = wsE.getCell(row, 2);
    c.value = text;
    c.font = { name: FONT, size: opts.size ?? 10, bold: opts.bold, italic: opts.italic, color: { argb: opts.color ?? BLACK } };
    c.alignment = { wrapText: true, vertical: 'top' };
    wsE.getRow(row).height = Math.max(15, Math.ceil(text.length / 112) * 14 + 2);
  };

  for (const r of results) {
    const mm = maps.get(r.modelId)!;
    const st = states.get(r.modelId)!;
    const com = opts.commentary?.[r.modelId] ?? r.commentary;
    er += 1;
    barRow(wsE, er, 2, 7, r.title, SLATE, 12);
    const anchor = modelAnchor.get(r.modelId)!;
    const link = wsE.getCell(er, 7);
    link.value = { text: 'Schedules >', hyperlink: `#${q(S_SCHED)}!A${anchor.sched}` } as ExcelJS.CellHyperlinkValue;
    link.font = { name: FONT, size: 9, underline: true, color: { argb: 'FFFFE9A8' } };
    link.alignment = { horizontal: 'right' };
    er += 1;
    wrapText(er, com.headline, { bold: true, color: NAVY, size: 12 });
    er += 1;
    headerRow(wsE, er, ['Key metric', 'Live value', 'Note'], 2);
    wsE.mergeCells(er, 4, er, 7);
    r.kpis.forEach((k) => {
      er += 1;
      const l = wsE.getCell(er, 2);
      l.value = fullForm(k.label);
      l.font = { name: FONT, size: 10, color: { argb: BLACK } };
      l.alignment = { indent: 1 };
      const formula = k.f ? resolveFormula(k.f, { sheet: S_EXEC, model: mm }) : null;
      if (k.f && formula) { const ex = explain(k.f, r); trace.push({ model: ENGINE_MAP[r.modelId].label, where: 'Key metric', section: 'Executive Summary', item: fullForm(k.label), cell: `${S_EXEC}!C${er}`, words: ex.words, excel: formula, inputs: ex.inputs.join('; '), links: ex.links.join('; '), kind: 'formula', basis: 'Headline metric' }); }
      setCell(wsE, er, 3, k.value, k.fmt, formula, cache, { bold: true, size: 11 } as never);
      wsE.mergeCells(er, 4, er, 7);
      const n = wsE.getCell(er, 4);
      n.value = k.sub ?? '';
      n.font = { name: FONT, size: 9, italic: true, color: { argb: SLATE } };
      for (let c = 2; c <= 7; c++) wsE.getCell(er, c).border = { bottom: hair };
    });
    // scenario comparison (static snapshot)
    er += 2;
    const all = runAllScenarios(st, project.currency);
    headerRow(wsE, er, ['Scenario comparison (snapshot at export)', 'Downside (Bear)', 'Base Case', 'Upside (Bull)'], 2);
    r.kpis.forEach((k, i) => {
      er += 1;
      const l = wsE.getCell(er, 2);
      l.value = fullForm(k.label);
      l.font = { name: FONT, size: 10, color: { argb: BLACK } };
      l.alignment = { indent: 1 };
      SCEN_KEYS.forEach((sk, j) => setCell(wsE, er, 3 + j, all[sk].kpis[i]?.value ?? NaN, k.fmt, null, cache));
      for (let c = 2; c <= 5; c++) wsE.getCell(er, c).border = { bottom: hair };
    });
    er += 2;
    wrapText(er, `Situation: ${com.situation}`);
    er += 1;
    wrapText(er, `Complication: ${com.complication}`);
    er += 1;
    wrapText(er, `Resolution: ${com.resolution}`, { bold: true });
    er += 2;
  }
  er += 1;
  wrapText(er, 'Colour code: blue = hard-coded input, black = formula, green = link to another sheet. Scenario comparison values are a snapshot taken when this file was generated; the Live values above recalculate when you change the scenario or any blue input.', { italic: true, color: SLATE, size: 9 });

  addDocSheets(wb, project, results, trace);
  return wb;
}

export async function workbookBuffer(project: ProjectState, results: ModelResult[], opts: ExcelOptions = {}): Promise<ArrayBuffer> {
  const wb = await buildWorkbook(project, results, opts);
  const buf = await wb.xlsx.writeBuffer();
  return buf as ArrayBuffer;
}

export async function downloadExcel(project: ProjectState, results: ModelResult[], opts: ExcelOptions = {}): Promise<void> {
  const buf = await workbookBuffer(project, results, opts);
  saveBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${safeName(project.name)} - Financial Model.xlsx`);
}

export type { Schedule };

/* ------------------------- documentation sheets ------------------------- */

const wrapCell = (c: ExcelJS.Cell, v: ExcelJS.CellValue, opts: { bold?: boolean; italic?: boolean; color?: string; size?: number; fill?: string } = {}) => {
  c.value = v;
  c.font = { name: FONT, size: opts.size ?? 10, bold: opts.bold, italic: opts.italic, color: { argb: opts.color ?? BLACK } };
  c.alignment = { wrapText: true, vertical: 'top' };
  if (opts.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: opts.fill } };
};
const tableRows = (ws: ExcelJS.Worksheet, r0: number, head: string[], rows: (string | number)[][], widthsHint?: number[]): number => {
  headerRow(ws, r0, head);
  let r = r0;
  for (const row of rows) {
    r += 1;
    row.forEach((v, i) => { wrapCell(ws.getCell(r, 1 + i), v, { size: 9 }); ws.getCell(r, 1 + i).border = { bottom: hair }; });
    const longest = Math.max(...row.map((v, i) => String(v).length / Math.max(8, (widthsHint?.[i] ?? 20))));
    ws.getRow(r).height = Math.min(220, Math.max(15, Math.ceil(longest) * 12.5 + 3));
  }
  return r;
};

function addDocSheets(wb: ExcelJS.Workbook, project: ProjectState, results: ModelResult[], trace: TraceLine[]): void {
  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const fp = fingerprint(project);
  const fw = FRAMEWORKS.find((f) => f.id === (project.framework ?? 'IFRS'))!;
  const fx = fxTable(project);
  const hl = (sheet: string, ref: string, text: string): ExcelJS.CellHyperlinkValue => ({ text, hyperlink: `#'${sheet}'!${ref}` } as ExcelJS.CellHyperlinkValue);

  /* ---- Read Me ---- */
  const rm = wb.addWorksheet('Read Me', { views: [{ showGridLines: false }], properties: { tabColor: { argb: GOLD } } });
  rm.columns = [{ width: 34 }, { width: 110 }];
  barRow(rm, 1, 1, 2, `${APP_NAME}  |  ${project.name}`, NAVY, 15);
  let r = 3;
  const kv = (k: string, v: string) => { wrapCell(rm.getCell(r, 1), k, { bold: true, color: NAVY }); wrapCell(rm.getCell(r, 2), v); rm.getRow(r).height = Math.max(15, Math.ceil(v.length / 105) * 13.5 + 2); r++; };
  barRow(rm, r++, 1, 2, 'This run', SLATE, 11);
  kv('Prepared for', `${project.client}, ${today}`);
  kv('Models in this file', results.map((x) => x.title).join('; '));
  kv('Scenario selected', SCENARIO_LABEL[project.scenario] + '. Change it on the Executive Summary: every live figure follows.');
  kv('Reporting currency and units', unitLine(project.currency, results[0]?.unit ?? 'm'));
  if (project.caseInfo) {
    const ci = project.caseInfo;
    kv('Case', `${ci.title} (${ci.kind}, figures as of ${ci.asOf}). ${ci.story}`);
    for (const f of ci.facts) kv(`Fact: ${f.label}`, `${f.value}  [Source: ${f.source}]`);
    for (const c of ci.caveats) kv('Limit of this case', c);
  }
  kv('Accounting framework', `${fw.name}. It drives the bridge on the "Accounting & Rules" sheet. It does not change the core calculations.`);
  kv('Software version', `${APP_NAME} ${APP_VERSION}, model library ${ENGINE_LIBRARY_VERSION}`);
  kv('Run fingerprint', `${fp}. A code built from every input, scenario, currency and version. Two files with the same fingerprint give the same numbers, always.`);
  r++;
  barRow(rm, r++, 1, 2, 'How the numbers are produced', SLATE, 11);
  kv('Calculation', 'Every figure comes from fixed, pre-coded formulas. No artificial intelligence (AI) calculates anything. The same inputs always give the same results. Most cells are live Excel formulas you can inspect: see the "Formula Map" sheet.');
  const usedAi = !!project.aiUsed || (project.policies ?? []).some((x) => x.source === 'ai');
  kv('Optional AI assistant', usedAi ? 'USED in preparing this file, only to read documents or text and to suggest mappings, rules or commentary. Every AI suggestion was shown to the user for confirmation before use. Items it suggested are marked "AI" in the sources and on the Accounting & Rules sheet.' : 'NOT USED in this file. Inputs came from defaults, typed values and uploaded files read by rule-based code and the built-in classifier.');
  kv('Where inputs came from', 'The "Assumptions & Drivers" sheet has a column showing the source of every base input (shipped default, entered by the user, or the cell of an uploaded file).');
  for (const line of project.inputLog ?? []) kv('Input log', line);
  r++;
  barRow(rm, r++, 1, 2, 'Sheet guide', SLATE, 11);
  const guide: [string, string, string][] = [
    ['Executive Summary', 'Headline results, key metrics and the story for each model. Holds the scenario switch.', 'Executive Summary'],
    ['Assumptions & Drivers', 'Every input in blue, with scenario adjustments and where each input came from.', 'Assumptions & Drivers'],
    ['Model Schedules', 'Line-by-line calculations as live formulas.', 'Model Schedules'],
    ['Valuation & Returns', 'Valuation, returns and diagnostics, with football-field ranges.', 'Valuation & Returns'],
    ['Sensitivity Analysis', 'Grids showing how a key result moves when two inputs change.', 'Sensitivity Analysis'],
    ['Formula Map', 'For every calculated line: the formula in plain words, the actual Excel formula, the inputs it uses and the cell to jump to.', 'Formula Map'],
    ['Model Checks', 'Input and result checks, plus live formula checks that recalculate in Excel.', 'Model Checks'],
    ['Accounting & Rules', 'Framework differences, a lease and development-cost bridge, tax and interest rules, and reference notes.', 'Accounting & Rules'],
    ['Limits & Assumptions', 'What each model assumes and what it does not do.', 'Limits & Assumptions'],
    ['Glossary', 'Full forms and meanings of every abbreviation used.', 'Glossary'],
  ];
  for (const [n, d, tgt] of guide) { rm.getCell(r, 1).value = hl(tgt, 'A1', n); rm.getCell(r, 1).font = { name: FONT, size: 10, underline: true, color: { argb: 'FF0563C1' } }; wrapCell(rm.getCell(r, 2), d); r++; }
  r++;
  barRow(rm, r++, 1, 2, 'Colour code', SLATE, 11);
  kv('Blue', 'Hard-coded input. Change these.');
  kv('Black', 'Formula.');
  kv('Green', 'Direct link to a cell on another sheet.');
  r++;
  barRow(rm, r++, 1, 2, `Currency table (${project.fxAsOf ?? 'default'})`, SLATE, 11);
  kv('Rates used for conversion', (['USD', 'AED', 'INR', 'EUR', 'GBP'] as const).map((c) => `${c} ${fx[c]}`).join('   |   '));
  kv('Note', FX_NOTE);
  r++;
  barRow(rm, r++, 1, 2, 'Important', SLATE, 11);
  kv('Not advice', 'This is a planning model. It is not audited, not investment, tax or legal advice and not a fairness opinion. Defaults are indicative. Replace them with your own data before relying on any number. Read the "Limits & Assumptions" sheet.');

  /* ---- Formula Map ---- */
  const fm = wb.addWorksheet('Formula Map', { views: [{ showGridLines: false, state: 'frozen', ySplit: 3 }], properties: { tabColor: { argb: 'FF0E7490' } } });
  const fmw = [28, 12, 24, 40, 24, 70, 60, 44, 44, 11, 28];
  fm.columns = fmw.map((w) => ({ width: w }));
  barRow(fm, 1, 1, 11, `Formula Map  |  ${project.name}`, NAVY, 13);
  wrapCell(fm.getCell(2, 1), 'Where each number comes from. "Formula in words" shows the logic with the names of the lines and assumptions it uses. "Excel formula" is the actual formula in the first calculated period. Click a cell reference to jump to it.', { italic: true, color: SLATE, size: 9 });
  headerRow(fm, 3, ['Model', 'Where', 'Section', 'Line item', 'Cell', 'Formula in words', 'Excel formula (first period)', 'Assumptions used', 'Other lines used', 'Kind', 'Basis']);
  trace.forEach((t, i) => {
    const row = 4 + i;
    const vals = [t.model, t.where, t.section, t.item, '', t.words, t.excel ? `=${t.excel}` : '', t.inputs, t.links, t.kind === 'formula' ? 'Formula' : t.kind === 'input' ? 'Input link' : 'Value', t.basis];
    vals.forEach((v, c) => wrapCell(fm.getCell(row, 1 + c), v, { size: 9 }));
    const [sheet, ref] = t.cell.split('!');
    fm.getCell(row, 5).value = hl(sheet, ref, t.cell);
    fm.getCell(row, 5).font = { name: FONT, size: 9, underline: true, color: { argb: 'FF0563C1' } };
    fm.getCell(row, 7).value = t.excel ? `=${t.excel}` : '';
    fm.getCell(row, 7).font = { name: 'Consolas', size: 8, color: { argb: SLATE } };
    fm.getCell(row, 7).alignment = { wrapText: true, vertical: 'top' };
    fm.getRow(row).height = Math.min(120, Math.max(15, Math.ceil(Math.max(t.words.length / 85, (t.excel.length + 1) / 70)) * 12 + 3));
    for (let c = 1; c <= 11; c++) fm.getCell(row, c).border = { bottom: hair };
  });
  // the formula text must stay text, never recalculate
  for (let i = 0; i < trace.length; i++) { const c = fm.getCell(4 + i, 7); if (typeof c.value === 'string' && c.value.startsWith('=')) { c.value = { richText: [{ text: c.value, font: { name: 'Consolas', size: 8, color: { argb: SLATE } } }] }; } }
  fm.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + trace.length, column: 11 } };

  /* ---- Model Checks ---- */
  const mc = wb.addWorksheet('Model Checks', { views: [{ showGridLines: false }], properties: { tabColor: { argb: 'FF15803D' } } });
  mc.columns = [{ width: 14 }, { width: 34 }, { width: 16 }, { width: 120 }];
  barRow(mc, 1, 1, 4, `Model Checks  |  ${project.name}`, NAVY, 13);
  wrapCell(mc.getCell(2, 1), 'Part A is a review of inputs and results at the time of export. Part B recalculates live in Excel, so it also catches changes you make afterwards.', { italic: true, color: SLATE, size: 9 });
  barRow(mc, 4, 1, 4, 'A. Input and result review (at export)', SLATE, 11);
  const checks = healthChecks(project, results);
  headerRow(mc, 5, ['Status', 'Model', 'Area', 'Finding']);
  let cr = 5;
  const order = { fail: 0, warn: 1, ok: 2 } as const;
  for (const c of [...checks].sort((a, b) => order[a.level] - order[b.level])) {
    cr++;
    const col = c.level === 'fail' ? 'FFB91C1C' : c.level === 'warn' ? 'FFB45309' : 'FF15803D';
    wrapCell(mc.getCell(cr, 1), c.level === 'ok' ? 'PASS' : c.level === 'warn' ? 'REVIEW' : 'FAIL', { bold: true, color: col, size: 9 });
    wrapCell(mc.getCell(cr, 2), c.model, { size: 9 }); wrapCell(mc.getCell(cr, 3), c.area, { size: 9 }); wrapCell(mc.getCell(cr, 4), c.msg, { size: 9 });
    mc.getRow(cr).height = Math.max(15, Math.ceil(c.msg.length / 120) * 12.5 + 3);
  }
  cr += 2;
  barRow(mc, cr, 1, 4, 'B. Live formula checks (recalculate in Excel)', SLATE, 11);
  cr++;
  headerRow(mc, cr, ['Result', 'Check', '', 'What it tests']);
  const live: [string, string, string][] = [
    [`IF(SUMPRODUCT(--ISERROR('${S_SCHED}'!A1:Z3000))=0,"PASS","FAIL")`, 'No error values in schedules', 'Counts #DIV/0!, #REF!, #VALUE! and similar across every schedule.'],
    [`IF(SUMPRODUCT(--ISERROR('${S_VAL}'!A1:E1500))=0,"PASS","FAIL")`, 'No error values in valuation and returns', 'Same test on the valuation sheet.'],
    [`IF(SUMPRODUCT(--ISERROR('${S_SENS}'!A1:K1500))=0,"PASS","FAIL")`, 'No error values in sensitivities', 'Same test on the sensitivity grids.'],
    [`IF(SUMPRODUCT(--ISERROR('${S_EXEC}'!A1:G1500))=0,"PASS","FAIL")`, 'No error values on the Executive Summary', 'Same test on the summary.'],
    [`IF(AND(ISNUMBER('${S_EXEC}'!C5),'${S_EXEC}'!C5>=1,'${S_EXEC}'!C5<=3),"PASS","FAIL")`, 'Scenario switch is valid', 'The scenario cell must read Downside (Bear), Base Case or Upside (Bull).'],
  ];
  for (const [f, n, d] of live) {
    cr++;
    const c = mc.getCell(cr, 1);
    c.value = { formula: f, result: 'PASS' } as ExcelJS.CellFormulaValue;
    c.font = { name: FONT, size: 10, bold: true, color: { argb: 'FF15803D' } };
    wrapCell(mc.getCell(cr, 2), n, { size: 9 }); wrapCell(mc.getCell(cr, 4), d, { size: 9 });
  }
  mc.addConditionalFormatting({ ref: `A${cr - live.length + 1}:A${cr}`, rules: [{ type: 'cellIs', operator: 'equal', priority: 1, formulae: ['"FAIL"'], style: { font: { color: { argb: 'FFB91C1C' }, bold: true } } }] });

  /* ---- Accounting & Rules ---- */
  const ar = wb.addWorksheet('Accounting & Rules', { views: [{ showGridLines: false }], properties: { tabColor: { argb: 'FF7C3AED' } } });
  ar.columns = [{ width: 34 }, { width: 46 }, { width: 46 }, { width: 40 }, { width: 46 }, { width: 22 }];
  barRow(ar, 1, 1, 6, `Accounting framework and rules  |  ${project.name}`, NAVY, 13);
  wrapCell(ar.getCell(2, 1), `Framework selected: ${fw.name}. Summaries only: confirm against the standards for your facts. They do not change the core calculations. They explain differences you must allow for when comparing companies.`, { italic: true, color: SLATE, size: 9 });
  barRow(ar, 4, 1, 6, 'A. Where the frameworks differ', SLATE, 11);
  let a = tableRows(ar, 5, ['Topic', 'IFRS', 'US GAAP', 'Ind AS', 'Effect on numbers'], FRAMEWORK_DIFFS.map((d) => [d.topic, d.ifrs, d.usgaap, d.indas, d.effect]), [34, 46, 46, 40, 46]);
  a += 2;
  barRow(ar, a, 1, 6, 'B. Lease and development-cost bridge (live formulas, enter your figures in blue)', SLATE, 11);
  const b = project.bridge ?? { reportedEbitda: 0, leaseExpense: 0, leaseLiability: 0, devCosts: 0, netDebtExLeases: 0, enterpriseValue: 0 };
  const rows: [string, number, string][] = [
    ['Reported EBITDA (as reported under the framework selected above)', b.reportedEbitda, 'Earnings before interest, tax, depreciation and amortisation.'],
    ['Annual operating lease expense', b.leaseExpense, 'Straight-line cost shown above EBITDA under US GAAP.'],
    ['Development costs capitalised in the year', b.devCosts, 'Capitalised under IFRS and Ind AS, expensed under US GAAP.'],
    ['Lease liabilities', b.leaseLiability, 'Counted as debt under IFRS and Ind AS.'],
    ['Net debt excluding lease liabilities', b.netDebtExLeases, ''],
    ['Enterprise value (lease liabilities excluded)', b.enterpriseValue, 'Value of operations with leases treated as operating costs.'],
  ];
  a++;
  headerRow(ar, a, ['Input', 'Value', 'Note']);
  const first = a + 1;
  rows.forEach(([l, v, n]) => { a++; wrapCell(ar.getCell(a, 1), l, { size: 9 }); setCell(ar, a, 2, v, 'cur', null, true, { fill: INPUT_FILL }); wrapCell(ar.getCell(a, 3), n, { size: 9, italic: true, color: SLATE }); });
  const cE = `B${first}`, cL = `B${first + 1}`, cD = `B${first + 2}`, cLL = `B${first + 3}`, cND = `B${first + 4}`, cEV = `B${first + 5}`;
  const isUS = (project.framework ?? 'IFRS') === 'USGAAP';
  a += 2;
  headerRow(ar, a, ['Result', 'IFRS and Ind AS basis', 'US GAAP basis', 'Difference']);
  const mk = (label: string, fIfrs: string, fUs: string, vI: number, vU: number, fmt: Fmt = 'cur') => {
    a++;
    wrapCell(ar.getCell(a, 1), label, { size: 9, bold: true });
    setCell(ar, a, 2, vI, fmt, fIfrs, true, {}); setCell(ar, a, 3, vU, fmt, fUs, true, {});
    setCell(ar, a, 4, vI - vU, fmt, `B${a}-C${a}`, true, {});
  };
  const eI = isUS ? b.reportedEbitda + b.leaseExpense + b.devCosts : b.reportedEbitda;
  const eU = isUS ? b.reportedEbitda : b.reportedEbitda - b.leaseExpense - b.devCosts;
  const ndI = b.netDebtExLeases + b.leaseLiability, ndU = b.netDebtExLeases;
  const evI = b.enterpriseValue + b.leaseLiability, evU = b.enterpriseValue;
  const row0 = a + 1;
  mk('EBITDA', isUS ? `${cE}+${cL}+${cD}` : cE, isUS ? cE : `${cE}-${cL}-${cD}`, eI, eU);
  mk('Net debt', `${cND}+${cLL}`, cND, ndI, ndU);
  mk('Enterprise value', `${cEV}+${cLL}`, cEV, evI, evU);
  a++;
  wrapCell(ar.getCell(a, 1), 'Enterprise value / EBITDA', { size: 9, bold: true });
  const m1 = eI ? evI / eI : NaN, m2 = eU ? evU / eU : NaN;
  setCell(ar, a, 2, m1, 'x', `IFERROR(B${row0 + 2}/B${row0},"n.m.")`, true, {}); setCell(ar, a, 3, m2, 'x', `IFERROR(C${row0 + 2}/C${row0},"n.m.")`, true, {});
  setCell(ar, a, 4, m1 - m2, 'x', `IFERROR(B${a}-C${a},"n.m.")`, true, {});
  a++;
  wrapCell(ar.getCell(a, 1), 'Why it matters: the same business shows a different enterprise value to EBITDA multiple under each framework. Compare peers on one basis. This is a bridge, not dual reporting: other differences are listed above.', { italic: true, size: 9, color: SLATE });
  ar.mergeCells(a, 1, a, 6); ar.getRow(a).height = 28;
  a += 2;
  barRow(ar, a, 1, 6, 'C. Tax and interest rules recorded for this case', SLATE, 11);
  const userRules = project.rules ?? [];
  a = tableRows(ar, a + 1, ['Rule', 'Value', 'Note', 'Source', 'As of'], userRules.length ? userRules.map((x) => [x.label, x.value, x.note, x.source, x.asOf]) : [['(none entered)', '', 'Add rules in the app under Accounting and rules.', '', '']], [34, 46, 46, 40, 22]);
  a += 2;
  barRow(ar, a, 1, 6, 'D. Rules library (reference, not applied in the calculations)', SLATE, 11);
  a = tableRows(ar, a + 1, ['Rule', 'Value', 'Note', 'Source', 'Checked?'], RULES_LIBRARY.map((x) => [`${x.country}: ${x.label}`, x.value, x.note, x.source, x.verified ? `Checked against published sources, ${x.asOf}` : 'General knowledge: confirm before relying on it']), [34, 46, 46, 40, 22]);
  a += 2;
  barRow(ar, a, 1, 6, 'E. Reference notes (documents and policies supplied for this case)', SLATE, 11);
  const pol = project.policies ?? [];
  a = tableRows(ar, a + 1, ['Title', 'Note', 'Quoted line', 'Source', 'Status'], pol.length ? pol.map((x) => [x.title, x.text, x.quote ? `${x.quote}${x.where ? ` (${x.where})` : ''}` : '', x.source === 'ai' ? 'AI-suggested' : x.source === 'uploaded' ? 'Uploaded document' : x.source === 'typed' ? 'Typed by the user' : 'Library', x.confirmed ? 'Confirmed by the user' : 'Not confirmed']) : [['(none)', 'No documents or notes were added.', '', '', '']], [34, 46, 46, 40, 22]);
  wrapCell(ar.getCell(a + 2, 1), 'Notes are recorded for reference. They are not applied to the calculations. Adjust inputs on the Assumptions sheet to reflect any rule that matters to your case.', { italic: true, size: 9, color: SLATE });

  /* ---- Limits & Assumptions ---- */
  const lm = wb.addWorksheet('Limits & Assumptions', { views: [{ showGridLines: false }], properties: { tabColor: { argb: 'FFB91C1C' } } });
  lm.columns = [{ width: 34 }, { width: 120 }];
  barRow(lm, 1, 1, 2, `Limits and assumptions  |  ${project.name}`, NAVY, 13);
  let lr = 3;
  const put = (k: string, items: string[]) => { items.forEach((t, i) => { wrapCell(lm.getCell(lr, 1), i === 0 ? k : '', { bold: true, color: NAVY }); wrapCell(lm.getCell(lr, 2), `• ${t}`); lm.getRow(lr).height = Math.max(15, Math.ceil(t.length / 112) * 13.5 + 2); lr++; }); };
  barRow(lm, lr++, 1, 2, 'Applies to every model', SLATE, 11);
  put('Assumed', COMMON_ASSUMES);
  put('Does not do', GLOBAL_LIMITS);
  lr++;
  for (const r2 of results) {
    barRow(lm, lr++, 1, 2, r2.title, SLATE, 11);
    put('Assumed', MODEL_NOTES[r2.modelId].assumes);
    put('Does not do', MODEL_NOTES[r2.modelId].doesNot);
    lr++;
  }

  /* ---- Glossary ---- */
  const gl = wb.addWorksheet('Glossary', { views: [{ showGridLines: false }], properties: { tabColor: { argb: 'FF64748B' } } });
  gl.columns = [{ width: 12 }, { width: 62 }, { width: 100 }];
  barRow(gl, 1, 1, 3, 'Glossary: abbreviations used in this file', NAVY, 13);
  const corpus = trace.map((t) => `${t.item} ${t.words} ${t.model} ${t.section}`).join(' ') + results.map((x) => x.title).join(' ') + ' IFRS GAAP Ind AS EBITDA';
  const used = termsIn(corpus);
  const list = (used.length ? used : GLOSSARY).slice().sort((x, y) => x.abbr.localeCompare(y.abbr));
  tableRows(gl, 3, ['Short form', 'Full form', 'What it means'], list.map((t) => [t.abbr, t.full, t.what]), [12, 62, 100]);

  // order the tabs
  const ORDER = ['Read Me', S_EXEC, S_ASSUME, S_SCHED, S_VAL, S_SENS, 'Formula Map', 'Model Checks', 'Accounting & Rules', 'Limits & Assumptions', 'Glossary'];
  wb.worksheets.forEach((w) => { (w as unknown as { orderNo: number }).orderNo = ORDER.indexOf(w.name); });
  wb.views = [{ x: 0, y: 0, width: 10000, height: 20000, firstSheet: 0, activeTab: 0, visibility: 'visible' }];
}
