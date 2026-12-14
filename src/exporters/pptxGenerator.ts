import PptxGenJS from 'pptxgenjs';
import type { ChartSpec, Commentary, Fmt, ModelId, ModelResult, ProjectState, ScenarioKey } from '../types/models';
import { ENGINE_MAP, SCENARIO_LABEL, effectiveParams, runAllScenarios } from '../engines';
import { fmtVal, money, mx, pc } from '../utils/format';
import { safeName, saveBlob } from '../utils/download';
import { fullForm } from '../utils/glossary';
import { APP_NAME, APP_VERSION, FRAMEWORKS, MODEL_NOTES, fingerprint } from '../utils/meta';

const NAVY = '0B2545';
const SLATE = '334155';
const MUTED = '64748B';
const GOLD = 'C9A227';
const PALE = 'F1F5F9';
const LINE = 'CBD5E1';
const FONT = 'Calibri';
const PALETTE = [NAVY, GOLD, '4A6FA5', '2A9D8F', '94A3B8', 'B45309', '7C3AED', '0EA5E9'];
const W = 13.333;
const SCEN: ScenarioKey[] = ['bear', 'base', 'bull'];

export interface PptxOptions {
  commentary?: Partial<Record<ModelId, Commentary>>;
  /** Model used for the eight core slides (defaults to the first result). */
  primary?: ModelId;
}

/* ------------------------------ formatting ------------------------------ */
function val(v: number, f: Fmt, r: ModelResult): string {
  if (!Number.isFinite(v)) return 'n.m.';
  if (f === 'pct') return pc(v);
  if (f === 'x') return mx(v, 2);
  if (f === 'cur') return money(v, r.currency, r.unit);
  return fmtVal(v, f);
}
const cell = (v: number, f: Fmt): string => fmtVal(v, f);
const trunc = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '...');
const axisCode = (f: Fmt) => (f === 'pct' ? '0.0%' : f === 'x' ? '0.0"x"' : f === 'price' || f === 'num2' ? '#,##0.00' : '#,##0');

/* ------------------------------ slide frame ------------------------------ */
function frame(pptx: PptxGenJS, title: string, project: ProjectState, section: string) {
  const s = pptx.addSlide();
  s.background = { color: 'FFFFFF' };
  s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.18, h: 7.5, fill: { color: NAVY }, line: { color: NAVY, width: 0 } });
  s.addText(section.toUpperCase(), { x: 0.6, y: 0.28, w: 8, h: 0.28, fontFace: FONT, fontSize: 10, bold: true, color: GOLD, charSpacing: 2, margin: 0 });
  s.addText(trunc(title, 150), { x: 0.6, y: 0.56, w: W - 1.2, h: 0.95, fontFace: FONT, fontSize: 22, bold: true, color: NAVY, valign: 'top', margin: 0, fit: 'shrink' });
  s.addShape(pptx.ShapeType.line, { x: 0.6, y: 1.55, w: W - 1.2, h: 0, line: { color: GOLD, width: 1.5 } });
  s.addShape(pptx.ShapeType.line, { x: 0.6, y: 7.0, w: W - 1.2, h: 0, line: { color: LINE, width: 0.75 } });
  s.addText(`${project.name}  |  ${project.client}  |  Confidential  |  Run ${fingerprint(project).slice(0, 14)}`, { x: 0.6, y: 7.05, w: 9, h: 0.3, fontFace: FONT, fontSize: 9, color: MUTED, margin: 0 });
  return s;
}
function pageNo(s: PptxGenJS.Slide, n: number) {
  s.addText(String(n), { x: W - 1.1, y: 7.05, w: 0.5, h: 0.3, fontFace: FONT, fontSize: 9, color: MUTED, align: 'right', margin: 0 });
}

/* ------------------------------ charts ------------------------------ */
function chartColors(n: number): string[] { return Array.from({ length: n }, (_, i) => PALETTE[i % PALETTE.length]); }

function addChartSpec(pptx: PptxGenJS, s: PptxGenJS.Slide, spec: ChartSpec, box: { x: number; y: number; w: number; h: number }) {
  const labels = spec.categories;
  const common = {
    ...box, showLegend: spec.series.length > 1 && spec.kind !== 'waterfall', legendPos: 'b' as const, legendFontSize: 10, legendFontFace: FONT,
    catAxisLabelFontSize: 10, catAxisLabelFontFace: FONT, valAxisLabelFontSize: 10, valAxisLabelFontFace: FONT,
    valAxisLabelFormatCode: axisCode(spec.fmt), valGridLine: { color: 'E2E8F0', size: 0.5 }, catGridLine: { style: 'none' as const },
    showTitle: true, title: trunc(spec.title, 70), titleFontSize: 12, titleFontFace: FONT, titleColor: NAVY, titleBold: true,
    dataLabelFontSize: 9, dataLabelFormatCode: axisCode(spec.fmt), dataLabelColor: SLATE,
  };
  const ser = (sr: ChartSpec['series'][number]) => ({ name: sr.name, labels, values: sr.values.map((v) => (Number.isFinite(v) ? v : 0)) });

  if (spec.kind === 'waterfall') {
    const base: number[] = [], up: number[] = [], down: number[] = [], tot: number[] = [];
    let run = 0;
    const vals = spec.series[0].values;
    labels.forEach((l, i) => {
      const v = Number.isFinite(vals[i]) ? vals[i] : 0;
      if (/\(total\)\s*$/i.test(l)) { base.push(0); up.push(0); down.push(0); tot.push(v); run = v; }
      else if (v >= 0) { base.push(run); up.push(v); down.push(0); tot.push(0); run += v; }
      else { base.push(run + v); up.push(0); down.push(-v); tot.push(0); run += v; }
    });
    const clean = labels.map((l) => l.replace(/\s*\(total\)\s*$/i, ''));
    s.addChart(pptx.ChartType.bar, [
      { name: 'base', labels: clean, values: base }, { name: 'Total', labels: clean, values: tot },
      { name: 'Increase', labels: clean, values: up }, { name: 'Decrease', labels: clean, values: down },
    ], { ...common, barGrouping: 'stacked', chartColors: ['FFFFFF', NAVY, '2A9D8F', 'B91C1C'], showLegend: false, showValue: false, barGapWidthPct: 40 });
    return;
  }
  const hasLine = spec.series.some((x) => x.type === 'line');
  const hasBar = spec.series.some((x) => x.type !== 'line');
  if (spec.kind === 'combo' && hasLine && hasBar) {
    const bars = spec.series.filter((x) => x.type !== 'line');
    const lines = spec.series.filter((x) => x.type === 'line');
    const secondary = lines.some((l) => l.secondary);
    s.addChart([
      { type: pptx.ChartType.bar, data: bars.map(ser), options: { chartColors: chartColors(bars.length), barGrouping: 'clustered', barGapWidthPct: 60 } },
      { type: pptx.ChartType.line, data: lines.map(ser), options: { chartColors: chartColors(lines.length + bars.length).slice(bars.length), lineSize: 2.5, lineDataSymbolSize: 7, secondaryValAxis: secondary, secondaryCatAxis: secondary } },
    ], {
      ...common,
      valAxes: [{ showValAxisTitle: false, valAxisLabelFormatCode: axisCode(spec.fmt), valAxisLabelFontSize: 10, valGridLine: { color: 'E2E8F0', size: 0.5 } },
        ...(secondary ? [{ showValAxisTitle: false, valAxisLabelFormatCode: axisCode(spec.secondaryFmt ?? spec.fmt), valAxisLabelFontSize: 10, valGridLine: { style: 'none' as const } }] : [])],
      catAxes: [{ catAxisLabelFontSize: 10 }, ...(secondary ? [{ catAxisHidden: true }] : [])],
    } as never);
    return;
  }
  if (spec.kind === 'line') {
    s.addChart(pptx.ChartType.line, spec.series.map(ser), { ...common, chartColors: chartColors(spec.series.length), lineSize: 2.5, lineDataSymbolSize: 7 });
  } else if (spec.kind === 'area') {
    s.addChart(pptx.ChartType.area, spec.series.map(ser), { ...common, chartColors: chartColors(spec.series.length) });
  } else {
    s.addChart(pptx.ChartType.bar, spec.series.map(ser), {
      ...common, chartColors: chartColors(spec.series.length), barGrouping: spec.kind === 'stacked' ? 'stacked' : 'clustered', barGapWidthPct: 55,
      showValue: spec.series.length === 1 && labels.length <= 8,
    });
  }
}

function addFootball(pptx: PptxGenJS, s: PptxGenJS.Slide, r: ModelResult, box: { x: number; y: number; w: number; h: number }) {
  const bars = r.football ?? [];
  const labels = bars.map((b) => b.label);
  s.addChart(pptx.ChartType.bar, [
    { name: 'Low', labels, values: bars.map((b) => b.low) },
    { name: 'Range', labels, values: bars.map((b) => Math.max(0, b.high - b.low)) },
  ], {
    ...box, barDir: 'bar', barGrouping: 'stacked', chartColors: ['FFFFFF', NAVY], showLegend: false, barGapWidthPct: 45,
    catAxisLabelFontSize: 10, catAxisLabelFontFace: FONT, catAxisOrientation: 'maxMin', valAxisLabelFontSize: 10, valAxisLabelFormatCode: '#,##0',
    valGridLine: { color: 'E2E8F0', size: 0.5 }, showTitle: true, title: `Valuation range (${r.currency} ${r.unit === 'k' ? 'thousands' : 'millions'})`, titleFontSize: 12, titleColor: NAVY, titleBold: true,
  } as never);
}

/* ------------------------------ tables ------------------------------ */
type TC = PptxGenJS.TableCell;
const th = (t: string, align: 'left' | 'center' | 'right' = 'center'): TC => ({ text: t, options: { bold: true, color: 'FFFFFF', fill: { color: NAVY }, align, fontFace: FONT, fontSize: 11, valign: 'middle' } });
const td = (t: string, o: Partial<PptxGenJS.TableCellProps> = {}): TC => ({ text: t, options: { fontFace: FONT, fontSize: 11, color: SLATE, valign: 'middle', align: 'right', ...o } });

function heat(v: number, min: number, max: number): string {
  if (!Number.isFinite(v) || max <= min) return 'FFFFFF';
  const t = (v - min) / (max - min);
  const lerp = (a: number[], b: number[], k: number) => a.map((x, i) => Math.round(x + (b[i] - x) * k));
  const red = [248, 180, 180], yel = [255, 243, 196], grn = [183, 228, 199];
  const c = t < 0.5 ? lerp(red, yel, t * 2) : lerp(yel, grn, (t - 0.5) * 2);
  return c.map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/* ------------------------------ build ------------------------------ */
export async function buildDeck(project: ProjectState, results: ModelResult[], opts: PptxOptions = {}): Promise<PptxGenJS> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = 'Financial Model Studio';
  pptx.title = `${project.name} - Consulting Deck`;
  const r = results.find((x) => x.modelId === opts.primary) ?? results[0];
  const com = opts.commentary?.[r.modelId] ?? r.commentary;
  const state = project.models.find((m) => m.model === r.modelId)!;
  const all = runAllScenarios(state, project.currency);
  const eng = ENGINE_MAP[r.modelId];
  let n = 0;
  const date = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });

  /* 1. Title */
  {
    const s = pptx.addSlide(); n++;
    s.background = { color: NAVY };
    s.addShape(pptx.ShapeType.rect, { x: 0.8, y: 2.35, w: 0.12, h: 2.0, fill: { color: GOLD }, line: { color: GOLD, width: 0 } });
    s.addText(project.name, { x: 1.2, y: 2.25, w: 10.5, h: 1.1, fontFace: FONT, fontSize: 42, bold: true, color: 'FFFFFF', margin: 0, valign: 'top' });
    s.addText(results.length > 1 ? `Financial model suite: ${results.length} models` : r.title, { x: 1.2, y: 3.4, w: 10.5, h: 0.6, fontFace: FONT, fontSize: 22, color: 'E2E8F0', margin: 0 });
    s.addText(`Prepared for ${project.client}  |  ${SCENARIO_LABEL[project.scenario]}  |  ${project.currency}`, { x: 1.2, y: 4.05, w: 10.5, h: 0.4, fontFace: FONT, fontSize: 14, color: GOLD, margin: 0 });
    s.addText(date, { x: 1.2, y: 6.6, w: 6, h: 0.35, fontFace: FONT, fontSize: 12, color: '94A3B8', margin: 0 });
    s.addText('Confidential', { x: W - 3.2, y: 6.6, w: 2.4, h: 0.35, fontFace: FONT, fontSize: 12, color: '94A3B8', align: 'right', margin: 0 });
  }

  /* 2. Executive summary */
  {
    const s = frame(pptx, com.headline, project, 'Executive summary'); n++;
    const k4 = r.kpis.slice(0, 4);
    const bw = (W - 1.2 - 0.3 * 3) / 4;
    k4.forEach((k, i) => {
      const x = 0.6 + i * (bw + 0.3);
      s.addShape(pptx.ShapeType.rect, { x, y: 1.8, w: bw, h: 1.45, fill: { color: PALE }, line: { color: LINE, width: 0.75 } });
      s.addShape(pptx.ShapeType.rect, { x, y: 1.8, w: bw, h: 0.07, fill: { color: i === 0 ? GOLD : NAVY }, line: { color: i === 0 ? GOLD : NAVY, width: 0 } });
      s.addText(val(k.value, k.fmt, r), { x: x + 0.15, y: 1.97, w: bw - 0.3, h: 0.7, fontFace: FONT, fontSize: 28, bold: true, color: NAVY, margin: 0, fit: 'shrink' });
      s.addText(fullForm(k.label), { x: x + 0.15, y: 2.68, w: bw - 0.3, h: 0.5, fontFace: FONT, fontSize: 11, color: SLATE, margin: 0, valign: 'top' });
    });
    const cols: [string, string][] = [['Situation', com.situation], ['Complication', com.complication], ['Resolution', com.resolution]];
    const cw = (W - 1.2 - 0.3 * 2) / 3;
    cols.forEach(([h, t], i) => {
      const x = 0.6 + i * (cw + 0.3);
      s.addText(h, { x, y: 3.6, w: cw, h: 0.35, fontFace: FONT, fontSize: 14, bold: true, color: i === 2 ? GOLD : NAVY, margin: 0 });
      s.addShape(pptx.ShapeType.line, { x, y: 3.97, w: cw, h: 0, line: { color: i === 2 ? GOLD : NAVY, width: 1.25 } });
      s.addText(trunc(t, 330), { x, y: 4.1, w: cw, h: 2.7, fontFace: FONT, fontSize: 16, color: SLATE, valign: 'top', margin: 0, paraSpaceAfter: 6 });
    });
    pageNo(s, n);
  }

  /* 3. Assumptions + scenario comparison */
  {
    const k0 = r.kpis[0];
    const title = k0 ? `${k0.label} spans ${val(all.bear.kpis[0].value, k0.fmt, r)} to ${val(all.bull.kpis[0].value, k0.fmt, r)} around a ${val(all.base.kpis[0].value, k0.fmt, r)} base case` : 'Assumptions and scenario comparison';
    const s = frame(pptx, title, project, 'Assumptions and scenarios'); n++;
    const eff = Object.fromEntries(SCEN.map((k) => [k, effectiveParams(state, k)])) as Record<ScenarioKey, Record<string, number>>;
    const pick = [...eng.fields.filter((f) => f.sc), ...eng.fields.filter((f) => !f.sc && f.entity)].slice(0, 9);
    const rows: TC[][] = [[th('Key driver', 'left'), th('Downside'), th('Base'), th('Upside')]];
    pick.forEach((f, i) => {
      const bg = i % 2 ? { color: 'FFFFFF' } : { color: PALE };
      rows.push([td(trunc(fullForm(f.label), 54), { align: 'left', fill: bg }), ...SCEN.map((k) => td(cell(eff[k][f.key], f.fmt), { fill: bg, bold: k === 'base' }))]);
    });
    s.addText('Operating assumptions', { x: 0.6, y: 1.72, w: 6.2, h: 0.3, fontFace: FONT, fontSize: 13, bold: true, color: NAVY, margin: 0 });
    s.addTable(rows, { x: 0.6, y: 2.1, w: 6.4, colW: [3.1, 1.1, 1.1, 1.1], rowH: 0.4, border: { type: 'solid', color: LINE, pt: 0.5 } });
    const krows: TC[][] = [[th('Output', 'left'), th('Downside'), th('Base'), th('Upside')]];
    r.kpis.forEach((k, i) => {
      const bg = i % 2 ? { color: 'FFFFFF' } : { color: PALE };
      krows.push([td(trunc(fullForm(k.label), 44), { align: 'left', fill: bg }), ...SCEN.map((sk) => td(val(all[sk].kpis[i]?.value ?? NaN, k.fmt, r), { fill: bg, bold: sk === 'base' }))]);
    });
    s.addText('Scenario outputs', { x: 7.4, y: 1.72, w: 5.3, h: 0.3, fontFace: FONT, fontSize: 13, bold: true, color: NAVY, margin: 0 });
    s.addTable(krows, { x: 7.4, y: 2.1, w: 5.33, colW: [2.3, 1.01, 1.01, 1.01], rowH: 0.46, border: { type: 'solid', color: LINE, pt: 0.5 } });
    pageNo(s, n);
  }

  /* 4. Projections */
  {
    const s = frame(pptx, r.deck.projTitle, project, 'Financial projections'); n++;
    const ch = r.charts[0];
    if (ch) addChartSpec(pptx, s, ch, { x: 0.6, y: 1.75, w: 6.3, h: 4.95 });
    const pt = r.deck.projTable;
    const cols = pt.columns.slice(0, 7);
    const rows: TC[][] = [[th('', 'left'), ...cols.map((c) => th(c))]];
    pt.rows.slice(0, 11).forEach((row, i) => {
      const bg = i % 2 ? { color: 'FFFFFF' } : { color: PALE };
      rows.push([td(trunc(row.label, 28), { align: 'left', bold: row.bold, fill: bg, fontSize: 10 }), ...cols.map((_c, ci) => td(cell(row.values[ci], row.fmt), { bold: row.bold, fill: bg, fontSize: 10 }))]);
    });
    const lw = 2.0, cw = (5.8 - lw) / Math.max(1, cols.length);
    s.addTable(rows, { x: 7.1, y: 1.8, w: 5.8, colW: [lw, ...cols.map(() => cw)], rowH: 0.36, border: { type: 'solid', color: LINE, pt: 0.5 } });
    s.addText(`${r.currency} ${r.unit === 'k' ? 'thousands' : r.unit === 'm' ? 'millions' : ''}, ${SCENARIO_LABEL[project.scenario]}`.trim(), { x: 7.1, y: 6.55, w: 5.8, h: 0.3, fontFace: FONT, fontSize: 9, italic: true, color: MUTED, margin: 0 });
    pageNo(s, n);
  }

  /* 5. Cash flow / capital structure */
  {
    const s = frame(pptx, r.deck.cashTitle, project, 'Cash flow and capital structure'); n++;
    const ch = r.charts[1] ?? r.charts[0];
    if (ch) addChartSpec(pptx, s, ch, { x: 0.6, y: 1.75, w: 7.6, h: 4.95 });
    const cov = r.deck.coverage.slice(0, 5);
    s.addText('Coverage and credit metrics', { x: 8.6, y: 1.75, w: 4.2, h: 0.35, fontFace: FONT, fontSize: 13, bold: true, color: NAVY, margin: 0 });
    cov.forEach((c, i) => {
      const y = 2.2 + i * 0.9;
      s.addShape(pptx.ShapeType.rect, { x: 8.6, y, w: 4.13, h: 0.78, fill: { color: PALE }, line: { color: LINE, width: 0.75 } });
      s.addShape(pptx.ShapeType.rect, { x: 8.6, y, w: 0.07, h: 0.78, fill: { color: GOLD }, line: { color: GOLD, width: 0 } });
      s.addText(trunc(c.label, 30), { x: 8.8, y, w: 2.2, h: 0.78, fontFace: FONT, fontSize: 11, color: SLATE, valign: 'middle', margin: 0 });
      s.addText(val(c.value, c.fmt, r), { x: 10.9, y, w: 1.7, h: 0.78, fontFace: FONT, fontSize: 18, bold: true, color: NAVY, align: 'right', valign: 'middle', margin: 0, fit: 'shrink' });
    });
    pageNo(s, n);
  }

  /* 6. Valuation and returns */
  {
    const s = frame(pptx, r.deck.valuationTitle, project, 'Valuation and returns'); n++;
    if (r.football && r.football.length) {
      addFootball(pptx, s, r, { x: 0.6, y: 1.75, w: 7.2, h: 4.95 });
      const rows: TC[][] = [[th('Methodology', 'left'), th('Low'), th('High')]];
      r.football.slice(0, 9).forEach((b, i) => {
        const bg = i % 2 ? { color: 'FFFFFF' } : { color: PALE };
        rows.push([td(trunc(b.label, 30), { align: 'left', fill: bg, fontSize: 10 }), td(cell(b.low, 'cur'), { fill: bg, fontSize: 10 }), td(cell(b.high, 'cur'), { fill: bg, fontSize: 10 })]);
      });
      s.addTable(rows, { x: 8.1, y: 1.8, w: 4.63, colW: [2.63, 1, 1], rowH: 0.38, border: { type: 'solid', color: LINE, pt: 0.5 } });
    } else {
      const ch = r.charts[2] ?? r.charts[1] ?? r.charts[0];
      if (ch) addChartSpec(pptx, s, ch, { x: 0.6, y: 1.75, w: 7.2, h: 4.95 });
      const rows: TC[][] = [[th('Metric', 'left'), th('Value')]];
      r.valuation.slice(0, 11).forEach((kv, i) => {
        const bg = i % 2 ? { color: 'FFFFFF' } : { color: PALE };
        rows.push([td(trunc(fullForm(kv.label), 48), { align: 'left', fill: bg, fontSize: 10 }), td(val(kv.value, kv.fmt, r), { fill: bg, fontSize: 10, bold: true })]);
      });
      s.addTable(rows, { x: 8.1, y: 1.8, w: 4.63, colW: [3.13, 1.5], rowH: 0.38, border: { type: 'solid', color: LINE, pt: 0.5 } });
    }
    pageNo(s, n);
  }

  /* 7. Sensitivity */
  {
    const sens = r.sens;
    const s = frame(pptx, sens ? `${sens.title}: the base case sits at ${cell(sens.values[sens.baseRow][sens.baseCol], sens.fmt)}` : 'Scenario sensitivity across all outputs', project, 'Sensitivity analysis'); n++;
    if (sens) {
      const flat = sens.values.flat().filter(Number.isFinite);
      const mn = Math.min(...flat), mxv = Math.max(...flat);
      const rows: TC[][] = [[{ text: `${sens.rowLabel} / ${sens.colLabel}`, options: { bold: true, color: 'FFFFFF', fill: { color: SLATE }, fontFace: FONT, fontSize: 10, align: 'center', valign: 'middle' } }, ...sens.colVals.map((c) => th(cell(c, sens.colFmt)))]];
      sens.rowVals.forEach((rv, i) => {
        rows.push([th(cell(rv, sens.rowFmt)), ...sens.colVals.map((_c, j) => {
          const v = sens.values[i][j];
          const base = i === sens.baseRow && j === sens.baseCol;
          return td(Number.isFinite(v) ? cell(v, sens.fmt) : 'n.m.', { align: 'center', fill: { color: heat(v, mn, mxv) }, bold: base, fontSize: base ? 14 : 13, color: base ? NAVY : SLATE, border: base ? { type: 'solid', color: NAVY, pt: 2.25 } : { type: 'solid', color: 'FFFFFF', pt: 1 } });
        })]);
      });
      const cw = 1.55;
      s.addTable(rows, { x: 0.6, y: 1.9, w: 2.2 + cw * sens.colVals.length, colW: [2.2, ...sens.colVals.map(() => cw)], rowH: 0.68, border: { type: 'solid', color: 'FFFFFF', pt: 1 } });
      s.addText([
        { text: 'How to read this', options: { bold: true, color: NAVY, fontSize: 13, breakLine: true } },
        { text: 'Green cells sit above the base case and red cells below it. The outlined cell is the base case.', options: { color: SLATE, fontSize: 12, breakLine: true } },
        { text: `Range across the grid: ${cell(mn, sens.fmt)} to ${cell(mxv, sens.fmt)}.`, options: { color: SLATE, fontSize: 12 } },
      ], { x: 0.6, y: 6.15, w: W - 1.2, h: 0.75, fontFace: FONT, margin: 0, valign: 'top', paraSpaceAfter: 3 });
    } else {
      const rows: TC[][] = [[th('Output', 'left'), th('Downside'), th('Base'), th('Upside')]];
      r.kpis.forEach((k, i) => {
        const vals = SCEN.map((sk) => all[sk].kpis[i]?.value ?? NaN);
        const mn = Math.min(...vals), mxv = Math.max(...vals);
        rows.push([td(k.label, { align: 'left', fontSize: 13 }), ...vals.map((v) => td(val(v, k.fmt, r), { align: 'center', fill: { color: heat(v, mn, mxv) }, fontSize: 13, bold: true }))]);
      });
      s.addTable(rows, { x: 0.6, y: 1.9, w: 12.1, colW: [5.2, 2.3, 2.3, 2.3], rowH: 0.7, border: { type: 'solid', color: 'FFFFFF', pt: 1 } });
    }
    pageNo(s, n);
  }

  /* 8. Recommendations */
  {
    const s = frame(pptx, 'Three workstreams convert the analysis into decisions, with the main risks covered', project, 'Recommendations and next steps'); n++;
    const recs = com.recommendations.slice(0, 3);
    const cw = (W - 1.2 - 0.3 * 2) / 3;
    recs.forEach((rec, i) => {
      const x = 0.6 + i * (cw + 0.3);
      s.addShape(pptx.ShapeType.rect, { x, y: 1.8, w: cw, h: 2.35, fill: { color: PALE }, line: { color: LINE, width: 0.75 } });
      s.addShape(pptx.ShapeType.ellipse, { x: x + 0.18, y: 1.95, w: 0.5, h: 0.5, fill: { color: NAVY }, line: { color: NAVY, width: 0 } });
      s.addText(String(i + 1), { x: x + 0.18, y: 1.95, w: 0.5, h: 0.5, fontFace: FONT, fontSize: 16, bold: true, color: 'FFFFFF', align: 'center', valign: 'middle', margin: 0 });
      s.addText(trunc(rec.title, 60), { x: x + 0.8, y: 1.92, w: cw - 0.95, h: 0.6, fontFace: FONT, fontSize: 14, bold: true, color: NAVY, valign: 'middle', margin: 0 });
      s.addText(trunc(rec.detail, 190), { x: x + 0.18, y: 2.6, w: cw - 0.36, h: 1.45, fontFace: FONT, fontSize: 12, color: SLATE, valign: 'top', margin: 0 });
    });
    const rows: TC[][] = [[th('Key risk', 'left'), th('Mitigant', 'left')]];
    com.risks.slice(0, 3).forEach((k, i) => {
      const bg = i % 2 ? { color: 'FFFFFF' } : { color: PALE };
      rows.push([td(trunc(k.risk, 110), { align: 'left', fill: bg, fontSize: 12 }), td(trunc(k.mitigant, 130), { align: 'left', fill: bg, fontSize: 12 })]);
    });
    s.addTable(rows, { x: 0.6, y: 4.5, w: W - 1.2, colW: [5.6, W - 1.2 - 5.6], rowH: [0.36, 0.66, 0.66, 0.66], border: { type: 'solid', color: LINE, pt: 0.5 } });
    pageNo(s, n);
  }

  /* Appendix: one slide per additional model */
  for (const o of results) {
    if (o.modelId === r.modelId) continue;
    const c = opts.commentary?.[o.modelId] ?? o.commentary;
    const s = frame(pptx, c.headline, project, `Appendix | ${o.title}`); n++;
    const k4 = o.kpis.slice(0, 6);
    const bw = (W - 1.2 - 0.25 * 5) / 6;
    k4.forEach((k, i) => {
      const x = 0.6 + i * (bw + 0.25);
      s.addShape(pptx.ShapeType.rect, { x, y: 1.75, w: bw, h: 1.05, fill: { color: PALE }, line: { color: LINE, width: 0.75 } });
      s.addText(val(k.value, k.fmt, o), { x: x + 0.1, y: 1.8, w: bw - 0.2, h: 0.55, fontFace: FONT, fontSize: 18, bold: true, color: NAVY, margin: 0, fit: 'shrink' });
      s.addText(trunc(fullForm(k.label), 60), { x: x + 0.1, y: 2.35, w: bw - 0.2, h: 0.42, fontFace: FONT, fontSize: 9, color: SLATE, margin: 0, valign: 'top' });
    });
    const ch = o.charts[0];
    if (ch) addChartSpec(pptx, s, ch, { x: 0.6, y: 3.0, w: 6.4, h: 3.9 });
    s.addText([
      { text: 'Situation', options: { bold: true, color: NAVY, breakLine: true } },
      { text: trunc(c.situation, 240), options: { color: SLATE, breakLine: true } },
      { text: 'Resolution', options: { bold: true, color: NAVY, breakLine: true } },
      { text: trunc(c.resolution, 240), options: { color: SLATE } },
    ], { x: 7.3, y: 3.05, w: 5.43, h: 3.8, fontFace: FONT, fontSize: 12, valign: 'top', margin: 0, paraSpaceAfter: 6 });
    pageNo(s, n);
  }

  /* Last slide: method, assumptions and limits */
  {
    const s = frame(pptx, 'How these numbers were produced, what they assume and what they leave out', project, 'Method and limits'); n++;
    const fw = FRAMEWORKS.find((f) => f.id === (project.framework ?? 'IFRS'))!;
    const used = !!project.aiUsed || (project.policies ?? []).some((x) => x.source === 'ai');
    s.addText([
      { text: 'Method', options: { bold: true, color: NAVY, breakLine: true } },
      { text: `Every figure comes from fixed, pre-coded formulas in ${APP_NAME} ${APP_VERSION}. The same inputs always give the same results.`, options: { color: SLATE, breakLine: true } },
      { text: used ? 'An optional AI assistant helped read documents. Everything it proposed was confirmed by the user first, and it calculated nothing.' : 'No AI was used in preparing these numbers.', options: { color: SLATE, breakLine: true } },
      { text: `Reporting basis: ${fw.name}. Currency: ${project.currency}. Run fingerprint: ${fingerprint(project)}.`, options: { color: SLATE, breakLine: true } },
      { text: 'Inputs', options: { bold: true, color: NAVY, breakLine: true } },
      { text: 'Shipped defaults are examples. Every assumption is listed with its source in the Excel file, sheet "Assumptions & Drivers".', options: { color: SLATE, breakLine: true } },
      { text: 'Not advice', options: { bold: true, color: NAVY, breakLine: true } },
      { text: 'A planning model. Not audited, and not investment, tax or legal advice.', options: { color: SLATE } },
    ], { x: 0.6, y: 1.75, w: 5.6, h: 5.1, fontFace: FONT, fontSize: 12, valign: 'top', margin: 0, paraSpaceAfter: 6 });
    const rows: PptxGenJS.TableRow[] = [[{ text: 'Model', options: { bold: true, color: 'FFFFFF', fill: { color: NAVY }, fontSize: 10 } }, { text: 'Does not do', options: { bold: true, color: 'FFFFFF', fill: { color: NAVY }, fontSize: 10 } }]];
    results.slice(0, 8).forEach((o, i) => rows.push([
      { text: trunc(o.title, 30), options: { fontSize: 9, bold: true, color: NAVY, fill: { color: i % 2 ? 'FFFFFF' : PALE } } },
      { text: trunc(MODEL_NOTES[o.modelId].doesNot[0] ?? '', 150), options: { fontSize: 9, color: SLATE, fill: { color: i % 2 ? 'FFFFFF' : PALE } } },
    ]));
    s.addTable(rows, { x: 6.5, y: 1.75, w: W - 7.1, colW: [1.9, W - 7.1 - 1.9], border: { type: 'solid', color: LINE, pt: 0.5 }, valign: 'top' });
    pageNo(s, n);
  }
  return pptx;
}

export async function deckBuffer(project: ProjectState, results: ModelResult[], opts: PptxOptions = {}): Promise<ArrayBuffer> {
  const pptx = await buildDeck(project, results, opts);
  return (await pptx.write({ outputType: 'arraybuffer' })) as ArrayBuffer;
}

export async function downloadDeck(project: ProjectState, results: ModelResult[], opts: PptxOptions = {}): Promise<void> {
  const buf = await deckBuffer(project, results, opts);
  saveBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }), `${safeName(project.name)} - Consulting Deck.pptx`);
}
