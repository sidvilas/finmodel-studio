import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import type { Cell, RawGrid, Warning } from './types';

export const MAX_BYTES = 30 * 1024 * 1024;
const MAX_ROWS = 6000;
const MAX_COLS = 80;
const MAX_PDF_PAGES = 80;

export interface PdfLib {
  getDocument: (src: Record<string, unknown>) => { promise: Promise<PdfDoc> };
}
interface PdfDoc { numPages: number; getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: PdfItem[] }> }> }
export interface PdfItem { str: string; transform: number[]; width: number; height: number }

export interface ReadResult { grids: RawGrid[]; warnings: Warning[] }

const clean = (s: string): string => s.replace(/[ ​﻿]/g, ' ').replace(/\s+/g, ' ').trim();

// ---------- text decoding and delimited text ----------
export function decodeText(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, ''); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}

function splitLine(line: string, d: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"' && cur === '') q = true;
    else if (c === d) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

function detectDelimiter(lines: string[]): string {
  const sample = lines.filter((l) => l.trim()).slice(0, 40);
  let best = ',', bestScore = -1;
  for (const d of [',', ';', '\t', '|']) {
    const counts = sample.map((l) => splitLine(l, d).length);
    const multi = counts.filter((c) => c > 1);
    if (!multi.length) continue;
    const mode = counts.sort((a, b) => a - b)[Math.floor(counts.length / 2)];
    const consistent = multi.filter((c) => Math.abs(c - mode) <= 1).length;
    const score = consistent * Math.min(mode, 6) + (d === '\t' ? 2 : 0);
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

export function looksTabular(rows: Cell[][]): boolean {
  const counts = rows.map((r) => r.filter((c) => c !== null).length).filter((n) => n >= 2);
  if (counts.length < 2) return false;
  const freq = new Map<number, number>();
  counts.forEach((n) => freq.set(n, (freq.get(n) ?? 0) + 1));
  return Math.max(...freq.values()) >= 2;
}

export function parseDelimited(text: string): Cell[][] {
  // join physical lines that sit inside quotes
  const raw = text.replace(/\r\n?/g, '\n').split('\n');
  const lines: string[] = [];
  let buf = '';
  for (const l of raw) {
    buf = buf ? buf + '\n' + l : l;
    if (((buf.match(/"/g) ?? []).length % 2) === 0) { lines.push(buf); buf = ''; }
  }
  if (buf) lines.push(buf);
  const d = detectDelimiter(lines);
  return lines.slice(0, MAX_ROWS).map((l) => splitLine(l, d).slice(0, MAX_COLS).map((c) => { const t = clean(c); return t === '' ? null : t; }));
}

const gridOf = (source: string, kind: RawGrid['kind'], label: string, rows: Cell[][], extra: Partial<RawGrid> = {}): RawGrid => ({ source, kind, label, rows, ...extra });

// ---------- Excel and friends ----------
function sheetToGrid(ws: XLSX.WorkSheet, source: string, label: string): RawGrid | null {
  const ref = ws['!ref'];
  if (!ref) return null;
  const rg = XLSX.utils.decode_range(ref);
  const R = Math.min(rg.e.r, MAX_ROWS - 1), C = Math.min(rg.e.c, MAX_COLS - 1);
  const hiddenR = new Set<number>(), hiddenC = new Set<number>();
  (ws['!rows'] ?? []).forEach((r, i) => { if (r?.hidden) hiddenR.add(i); });
  (ws['!cols'] ?? []).forEach((c, i) => { if (c?.hidden) hiddenC.add(i); });
  let errors = 0;
  const rows: Cell[][] = [];
  for (let r = 0; r <= R; r++) {
    const row: Cell[] = new Array(C + 1).fill(null);
    if (!hiddenR.has(r)) {
      for (let c = 0; c <= C; c++) {
        if (hiddenC.has(c)) continue;
        const cell = ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
        if (!cell) continue;
        if (cell.t === 'e') { errors++; continue; }
        if (cell.t === 'n' && typeof cell.v === 'number') row[c] = cell.v;
        else if (cell.t === 'b') row[c] = cell.v ? 'TRUE' : 'FALSE';
        else if (cell.t === 'd') row[c] = cell.v instanceof Date ? cell.v.toISOString().slice(0, 10) : String(cell.v);
        else if (cell.v !== undefined && cell.v !== null) { const t = clean(String(cell.v)); row[c] = t === '' ? null : t; }
        else if (cell.w) { const t = clean(cell.w); row[c] = t === '' ? null : t; }
      }
    }
    rows.push(row);
  }
  // merged cells: copy the top-left value across the block so headers and group labels line up
  for (const m of ws['!merges'] ?? []) {
    if (m.s.r > R || m.s.c > C) continue;
    const v = rows[m.s.r]?.[m.s.c];
    if (v === null || v === undefined) continue;
    const spansRows = m.e.r > m.s.r, spansCols = m.e.c > m.s.c;
    for (let r = m.s.r; r <= Math.min(m.e.r, R); r++) for (let c = m.s.c; c <= Math.min(m.e.c, C); c++) {
      if (r === m.s.r && c === m.s.c) continue;
      if (rows[r][c] !== null || hiddenR.has(r) || hiddenC.has(c)) continue;
      // numbers in a merged block are not repeated (that would double count)
      if (typeof v === 'number' && (spansRows || spansCols)) continue;
      rows[r][c] = v;
    }
  }
  while (rows.length && rows[rows.length - 1].every((x) => x === null)) rows.pop();
  if (!rows.length) return null;
  return gridOf(source, 'sheet', label, rows, { hiddenRows: hiddenR.size, errorCells: errors });
}

function readWorkbook(wb: XLSX.WorkBook, source: string): ReadResult {
  const grids: RawGrid[] = [];
  const warnings: Warning[] = [];
  const meta = wb.Workbook?.Sheets ?? [];
  wb.SheetNames.forEach((sn, i) => {
    if (meta[i]?.Hidden) { warnings.push({ level: 'info', msg: `Skipped hidden sheet "${sn}".` }); return; }
    const g = sheetToGrid(wb.Sheets[sn], source, sn);
    if (g) {
      grids.push(g);
      if (g.hiddenRows) warnings.push({ level: 'info', msg: `Sheet "${sn}": ${g.hiddenRows} hidden rows were ignored.` });
      if (g.errorCells) warnings.push({ level: 'warn', msg: `Sheet "${sn}": ${g.errorCells} cells hold formula errors (#REF!, #N/A and similar) and were treated as blank.` });
    }
  });
  return { grids, warnings };
}

// ---------- Word ----------
const unXml = (s: string): string => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const cellText = (xml: string): string => clean(unXml(xml.replace(/<\/w:p>/g, ' ').replace(/<w:tab\/>/g, ' ').replace(/<w:br\/>/g, ' ').replace(/<[^>]+>/g, '')));

export async function readDocx(zip: JSZip, source: string): Promise<ReadResult> {
  const f = zip.file('word/document.xml');
  if (!f) return { grids: [], warnings: [{ level: 'error', msg: 'This Word file has no readable body.' }] };
  const xml = await f.async('string');
  const grids: RawGrid[] = [];
  const tbls = xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) ?? [];
  tbls.forEach((t, ti) => {
    const rows: Cell[][] = [];
    for (const tr of t.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) ?? []) {
      const row: Cell[] = [];
      for (const tc of tr.match(/<w:tc>[\s\S]*?<\/w:tc>/g) ?? []) {
        const span = Number(/<w:gridSpan w:val="(\d+)"/.exec(tc)?.[1] ?? 1);
        const tx = cellText(tc);
        row.push(tx === '' ? null : tx);
        for (let k = 1; k < span; k++) row.push(null);
      }
      rows.push(row);
    }
    if (rows.length) grids.push(gridOf(source, 'docx', `table ${ti + 1}`, rows));
  });
  const outside = xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, ' ');
  const texts = (outside.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? []).map(cellText).filter(Boolean);
  if (texts.length) grids.push(gridOf(source, 'text', 'body text', texts.map((t) => [t]), { texts }));
  return { grids, warnings: grids.length ? [] : [{ level: 'error', msg: 'No tables or text found in this Word file.' }] };
}

// ---------- JSON ----------
function readJson(text: string, source: string): ReadResult {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return { grids: [], warnings: [{ level: 'error', msg: 'That JSON file could not be parsed.' }] }; }
  const rows: Cell[][] = [];
  const asCell = (v: unknown): Cell => (typeof v === 'number' ? v : v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v) : clean(String(v)));
  const arr = Array.isArray(data) ? data : (data && typeof data === 'object' ? Object.values(data as Record<string, unknown>).find(Array.isArray) : null);
  if (Array.isArray(arr) && arr.length && typeof arr[0] === 'object') {
    const keys = Array.from(new Set(arr.flatMap((o) => Object.keys(o as object)))).slice(0, MAX_COLS);
    rows.push(keys);
    for (const o of arr.slice(0, MAX_ROWS)) rows.push(keys.map((k) => asCell((o as Record<string, unknown>)[k])));
  } else if (data && typeof data === 'object') {
    const walk = (o: Record<string, unknown>, depth: number) => {
      for (const [k, v] of Object.entries(o)) {
        if (Array.isArray(v) && v.length && v.every((x) => typeof x === 'number' || typeof x === 'string')) rows.push([/^(periods?|years?|columns?)$/i.test(k) ? '' : k, ...v.map(asCell)]);
        else if (v && typeof v === 'object' && !Array.isArray(v) && depth < 3) walk(v as Record<string, unknown>, depth + 1);
        else rows.push([k, asCell(v)]);
      }
    };
    walk(data as Record<string, unknown>, 0);
  }
  return rows.length ? { grids: [gridOf(source, 'json', 'json', rows)], warnings: [] } : { grids: [], warnings: [{ level: 'error', msg: 'Nothing tabular in that JSON file.' }] };
}

// ---------- PDF ----------
interface PCell { x0: number; x1: number; text: string }

/** Pure function: positioned text items from one page -> rows of aligned cells. */
export function pdfItemsToRows(items: PdfItem[]): Cell[][] {
  const its = items
    .filter((i) => i.str !== undefined)
    .map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: Math.abs(i.height || i.transform[3] || 10) }));
  if (!its.some((i) => i.str.trim())) return [];
  const heights = its.filter((i) => i.str.trim()).map((i) => i.h).sort((a, b) => a - b);
  const medH = heights[Math.floor(heights.length / 2)] || 10;
  const tol = Math.max(2, medH * 0.45);
  its.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: { y: number; items: typeof its }[] = [];
  for (const it of its) {
    const ln = lines.find((l) => Math.abs(l.y - it.y) <= tol);
    if (ln) { ln.items.push(it); ln.y = (ln.y * (ln.items.length - 1) + it.y) / ln.items.length; } else lines.push({ y: it.y, items: [it] });
  }
  lines.sort((a, b) => b.y - a.y);
  const rows: { y: number; cells: PCell[] }[] = lines.map((l) => {
    const sorted = l.items.sort((a, b) => a.x - b.x);
    const cells: PCell[] = [];
    let last: PCell | null = null, lastCharW = medH * 0.5;
    for (const it of sorted) {
      if (!it.str.trim()) continue;
      const charW = it.str.length ? it.w / it.str.length : lastCharW;
      const gap = last ? it.x - last.x1 : 0;
      const numLike = (x: string): boolean => /^[\d.,%()*+-]+$/.test(x);
      if (last && gap <= Math.max(1.2, 0.9 * lastCharW) && !(numLike(it.str.trim()) && numLike(last.text.slice(-6).trim().split(' ').pop() ?? '') && gap > 0.2 * lastCharW)) {
        last.text += (gap > 0.6 * lastCharW ? ' ' : '') + it.str.trim();
        last.x1 = it.x + it.w;
      } else {
        last = { x0: it.x, x1: it.x + it.w, text: it.str.trim() };
        cells.push(last);
      }
      lastCharW = charW > 0 ? charW : lastCharW;
    }
    return { y: l.y, cells };
  }).filter((r) => r.cells.length);
  // vertical gutters between columns, found from rows that have at least two cells
  const tableRows = rows.filter((r) => r.cells.length >= 2);
  let colRanges: [number, number][] = [];
  if (tableRows.length >= 2) {
    const xmin = Math.floor(Math.min(...tableRows.flatMap((r) => r.cells.map((c) => c.x0))));
    const xmax = Math.ceil(Math.max(...tableRows.flatMap((r) => r.cells.map((c) => c.x1))));
    const cover = new Array(Math.max(1, xmax - xmin + 1)).fill(0);
    for (const r of tableRows) {
      const seen = new Set<number>();
      for (const c of r.cells) for (let x = Math.floor(c.x0) - xmin; x <= Math.ceil(c.x1) - xmin; x++) seen.add(x);
      seen.forEach((x) => { if (x >= 0 && x < cover.length) cover[x]++; });
    }
    const thr = Math.floor(0.06 * tableRows.length);
    let start = -1;
    for (let x = 0; x <= cover.length; x++) {
      const isGut = x === cover.length || cover[x] <= thr;
      if (!isGut && start < 0) start = x;
      if (isGut && start >= 0) { colRanges.push([start + xmin, x - 1 + xmin]); start = -1; }
    }
    // gutters narrower than 3pt are not column breaks
    const merged: [number, number][] = [];
    for (const rg of colRanges) {
      const prev = merged[merged.length - 1];
      if (prev && rg[0] - prev[1] < 4) prev[1] = rg[1]; else merged.push([rg[0], rg[1]]);
    }
    colRanges = merged;
  }
  const medGap = (() => {
    const gaps: number[] = [];
    for (let i = 1; i < rows.length; i++) gaps.push(rows[i - 1].y - rows[i].y);
    gaps.sort((a, b) => a - b);
    return gaps[Math.floor(gaps.length / 2)] || medH * 1.3;
  })();
  const out: Cell[][] = [];
  rows.forEach((r, i) => {
    if (i > 0 && rows[i - 1].y - r.y > medGap * 2.2) out.push([]);
    if (r.cells.length < 2 || colRanges.length < 2) {
      if (r.cells.length >= 2 && colRanges.length < 2) out.push(r.cells.map((c) => c.text));
      else out.push([r.cells.map((c) => c.text).join(' ')]);
      return;
    }
    const row: Cell[] = new Array(colRanges.length).fill(null);
    for (const c of r.cells) {
      const mid = (c.x0 + c.x1) / 2;
      let k = colRanges.findIndex(([a, b]) => mid >= a - 2 && mid <= b + 2);
      if (k < 0) k = colRanges.reduce((bi, rg, j) => (Math.abs((rg[0] + rg[1]) / 2 - mid) < Math.abs((colRanges[bi][0] + colRanges[bi][1]) / 2 - mid) ? j : bi), 0);
      row[k] = row[k] === null ? c.text : row[k] + ' ' + c.text;
    }
    out.push(row);
  });
  return out;
}

export async function readPdf(bytes: Uint8Array, source: string, lib: PdfLib): Promise<ReadResult> {
  const warnings: Warning[] = [];
  let doc: PdfDoc;
  try { doc = await lib.getDocument({ data: bytes.slice(), useWorkerFetch: false, isEvalSupported: false, disableFontFace: true, verbosity: 0 }).promise; }
  catch (e) {
    const m = String((e as Error)?.message ?? e);
    return { grids: [], warnings: [{ level: 'error', msg: /password/i.test(m) ? 'This PDF is password protected. Remove the password and try again.' : 'This PDF could not be opened.' }] };
  }
  const all: Cell[][] = [];
  let chars = 0;
  const pages = Math.min(doc.numPages, MAX_PDF_PAGES);
  for (let p = 1; p <= pages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const rows = pdfItemsToRows(tc.items as PdfItem[]);
    chars += rows.flat().filter((c) => typeof c === 'string').join('').length;
    if (all.length && rows.length) all.push([]);
    all.push(...rows);
  }
  if (doc.numPages > MAX_PDF_PAGES) warnings.push({ level: 'warn', msg: `Only the first ${MAX_PDF_PAGES} pages of the PDF were read.` });
  if (chars < 20) return { grids: [], warnings: [{ level: 'error', msg: 'This PDF has no selectable text. It looks like a scan or an image. Run OCR on it first (for example in Acrobat or a phone scanner app), or paste the table into the box.' }] };
  warnings.push({ level: 'info', msg: 'Tables in PDFs are rebuilt from text positions. Check the numbers below against the document.' });
  return { grids: [gridOf(source, 'pdf', `${pages} page${pages > 1 ? 's' : ''}`, all)], warnings };
}

// ---------- entry points ----------
const hasMagic = (b: Uint8Array, s: string): boolean => s.split('').every((c, i) => b[i] === c.charCodeAt(0));

export async function readBytes(name: string, bytes: Uint8Array, loadPdf?: () => Promise<PdfLib>): Promise<ReadResult> {
  if (bytes.length === 0) return { grids: [], warnings: [{ level: 'error', msg: `${name} is empty.` }] };
  if (bytes.length > MAX_BYTES) return { grids: [], warnings: [{ level: 'error', msg: `${name} is larger than 30 MB. Save only the sheet you need and try again.` }] };
  if (hasMagic(bytes, '%PDF')) {
    if (!loadPdf) return { grids: [], warnings: [{ level: 'error', msg: 'PDF reading is not available here.' }] };
    return readPdf(bytes, name, await loadPdf());
  }
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    let zip: JSZip;
    try { zip = await JSZip.loadAsync(bytes); } catch { return { grids: [], warnings: [{ level: 'error', msg: `${name} looks damaged and could not be opened.` }] }; }
    if (zip.file('word/document.xml')) return readDocx(zip, name);
    if (zip.file('ppt/presentation.xml')) return { grids: [], warnings: [{ level: 'error', msg: 'PowerPoint files are not read. Paste the table into the box or save it as a PDF.' }] };
    try { return readWorkbook(XLSX.read(bytes, { type: 'array', cellDates: true }), name); }
    catch (e) { return { grids: [], warnings: [{ level: 'error', msg: /password|encrypt/i.test(String(e)) ? `${name} is password protected. Remove the password and try again.` : `${name} could not be read as a spreadsheet.` }] }; }
  }
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) {
    try { return readWorkbook(XLSX.read(bytes, { type: 'array', cellDates: true }), name); }
    catch (e) { return { grids: [], warnings: [{ level: 'error', msg: /password|encrypt/i.test(String(e)) ? `${name} is password protected. Remove the password and try again.` : `${name} could not be read.` }] }; }
  }
  const text = decodeText(bytes);
  const head = text.trimStart().slice(0, 200).toLowerCase();
  if (head.startsWith('{') || head.startsWith('[')) return readJson(text, name);
  if (head.startsWith('<')) {
    try { return readWorkbook(XLSX.read(text, { type: 'string' }), name); } catch { /* fall through to text */ }
  }
  let rows = parseDelimited(text);
  if (!rows.some((r) => r.some((c) => c !== null))) return { grids: [], warnings: [{ level: 'error', msg: `${name} has no readable content.` }] };
  if (!looksTabular(rows)) rows = text.split(/\r?\n/).map(clean).filter(Boolean).map((l) => [l]);
  return { grids: [gridOf(name, 'csv', 'text', rows, { texts: rows.filter((r) => r.filter((c) => c !== null).length === 1).map((r) => String(r.find((c) => c !== null))) })], warnings: [] };
}

export async function readFiles(files: File[], loadPdf?: () => Promise<PdfLib>): Promise<ReadResult> {
  const out: ReadResult = { grids: [], warnings: [] };
  for (const f of files) {
    try {
      const r = await readBytes(f.name, new Uint8Array(await f.arrayBuffer()), loadPdf);
      out.grids.push(...r.grids);
      out.warnings.push(...r.warnings);
    } catch (e) {
      out.warnings.push({ level: 'error', msg: `${f.name} could not be read (${String((e as Error)?.message ?? e).slice(0, 80)}).` });
    }
  }
  return out;
}

export function readPasted(text: string): ReadResult {
  const rows = parseDelimited(text);
  const multi = looksTabular(rows);
  return { grids: [gridOf('pasted text', multi ? 'csv' : 'text', 'pasted', multi ? rows : text.split(/\n/).map((l) => [clean(l)]), { texts: multi ? rows.filter((r) => r.filter((c) => c !== null).length === 1).map((r) => String(r.find((c) => c !== null))) : text.split(/\n/).map(clean).filter(Boolean) })], warnings: [] };
}

export async function loadPdfLib(): Promise<PdfLib> {
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const worker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url');
  (lib as unknown as { GlobalWorkerOptions: { workerSrc: string } }).GlobalWorkerOptions.workerSrc = (worker as { default: string }).default;
  return lib as unknown as PdfLib;
}
