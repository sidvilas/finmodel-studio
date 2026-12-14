import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, Database, Download, FileSpreadsheet, KeyRound, Layers, Loader2, Sparkles, Upload, X } from 'lucide-react';
import type { ModelId, ParsedWorkbook } from '../types/models';
import { ENGINES } from '../engines';
import { CASES } from '../utils/cases';
import { SAMPLES, parseSample, parseWorkbookFile, sampleToBlob } from '../utils/excelParser';
import { parsePrompt, llmEnabled } from '../utils/nlpEngine';
import type { LlmSettings } from '../types/models';
import { saveBlob } from '../utils/download';
import { ACCEPTED, applyReview, buildTemplate, readUploads, type ReviewItem } from '../utils/uploads';
import { LINE_ITEMS } from '../utils/excelParser';
import { fmtVal } from '../utils/format';

const EXAMPLES = [
  'Build a 5-year DCF and LBO model assuming 8% revenue growth, 60% debt at 7.5%, and 11x exit multiple, and prepare a board presentation',
  'Create a 13-week cash flow forecast with a revolver for a retailer with USD 120m annual sales',
  'Value an IPO of a SaaS company with 45m ARR growing 40%, peer group trading at 8x revenue',
  'Acquire a target with 120m EBITDA at 10x, funded with 4x new debt, 25m cost synergies and a 30m earn-out',
  'Cap table for a seed, Series A and Series B startup with a 400m exit and 1x liquidation preference',
  'Project finance model for a 200 MW solar plant, 70% debt at 6%, target DSCR 1.30x',
];

export interface StudioProps {
  wb: ParsedWorkbook | null;
  setWb: (w: ParsedWorkbook | null) => void;
  prompt: string;
  setPrompt: (s: string) => void;
  override: ModelId[] | null;
  setOverride: (m: ModelId[] | null) => void;
  llm: LlmSettings;
  openSettings: () => void;
  busy: boolean;
  error: string;
  onGenerate: () => void;
  onOpenCase: (id: string) => void;
}

const DECISION = ['allocator', 'buyLease', 'debtEquity', 'expandHold'];
const INDUSTRY = ['bank', 'insurance', 'oilGas', 'utility', 'retail', 'hospital', 'telecom', 'manufacturing', 'airline', 'pharma', 'fmcg', 'renewables'];

export function CommandStudio(p: StudioProps) {
  const { wb, setWb, prompt, setPrompt, override, setOverride } = p;
  const [drag, setDrag] = useState(false);
  const [menu, setMenu] = useState(false);
  const [caseMenu, setCaseMenu] = useState(false);
  const [fileErr, setFileErr] = useState('');
  const [parsing, setParsing] = useState(false);
  const [warns, setWarns] = useState<{ level: string; msg: string }[]>([]);
  const [review, setReview] = useState<ReviewItem[]>([]);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const fileRef = useRef<HTMLInputElement>(null);

  const nlp = useMemo(() => parsePrompt(prompt, wb), [prompt, wb]);
  const selected = override ?? nlp.models;

  const ingest = async (files: File[]) => {
    setFileErr(''); setParsing(true); setWarns([]); setReview([]); setChoices({});
    try {
      const r = await readUploads(files);
      setWarns(r.warnings);
      if (!r.wb) throw new Error(r.warnings.find((w) => w.level === 'error')?.msg ?? 'Nothing readable was found in the file.');
      setWb(r.wb); setReview(r.review);
      const loose = r.text.trim();
      if (loose && !prompt.trim()) setPrompt(loose.split('\n').slice(0, 12).join('\n'));
    } catch (e) {
      setFileErr(e instanceof Error ? e.message : 'The file could not be read.');
    } finally { setParsing(false); }
  };
  const choose = (it: ReviewItem, v: string) => {
    const next = { ...choices, [`${it.sheet}||${it.row}`]: v };
    if (v === 'keep') delete next[`${it.sheet}||${it.row}`];
    setChoices(next);
    if (wb) setWb(applyReview(wb, next));
  };
  const toggle = (id: ModelId) => {
    const cur = new Set(selected);
    if (cur.has(id)) cur.delete(id); else cur.add(id);
    setOverride(cur.size ? ENGINES.map((e) => e.id).filter((x) => cur.has(x)) : null);
  };
  const ent = { ...(wb?.entities ?? {}), ...nlp.entities };
  const entKeys = Object.keys(ent).filter((k) => !['cogsPct', 'netDebt', 'daPct', 'capexPct'].includes(k)).slice(0, 14);

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-10">
      <header className="mb-8 text-center">
        <div className="mx-auto mb-3 inline-flex items-center gap-2 rounded-full bg-navy-900 px-3 py-1 text-xs font-medium text-gold-400"><Layers size={14} /> {ENGINES.length} models across finance and industries | formula-driven Excel and deck | every assumption editable</div>
        <h1 className="text-3xl font-bold tracking-tight text-navy-900 sm:text-4xl">Financial models and executive decks in one step</h1>
        <p className="mx-auto mt-3 max-w-2xl text-slate-600">Upload files in almost any format, or describe what you need. You get a formula-driven Excel model with every number traced to its source, and a consulting deck. Every assumption is editable, and the tool states what it does not do.</p>
      </header>

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          <section className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold uppercase tracking-wider text-navy-900">1. Your data (optional)</h2>
              <div className="relative">
                <button className="btn-ghost !py-1.5 text-xs" onClick={() => setCaseMenu((m) => !m)}><Database size={14} /> Real cases <ChevronDown size={14} /></button>
                {caseMenu && (
                  <div className="absolute right-0 z-30 mt-9 max-h-96 w-96 overflow-auto rounded-lg border border-slate-200 bg-white shadow-xl" onMouseLeave={() => setCaseMenu(false)}>
                    {CASES.map((c) => (
                      <button key={c.id} className="block w-full border-b border-slate-100 px-3 py-2.5 text-left last:border-0 hover:bg-slate-50" onClick={() => { setCaseMenu(false); p.onOpenCase(c.id); }}>
                        <div className="flex items-center gap-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${c.tag === 'Real IPO' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{c.tag}</span><span className="text-sm font-semibold text-navy-900">{c.title}</span></div>
                        <div className="mt-0.5 text-xs text-slate-500">{c.blurb}</div>
                      </button>
                    ))}
                  </div>
                )}
                <button className="btn-ghost !py-1.5 text-xs" onClick={() => setMenu((m) => !m)}><Database size={14} /> Load Sample Data <ChevronDown size={14} /></button>
                {menu && (
                  <div className="absolute right-0 z-20 mt-1 w-80 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl" onMouseLeave={() => setMenu(false)}>
                    {SAMPLES.map((s) => (
                      <div key={s.id} className="border-b border-slate-100 last:border-0">
                        <button className="w-full px-3 py-2.5 text-left hover:bg-slate-50" onClick={() => { setWb(parseSample(s)); setPrompt(s.prompt); setOverride(null); setMenu(false); setFileErr(''); }}>
                          <div className="text-sm font-semibold text-navy-900">{s.name}</div>
                          <div className="text-xs text-slate-500">{s.description}</div>
                        </button>
                        <button className="flex w-full items-center gap-1 px-3 pb-2 text-left text-[11px] text-navy-700 hover:underline" onClick={() => saveBlob(sampleToBlob(s), s.fileName)}><Download size={12} /> Download this sample as .xlsx</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <button className="btn-ghost !py-1 text-xs" onClick={() => saveBlob(buildTemplate(), 'Input template.xlsx')}><Download size={13} /> Input template (exact read)</button>
              <span>Optional. Fill it in and every line is read exactly, with nothing to review.</span>
            </div>
            {!wb ? (
              <div
                onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => { e.preventDefault(); setDrag(false); const fs = Array.from(e.dataTransfer.files ?? []); if (fs.length) void ingest(fs); }}
                onClick={() => fileRef.current?.click()}
                role="button" tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileRef.current?.click(); }}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${drag ? 'border-gold-500 bg-amber-50' : 'border-slate-300 bg-slate-50 hover:border-navy-700'}`}
              >
                {parsing ? <Loader2 className="mb-2 animate-spin text-navy-800" size={32} /> : <Upload className="mb-2 text-navy-800" size={32} />}
                <div className="font-semibold text-navy-900">Drop your files here, or tap to choose</div>
                <div className="mt-1 text-sm text-slate-500">Excel, CSV, PDF, Word, text, HTML or JSON, one or several. Messy is fine: cover sheets, notes, odd layouts and number formats are handled, and anything unclear is shown for you to confirm. Scanned PDFs need text recognition first.</div>
                <input ref={fileRef} type="file" multiple accept={ACCEPTED} className="hidden" onChange={(e) => { const fs = Array.from(e.target.files ?? []); if (fs.length) void ingest(fs); e.target.value = ''; }} />
              </div>
            ) : (
              <div>
                <div className="mb-3 flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                  <span className="flex items-center gap-2 font-medium"><FileSpreadsheet size={16} /> {wb.fileName} <span className="text-emerald-700">({wb.sheets.length} sheet{wb.sheets.length === 1 ? '' : 's'})</span></span>
                  <button className="rounded p-1 hover:bg-emerald-100" aria-label="Remove file" onClick={() => { setWb(null); setOverride(null); setReview([]); setWarns([]); setChoices({}); }}><X size={16} /></button>
                </div>
                {wb.items.length > 0 && (
                  <div className="scroll-thin mb-3 max-h-56 overflow-auto rounded-lg border border-slate-200">
                    <table className="min-w-full text-sm">
                      <thead><tr><th className="th text-left">Detected line item</th><th className="th text-left">Sheet</th><th className="th text-right">Periods</th><th className="th text-right">Latest</th></tr></thead>
                      <tbody>
                        {wb.items.map((it, i) => (
                          <tr key={it.key} className={i % 2 ? 'bg-white' : 'bg-slate-50/60'}>
                            <td className="px-3 py-1.5 font-medium text-navy-900">{it.label}</td>
                            <td className="px-3 py-1.5 text-slate-500">{it.sheet}</td>
                            <td className="px-3 py-1.5 text-right text-slate-500">{it.periods.length > 1 ? `${it.periods[0]} to ${it.periods[it.periods.length - 1]}` : it.periods[0]}</td>
                            <td className="input-cell px-3 py-1.5 text-right tabular-nums">{fmtVal(it.values[it.values.length - 1], 'cur')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  {Object.entries(wb.datasets).map(([k, rows]) => <span key={k} className="chip border-navy-700/30 bg-navy-900/5 text-navy-900">{(rows ?? []).length} rows: {DATASET_LABEL[k] ?? k}</span>)}
                  {Object.keys(wb.datasets).length === 0 && wb.items.length === 0 && Object.keys(wb.entities).length === 0 && <span className="chip border-amber-300 bg-amber-50 text-amber-800">Nothing recognised yet</span>}
                </div>
                {warns.filter((w) => w.level !== 'error').map((w, i) => <div key={'u' + i} className="mt-2 flex items-start gap-2 text-xs text-slate-600"><AlertTriangle size={14} className="mt-0.5 shrink-0 text-slate-400" /> {w.msg}</div>)}
                {review.length > 0 && (
                  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
                    <div className="mb-1 text-xs font-bold uppercase tracking-wider text-amber-800">Please confirm {review.length} line{review.length === 1 ? '' : 's'}</div>
                    <div className="mb-2 text-xs text-amber-900">The pattern rules and the built-in classifier read these labels differently, or only the classifier recognised them. Nothing is guessed: choose how to read each.</div>
                    <div className="space-y-1.5">
                      {review.map((it) => {
                        const k = `${it.sheet}||${it.row}`; const guessLabel = LINE_ITEMS.find((d) => d.key === it.guess)?.label ?? it.guess; const ruleLabel = LINE_ITEMS.find((d) => d.key === it.rule)?.label;
                        return (
                          <div key={k} className="flex flex-wrap items-center gap-2 rounded bg-white px-2 py-1.5 text-xs">
                            <span className="min-w-0 flex-1 basis-48"><b>{it.label}</b> <span className="text-slate-400">row {it.row}</span><br />{it.kind === 'disagree' ? `Rules: ${ruleLabel}. Classifier: ${guessLabel} (${Math.round(it.p * 100)}%).` : `Not matched by rules. Classifier: ${guessLabel} (${Math.round(it.p * 100)}%).`}</span>
                            <select className="rounded border border-slate-300 px-1 py-1" value={choices[k] ?? 'keep'} onChange={(e) => choose(it, e.target.value)}>
                              <option value="keep">{it.kind === 'disagree' ? `Read as ${ruleLabel}` : 'Leave out'}</option>
                              <option value={it.guess}>Read as {guessLabel}</option>
                              {it.kind === 'disagree' && <option value="ignore">Leave out</option>}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                {wb.warnings.map((w, i) => <div key={i} className="mt-2 flex items-start gap-2 text-xs text-amber-800"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> {w}</div>)}
              </div>
            )}
            {fileErr && <div className="mt-2 flex items-center gap-2 text-sm text-red-700"><AlertTriangle size={16} /> {fileErr}</div>}
          </section>

          <section className="card p-5">
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-navy-900">2. Describe what you need</h2>
            <textarea
              value={prompt}
              onChange={(e) => { setPrompt(e.target.value); setOverride(null); }}
              rows={5}
              placeholder="e.g. Build a 5-year DCF and LBO model assuming 8% revenue growth, 60% debt at 7.5%, and 11x exit multiple, and prepare a board presentation"
              className="w-full resize-y rounded-lg border border-slate-300 px-3 py-2.5 text-[15px] outline-none focus:border-navy-700 focus:ring-1 focus:ring-navy-700"
            />
            <div className="mt-2 flex flex-wrap gap-2">
              {EXAMPLES.map((ex) => <button key={ex} className="chip border-slate-300 bg-white text-slate-600 hover:border-navy-700 hover:text-navy-900" onClick={() => { setPrompt(ex); setOverride(null); }}>{ex.length > 58 ? ex.slice(0, 56) + '...' : ex}</button>)}
            </div>
          </section>
        </div>

        <div className="space-y-5 lg:col-span-2">
          <section className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold uppercase tracking-wider text-navy-900">Models to build</h2>
              <button className="text-xs font-medium text-navy-700 hover:underline" onClick={() => setOverride(selected.length === ENGINES.length ? null : ENGINES.map((e) => e.id))}>{selected.length === ENGINES.length ? 'Back to auto' : `Select all ${ENGINES.length} (bundle)`}</button>
            </div>
            {[{ t: 'Decisions: should I buy, lease, expand, borrow or invest?', f: (id: string) => DECISION.includes(id) }, { t: 'Corporate finance and valuation', f: (id: string) => !INDUSTRY.includes(id) && !DECISION.includes(id) }, { t: 'Industry models', f: (id: string) => INDUSTRY.includes(id) }].map((g) => (
              <div key={g.t} className="mb-2">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{g.t}</div>
                <div className="flex flex-wrap gap-1.5">
                  {ENGINES.filter((e) => g.f(e.id)).map((e) => {
                    const on = selected.includes(e.id);
                    return <button key={e.id} title={e.description} onClick={() => toggle(e.id)} className={`chip transition ${on ? 'border-navy-900 bg-navy-900 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-navy-700'}`}>{e.short}</button>;
                  })}
                </div>
              </div>
            ))}
            <p className="mt-2 text-xs text-slate-500">{override ? 'Manual selection.' : 'Detected from your description. Tap to change.'}</p>
          </section>

          <section className="card p-5">
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-navy-900">Inputs found</h2>
            {entKeys.length === 0 ? <p className="text-sm text-slate-500">None yet. Models start from sensible defaults and every input stays editable afterwards.</p> : (
              <div className="flex flex-wrap gap-1.5">
                {entKeys.map((k) => <span key={k} className="chip border-slate-200 bg-slate-50 text-slate-700"><span className="text-slate-500">{k}</span> <b className="tabular-nums">{fmtEntity(k, ent[k])}</b></span>)}
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-600">
              {nlp.currency && <span className="chip border-gold-500/40 bg-amber-50 text-amber-900">Currency {nlp.currency}</span>}
              {nlp.scenario && <span className="chip border-gold-500/40 bg-amber-50 text-amber-900">Scenario {nlp.scenario}</span>}
              {nlp.wantsDeck && <span className="chip border-gold-500/40 bg-amber-50 text-amber-900">Deck requested</span>}
            </div>
          </section>

          <button className="btn-gold w-full !py-3 text-base" disabled={p.busy || (!prompt.trim() && !wb)} onClick={p.onGenerate}>
            {p.busy ? <Loader2 className="animate-spin" size={20} /> : <Sparkles size={20} />} {p.busy ? 'Building models...' : 'Generate model and deck'}
          </button>
          {p.error && <div className="flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-800"><AlertTriangle size={16} className="mt-0.5 shrink-0" /> {p.error}</div>}
          <button className="flex w-full items-center justify-center gap-2 text-xs text-slate-500 hover:text-navy-900" onClick={p.openSettings}>
            <KeyRound size={14} /> {llmEnabled(p.llm) ? `AI enhancer on (${p.llm.provider === 'anthropic' ? 'Claude' : 'Gemini'})` : 'Optional: add your own Claude or Gemini key'}
          </button>
        </div>
      </div>
    </div>
  );
}

const DATASET_LABEL: Record<string, string> = { peers: 'peer multiples', deals: 'precedent deals', unitmix: 'rent roll / unit mix', chain: 'option strikes', divisions: 'divisions', entities: 'regional entities' };
const PCT_KEYS = new Set(['growth', 'ebitdaMargin', 'grossMargin', 'debtPct', 'interestRate', 'taxRate', 'wacc', 'terminalGrowth', 'capRate', 'occupancy', 'churn', 'vol', 'riskFree', 'capacityFactor', 'premium']);
function fmtEntity(k: string, v: number): string {
  if (PCT_KEYS.has(k)) return `${(v * 100).toFixed(1)}%`;
  if (/multiple/i.test(k) || k === 'dscr') return `${v.toFixed(1)}x`;
  return fmtVal(v, Math.abs(v) >= 100 ? 'int' : 'num2');
}
