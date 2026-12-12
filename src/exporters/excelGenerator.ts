import ExcelJS from 'exceljs';
import type { Commentary, Fmt, ModelId, ModelResult, ModelState, ProjectState, ScenarioKey, Schedule } from '../types/models';
import { ENGINE_MAP, SCENARIO_LABEL, effectiveParams, runAllScenarios } from '../engines';
import { excelFmt, CURRENCY_SYMBOL } from '../utils/format';
import { safeName, saveBlob } from '../utils/download';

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
  const states = new Map<ModelId, ModelState>(project.models.map((m) => [m.model, m]));
  const maps = new Map<ModelId, ModelMap>();

  /* ---------- Assumptions & Drivers ---------- */
  wsA.columns = [{ width: 50 }, { width: 14 }, { width: 14 }, { width: 13 }, { width: 13 }, { width: 44 }];
  barRow(wsA, 1, 1, 6, `Assumptions & Drivers  |  ${project.name}`, NAVY, 13);
  wsA.getCell(2, 1).value = 'Blue = hard-coded input. Black = formula. Green = link to another sheet. Change Base inputs in column C; the Live column follows the scenario chosen on the Executive Summary.';
  wsA.getCell(2, 1).font = { name: FONT, size: 9, italic: true, color: { argb: SLATE } };
  headerRow(wsA, 3, ['Driver', 'Live', 'Base input', 'Bear adj.', 'Bull adj.', 'Scenario rule']);
  let ar = 4;
  for (const r of results) {
    const e = ENGINE_MAP[r.modelId];
    const st = states.get(r.modelId)!;
    const eff = effectiveParams(st, project.scenario);
    const mm: ModelMap = { p: {}, kv: {}, rows: new Map(), scheds: new Map() };
    maps.set(r.modelId, mm);
    ar += 1;
    barRow(wsA, ar, 1, 6, e.label, SLATE, 11);
    let group = '';
    for (const f of e.fields) {
      if (f.group !== group) {
        group = f.group;
        ar += 1;
        barRow(wsA, ar, 1, 6, group, LIGHT, 10);
      }
      ar += 1;
      const base = st.params[f.key] ?? f.def;
      const a = wsA.getCell(ar, 1);
      a.value = f.label;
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
      for (let c = 1; c <= 6; c++) wsA.getCell(ar, c).border = { bottom: hair };
      mm.p[f.key] = `$B$${ar}`;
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
        lab.value = row.label;
        lab.font = { name: FONT, size: 10, bold: row.bold, color: { argb: BLACK } };
        lab.alignment = { indent: row.indent ? 2 : 0 };
        for (let c = 0; c < s.columns.length; c++) {
          let tpl: string | null = null;
          if (typeof row.f === 'function') tpl = row.f(c);
          else if (typeof row.f === 'string' && c >= (row.fFrom ?? 0)) tpl = row.f;
          const formula = tpl === null ? null : resolveFormula(tpl, { sheet: S_SCHED, model: mm, sid: s.id, col: c });
          setCell(wsS, rowNum, COL0 + c, row.values[c], row.fmt, formula, cache, { bold: row.bold });
          if (row.bold) wsS.getCell(rowNum, COL0 + c).border = { top: thin };
        }
        if (row.bold) lab.border = { top: thin };
      });
    }
  }

  /* ---------- write Valuation ---------- */
  for (const { r, items } of kvRows) {
    const mm = maps.get(r.modelId)!;
    r.valuation.forEach((kv, i) => {
      const row = items[i].row;
      const lab = wsV.getCell(row, 1);
      lab.value = kv.label;
      lab.font = { name: FONT, size: 10, color: { argb: BLACK } };
      lab.alignment = { indent: 1 };
      const formula = kv.f ? resolveFormula(kv.f, { sheet: S_VAL, model: mm }) : null;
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
      l.value = k.label;
      l.font = { name: FONT, size: 10, color: { argb: BLACK } };
      l.alignment = { indent: 1 };
      const formula = k.f ? resolveFormula(k.f, { sheet: S_EXEC, model: mm }) : null;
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
      l.value = k.label;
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
