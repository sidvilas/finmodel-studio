import type {
  Commentary, CurrencyCode, DatasetRow, Entities, LlmSettings, ModelId, ModelResult, NlpResult, ParsedWorkbook, ProjectState, ScenarioKey,
} from '../types/models';
import { ENGINES, ENGINE_MAP, defaultModelState } from '../engines';

/* ------------------------------------------------------------------ */
/* Layer 1 - deterministic, keyless parser                             */
/* ------------------------------------------------------------------ */

type Kind = 'pct' | 'money' | 'num' | 'mult' | 'years';
interface EntitySpec { entity: string; kind: Kind; kw: RegExp; kUnit?: boolean }

const SPECS: EntitySpec[] = [
  { entity: 'growth', kind: 'pct', kw: /(revenue|sales|top[- ]?line|rent|arr)?\s*growth|growing|cagr/gi },
  { entity: 'ebitdaMargin', kind: 'pct', kw: /ebitda margins?/gi },
  { entity: 'grossMargin', kind: 'pct', kw: /gross margins?/gi },
  { entity: 'debtPct', kind: 'pct', kw: /(debt|leverage|loan[- ]to[- ](cost|value)|ltc|ltv|gearing)(?! at)/gi },
  { entity: 'interestRate', kind: 'pct', kw: /interest( rate)?|cost of debt|coupon|borrowing rate|\bat\b(?=\s*\d+(\.\d+)?\s*%)/gi },
  { entity: 'taxRate', kind: 'pct', kw: /tax( rate)?/gi },
  { entity: 'capital', kind: 'money', kw: /costing|\bcosts\b|\braise\b|\braising\b|funding need|to invest|\binvest(?:ing|ment)?\b|\bbudget\b|\bcorpus\b|capital (?:of|available)|funds? (?:of|available)|lump ?sum/gi },
  { entity: 'wacc', kind: 'pct', kw: /wacc|discount rate|cost of capital/gi },
  { entity: 'terminalGrowth', kind: 'pct', kw: /terminal growth|perpetual(ity)? growth|long[- ]term growth/gi },
  { entity: 'capRate', kind: 'pct', kw: /cap(italisation|italization)? rate|exit yield/gi },
  { entity: 'occupancy', kind: 'pct', kw: /occupancy|utili[sz]ation/gi },
  { entity: 'churn', kind: 'pct', kw: /churn/gi },
  { entity: 'vol', kind: 'pct', kw: /volatility|\bvol\b/gi },
  { entity: 'riskFree', kind: 'pct', kw: /risk[- ]free/gi },
  { entity: 'capacityFactor', kind: 'pct', kw: /capacity factor/gi },
  { entity: 'premium', kind: 'pct', kw: /(control |takeover |offer )?premium/gi },
  { entity: 'synergies', kind: 'money', kw: /synerg(y|ies)/gi },
  { entity: 'exitMultiple', kind: 'mult', kw: /exit( ev\/ebitda)? multiple|exit at|exit multiple/gi },
  { entity: 'entryMultiple', kind: 'mult', kw: /entry( ev\/ebitda)? multiple|entry at|purchase multiple|buy(ing)? at/gi },
  { entity: 'peerMultiple', kind: 'mult', kw: /peer multiple|trading multiple/gi },
  { entity: 'dscr', kind: 'mult', kw: /dscr/gi },
  { entity: 'beta', kind: 'num', kw: /\bbeta\b/gi },
  { entity: 'revenue', kind: 'money', kw: /revenues?|sales|turnover|top[- ]?line|arr\b/gi },
  { entity: 'ebitda', kind: 'money', kw: /ebitda(?! margin)/gi },
  { entity: 'cash', kind: 'money', kw: /cash( balance| on hand)?/gi },
  { entity: 'netDebt', kind: 'money', kw: /net debt/gi },
  { entity: 'purchasePrice', kind: 'money', kw: /purchase price|acquisition price|deal value|paying|acquire for|price tag/gi },
  { entity: 'landCost', kind: 'money', kw: /land( cost| price)?/gi },
  { entity: 'cac', kind: 'num', kw: /\bcac\b|customer acquisition cost/gi, kUnit: true },
  { entity: 'arpa', kind: 'num', kw: /arpa|arpu|revenue per (account|customer)/gi, kUnit: true },
  { entity: 'spot', kind: 'num', kw: /spot( price)?|underlying|current (share )?price|409a/gi },
  { entity: 'strike', kind: 'num', kw: /strike( price)?|exercise price/gi },
  { entity: 'maturity', kind: 'years', kw: /maturity|expiry|expires?|tenor|time to expiry/gi },
  { entity: 'holdYears', kind: 'years', kw: /hold(ing)?( period)?|exit in|exit after/gi },
  { entity: 'gfa', kind: 'num', kw: /\bgfa\b|gross floor area|built[- ]up area/gi },
  { entity: 'rentPsf', kind: 'num', kw: /rent (per|\/) ?(sq ?ft|sqft|psf)|\bpsf\b/gi },
  { entity: 'mw', kind: 'num', kw: /\bmw\b|megawatts?/gi },
  { entity: 'tariff', kind: 'num', kw: /tariff|ppa (price|rate)/gi },
  { entity: 'shares', kind: 'num', kw: /shares( outstanding)?/gi },
  { entity: 'sharePrice', kind: 'num', kw: /share price|price per share/gi },
];

const SCALE: Record<string, number> = {
  k: 0.001, thousand: 0.001, m: 1, mn: 1, mm: 1, mil: 1, million: 1, millions: 1,
  b: 1000, bn: 1000, bil: 1000, billion: 1000, billions: 1000, cr: 10, crore: 10, crores: 10, lakh: 0.1, lakhs: 0.1, lac: 0.1,
};
const CCY: [RegExp, CurrencyCode][] = [
  [/\baed\b|dirhams?|د\.إ/i, 'AED'], [/\binr\b|rupees?|₹|\brs\.?\s?\d|\bcr(ore)?s?\b|lakh/i, 'INR'],
  [/\busd\b|\$|us dollars?|dollars?/i, 'USD'], [/\beur\b|€|euros?/i, 'EUR'], [/\bgbp\b|£|pounds? sterling|sterling/i, 'GBP'],
];

interface Num { value: number; raw: string; start: number; end: number; pct: boolean; mult: boolean; scale?: number; years: boolean }
const NUM_RE = /(?:aed|usd|inr|eur|gbp|rs\.?|[$€£₹])?\s?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s?(%|x\b|×|percent\b|pct\b|-?\s?years?\b|-?\s?yrs?\b|-?\s?months?\b|(?:thousand|millions?|billions?|crores?|lakhs?|lac|mn|mm|bn|bil|mil|cr|k|m|b)\b)?/gi;

function findNumbers(text: string): Num[] {
  const out: Num[] = [];
  for (const m of text.matchAll(NUM_RE)) {
    const raw = m[1].replace(/,/g, '');
    let value = parseFloat(raw);
    if (!Number.isFinite(value)) continue;
    const suf = (m[2] || '').toLowerCase();
    const pct = suf === '%' || suf === 'percent' || suf === 'pct';
    const mult = suf === 'x' || suf === '×';
    const sufc = suf.replace(/^-?\s?/, '');
    const years = /^(years?|yrs?)$/.test(sufc);
    const months = /^months?$/.test(sufc);
    if (months) value /= 12;
    const scale = SCALE[suf];
    const start = (m.index ?? 0) + (m[0].length - m[0].trimStart().length);
    out.push({ value, raw, start, end: (m.index ?? 0) + m[0].length, pct, mult, scale, years: years || months });
  }
  return out;
}

function detectCurrency(text: string): CurrencyCode | undefined {
  for (const [re, c] of CCY) if (re.test(text)) return c;
  return undefined;
}

function convert(spec: EntitySpec, n: Num): number | null {
  switch (spec.kind) {
    case 'pct':
      if (n.pct) return n.value / 100;
      if (n.mult || n.years || n.scale !== undefined) return null;
      return n.value <= 1 ? n.value : n.value <= 100 ? n.value / 100 : null;
    case 'mult':
      if (n.pct || n.years) return null;
      return n.value;
    case 'years':
      if (n.pct || n.mult) return null;
      return n.value;
    case 'money':
      if (n.pct || n.mult || n.years) return null;
      return n.value * (n.scale ?? 1); // plain numbers are taken as millions
    default:
      if (n.pct || n.mult || n.years) return null;
      if (spec.kUnit) return n.scale === undefined || n.scale === 0.001 ? n.value : n.value * n.scale * 1000;
      return n.scale !== undefined ? n.value * n.scale : n.value;
  }
}

function extractEntities(text: string, notes: string[]): Entities {
  const ent: Entities = {};
  const used = new Set<number>();
  // special: "60% debt at 7.5%"
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s?%\s*(?:debt|leverage|loan|borrowing|gearing)(?:\s*(?:funding|financing))?\s*(?:at|@|costing|priced at)\s*(\d+(?:\.\d+)?)\s?%/gi)) {
    ent.debtPct = parseFloat(m[1]) / 100; ent.interestRate = parseFloat(m[2]) / 100;
    const base = m.index ?? 0;
    const nums = findNumbers(text);
    nums.forEach((n, i) => { if (n.start >= base && n.end <= base + m[0].length) used.add(i); });
  }
  const nums = findNumbers(text);
  const cands: { spec: EntitySpec; ni: number; dist: number; val: number }[] = [];
  for (const spec of SPECS) {
    for (const k of text.matchAll(new RegExp(spec.kw.source, spec.kw.flags.includes('g') ? spec.kw.flags : spec.kw.flags + 'g'))) {
      const ks = k.index ?? 0, ke = ks + k[0].length;
      nums.forEach((n, ni) => {
        if (used.has(ni) && ent[spec.entity] === undefined) { /* may still be skipped below */ }
        const after = n.start >= ke;
        const dist = after ? n.start - ke : ks - n.end;
        if (dist < 0 || dist > 38) return;
        const between = after ? text.slice(ke, n.start) : text.slice(n.end, ks);
        if (/[.;]/.test(between.replace(/\d\.\d/g, ''))) return; // do not cross sentences
        if (/\band\b.*\b(?:and|,)/i.test(between) && dist > 22) return;
        const val = convert(spec, n);
        if (val === null) return;
        // tie-breaker: numbers right after the keyword win over numbers before it
        let d = dist - Math.min(k[0].length, 12) * 0.1;
        if (!after) d += /^\s*$/.test(between) && (spec.kind === 'pct' || spec.kind === 'mult') ? -15 : 6;
        else if (/[,;]|\band\b/i.test(between)) d += 8;
        cands.push({ spec, ni, dist: d, val });
      });
    }
  }
  cands.sort((a, b) => a.dist - b.dist);
  const usedNums = new Set(used);
  for (const c of cands) {
    if (ent[c.spec.entity] !== undefined || usedNums.has(c.ni)) continue;
    ent[c.spec.entity] = c.val;
    usedNums.add(c.ni);
  }
  // derived values
  if (ent.ebitda === undefined && ent.revenue !== undefined && ent.ebitdaMargin !== undefined) {
    ent.ebitda = ent.revenue * ent.ebitdaMargin;
    notes.push('EBITDA derived as revenue x EBITDA margin.');
  }
  if (ent.debt === undefined && ent.netDebt !== undefined) ent.debt = Math.max(0, ent.netDebt);
  return ent;
}

const BUNDLE_RE = /\ball (15 |fifteen )?models|full (model )?suite|every model|multi[- ]model|model bundle|bundle|complete (financial )?package|entire suite/i;
const DECK_RE = /deck|presentation|board pack|board meeting|slides|pptx|powerpoint|investor|boardroom|consulting/i;

function scenarioFrom(text: string): ScenarioKey | undefined {
  if (/\b(bear|downside|pessimistic|stress)( case)?\b/i.test(text) && !/\b(bull|upside)\b/i.test(text)) return 'bear';
  if (/\b(bull|upside|optimistic)( case)?\b/i.test(text) && !/\b(bear|downside)\b/i.test(text)) return 'bull';
  return undefined;
}

export function classifyIntent(text: string, wb?: ParsedWorkbook | null): { models: ModelId[]; bundle: boolean; scores: Record<string, number> } {
  const scores: Record<string, number> = {};
  const lower = text.toLowerCase();
  for (const e of ENGINES) {
    let s = 0;
    for (const [re, w] of e.keywords) {
      const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
      const hits = (lower.match(g) || []).length;
      s += w * Math.min(hits, 3);
    }
    scores[e.id] = s;
  }
  const ds = wb?.datasets ?? {};
  if (ds.peers) scores.tradingComps = (scores.tradingComps || 0) + 2;
  if (ds.deals) scores.precedents = (scores.precedents || 0) + 2;
  if (ds.unitmix) scores.realEstate = (scores.realEstate || 0) + 2.5;
  if (ds.chain) scores.options = (scores.options || 0) + 2;
  if (ds.divisions) scores.sotp = (scores.sotp || 0) + 2.5;
  if (ds.entities) scores.consolidation = (scores.consolidation || 0) + 2.5;
  // an uploaded sheet is only a weak hint when the prompt names no model
  if (BUNDLE_RE.test(text)) return { models: ENGINES.map((e) => e.id), bundle: true, scores };
  // "board presentation" style words should not trigger a model on their own
  const ranked = Object.entries(scores).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (!ranked.length) {
    return { models: wb && Object.keys(wb.items.length ? { a: 1 } : {}).length ? ['threeStatement', 'dcf'] : ['dcf'], bundle: false, scores };
  }
  const top = ranked[0][1];
  const picked = ranked.filter(([, v]) => v >= Math.max(3, top * 0.45)).slice(0, 4).map(([k]) => k as ModelId);
  // when no model keyword scored beyond the uploaded-data hints, add the standard valuation core
  return { models: picked.length ? picked : [ranked[0][0] as ModelId], bundle: false, scores };
}

/** Reads a list such as "retail revenue 500 crore, telecom 800 crore and cement 300 crore" into named divisions (revenue in millions). */
export function extractDivisions(text: string): { name: string; revenue: number }[] {
  const out: { name: string; revenue: number }[] = [];
  const t = text.replace(/\s+/g, ' ');
  const SEG = /([A-Za-z][A-Za-z&\/'-]*(?: [A-Za-z&\/'-]+){0,2}?)\s*(?:division|segment|business|unit|vertical)?\s*(?:revenues?|sales|turnover)?\s*(?:of|at|is|:|=|-)?\s*(?:aed|usd|inr|rs\.?|[$₹€£])?\s*(\d[\d,]*(?:\.\d+)?)\s*(crores?|cr|lakhs?|lac|million|mn|billion|bn|m|b|k)\b/gi;
  const STOP = /^(and|with|the|a|an|of|has|have|are|is|three|four|five|two|divisions?|segments?|businesses|units?|verticals?|group|company|conglomerate|multi[- ]division|revenues?|sales|turnover|annual|total|india|indian|in|its|our|my|build|model|financial|for|include|includes|including|namely|being|having|where|each|first|second|third|fourth|fifth)$/i;
  for (const m of t.matchAll(SEG)) {
    const words = m[1].split(' ').filter((w) => w);
    while (words.length && STOP.test(words[0])) words.shift();
    while (words.length && STOP.test(words[words.length - 1])) words.pop();
    if (!words.length) continue;
    if (/debt|cash|ebitda|loan|capex|margin|profit|interest|tax|growth|borrow|equity|valuation|multiple/i.test(words.join(' '))) continue;
    const name = words.join(' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const value = parseFloat(m[2].replace(/,/g, '')) * (SCALE[m[3].toLowerCase()] ?? 1);
    if (Number.isFinite(value) && value > 0) out.push({ name, revenue: value });
  }
  return out.slice(0, 5);
}

export function parsePrompt(text: string, wb?: ParsedWorkbook | null): NlpResult {
  const notes: string[] = [];
  const clean = text.replace(/\s+/g, ' ').trim();
  const { models, bundle } = classifyIntent(clean, wb);
  const entities = extractEntities(clean, notes);
  const currency = detectCurrency(clean);
  const sc = scenarioFrom(clean);
  const crore = /\bcr(ore)?s?\b|lakh/i.test(clean);
  if (crore && !currency) notes.push('Crore/lakh units detected; currency set to INR.');
  const divisions = models.includes('conglomerate') ? extractDivisions(clean) : [];
  if (divisions.length >= 2) models.splice(0, models.length, 'conglomerate');
  if (divisions.length >= 2) notes.push(`Divisions read from your text: ${divisions.map((d) => d.name).join(', ')}.`);
  return {
    models, bundle, entities, currency: currency ?? (crore ? 'INR' : undefined), scenario: sc, divisions: divisions.length >= 2 ? divisions : undefined,
    wantsDeck: DECK_RE.test(clean), notes,
  };
}

/* ------------------------------------------------------------------ */
/* Project assembly                                                    */
/* ------------------------------------------------------------------ */

export function mergeEntities(wb: ParsedWorkbook | null | undefined, nlp: NlpResult): Entities {
  return { ...(wb?.entities ?? {}), ...nlp.entities };
}

/** Write detected entities into a model's parameters, honouring FieldDef.entity / entityScale. */
export function applyEntities(model: ReturnType<typeof defaultModelState>, ent: Entities): string[] {
  const e = ENGINE_MAP[model.model];
  const applied: string[] = [];
  for (const f of e.fields) {
    if (!f.entity) continue;
    const v = ent[f.entity];
    if (v === undefined || !Number.isFinite(v)) continue;
    let val = v * (f.entityScale ?? 1);
    if (f.fmt === 'pct' && Math.abs(val) > 1.5) val /= 100;
    model.params[f.key] = val;
    applied.push(f.label);
  }
  return applied;
}

export function buildProject(
  nlp: NlpResult, wb: ParsedWorkbook | null | undefined, opts: { name?: string; client?: string; currency?: CurrencyCode } = {},
): { project: ProjectState; applied: Record<string, string[]>; notes: string[] } {
  const ent = mergeEntities(wb, nlp);
  if (ent.ebitda === undefined && ent.revenue !== undefined && ent.ebitdaMargin !== undefined) ent.ebitda = ent.revenue * ent.ebitdaMargin;
  const models = nlp.models.map((id) => defaultModelState(id));
  const applied: Record<string, string[]> = {};
  const notes = [...nlp.notes];
  const sources: Record<string, string> = {};
  const inputLog: string[] = [];
  for (const m of models) {
    applied[m.model] = applyEntities(m, ent);
    const e = ENGINE_MAP[m.model];
    for (const f of e.fields) {
      if (!f.entity || ent[f.entity] === undefined || !Number.isFinite(ent[f.entity])) continue;
      sources[`${m.model}.${f.key}`] = nlp.entities[f.entity] !== undefined ? 'Read from the text you typed' : wb ? `Read from your upload: ${wb.fileName}` : 'Read from your input';
    }
    if (m.model === 'conglomerate' && nlp.divisions?.length) {
      nlp.divisions.forEach((d, i) => { m.params[`r${i + 1}`] = d.revenue; sources[`conglomerate.r${i + 1}`] = 'Read from the text you typed'; });
      for (let i = nlp.divisions.length; i < 5; i++) m.params[`r${i + 1}`] = 0;
      m.datasets.divs = Array.from({ length: 5 }, (_, i) => ({ name: nlp.divisions![i]?.name ?? `Division ${i + 1}` }));
      applied[m.model] = [...(applied[m.model] ?? []), ...nlp.divisions.map((d) => `${d.name} revenue`)];
    }
    for (const d of e.datasets) {
      const rows = wb?.datasets?.[d.key] as DatasetRow[] | undefined;
      if (rows && rows.length) { sources[`${m.model}.${d.key}`] = `Table read from your upload: ${wb?.fileName}`; m.datasets[d.key] = rows.map((r) => ({ ...r })); notes.push(`${e.short}: loaded ${rows.length} rows into "${d.label}" from the upload.`); }
    }
  }
  const currency = nlp.currency ?? opts.currency ?? 'USD';
  const guess = wb?.fileName ? wb.fileName.replace(/\.(xlsx|xls|csv)$/i, '').replace(/^Sample_/, '').replace(/[_-]+/g, ' ') : '';
  const project: ProjectState = {
    name: opts.name || guess || 'Project Atlas',
    client: opts.client || 'Management Board',
    currency,
    scenario: nlp.scenario ?? 'base',
    models,
    framework: 'IFRS',
    sources,
    inputLog,
  };
  if (wb) inputLog.push(`File(s) read: ${wb.fileName}. Line items found: ${wb.items.map((i) => i.label).join(', ') || 'none'}.`);
  if (nlp.notes.length) inputLog.push(`Text reader notes: ${nlp.notes.join(' ')}`);
  inputLog.push(`Models selected: ${models.map((m) => ENGINE_MAP[m.model].label).join(', ')}.`);
  return { project, applied, notes };
}

/* ------------------------------------------------------------------ */
/* Layer 2 - optional BYOK LLM (Claude / Gemini). Key stays in browser */
/* ------------------------------------------------------------------ */

const LS_KEY = 'finmodel.llm.v1';
export const DEFAULT_LLM: LlmSettings = { provider: 'none', apiKey: '', model: '' };
export const DEFAULT_MODEL_NAME: Record<'anthropic' | 'gemini', string> = { anthropic: 'claude-sonnet-5-5', gemini: 'gemini-2.5-flash' };

export function loadLlmSettings(): LlmSettings {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return { ...DEFAULT_LLM };
    return { ...DEFAULT_LLM, ...(JSON.parse(raw) as Partial<LlmSettings>) };
  } catch { return { ...DEFAULT_LLM }; }
}
export function saveLlmSettings(s: LlmSettings): void {
  try {
    if (s.provider === 'none' || !s.apiKey) localStorage.removeItem(LS_KEY);
    else localStorage.setItem(LS_KEY, JSON.stringify(s));
  } catch { /* storage unavailable: settings last for this session only */ }
}
export const llmEnabled = (s: LlmSettings) => s.provider !== 'none' && s.apiKey.trim().length > 8;

export async function callLlm(s: LlmSettings, system: string, user: string, maxTokens = 1800): Promise<string> {
  const model = s.model.trim() || DEFAULT_MODEL_NAME[s.provider === 'gemini' ? 'gemini' : 'anthropic'];
  if (s.provider === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': s.apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
    });
    if (!res.ok) throw new Error(`Anthropic API ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const j = await res.json() as { content?: { type: string; text?: string }[] };
    return (j.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('');
  }
  if (s.provider === 'gemini') {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': s.apiKey.trim() },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { maxOutputTokens: maxTokens, temperature: 0.2 },
      }),
    });
    if (!res.ok) throw new Error(`Gemini API ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const j = await res.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    return (j.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('');
  }
  throw new Error('No AI provider configured.');
}

export function extractJson<T>(text: string): T | null {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fence ? fence[1] : text;
  const a = body.indexOf('{'), b = body.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(body.slice(a, b + 1)) as T; } catch { return null; }
}

const ENTITY_KEYS = Array.from(new Set(ENGINES.flatMap((e) => e.fields.map((f) => f.entity).filter(Boolean) as string[]))).sort();

/** Layer 2: ask the LLM to read the prompt and any messy pasted data, then merge on top of Layer 1. */
export async function enhanceWithLlm(prompt: string, base: NlpResult, wb: ParsedWorkbook | null | undefined, s: LlmSettings): Promise<NlpResult> {
  const system = [
    'You extract structured inputs for a financial modelling tool. Reply with one JSON object and nothing else.',
    'Schema: {"models": string[], "currency": "USD"|"AED"|"INR"|"EUR"|"GBP"|null, "scenario": "bear"|"base"|"bull"|null, "entities": {key: number}}.',
    `Valid model ids: ${ENGINES.map((e) => e.id).join(', ')}.`,
    `Valid entity keys: ${ENTITY_KEYS.join(', ')}.`,
    'Money values are in millions of the stated currency. Percentages are fractions (0.075 for 7.5%). Multiples are plain numbers (11 for 11x). Years are numbers.',
    'Only include values the user actually stated or that can be read directly from the data. Do not invent numbers.',
  ].join('\n');
  const sheetsText = wb
    ? wb.sheets.slice(0, 6).map((sh) => `# ${sh.name}\n` + sh.rows.slice(0, 40).map((r) => r.map((c) => (c ?? '')).join('\t')).join('\n')).join('\n\n').slice(0, 9000)
    : '';
  const user = `Prompt:\n${prompt}\n\nAlready detected (rule-based): ${JSON.stringify({ models: base.models, entities: base.entities })}\n\n${sheetsText ? 'Uploaded data:\n' + sheetsText : 'No file uploaded.'}`;
  const out = await callLlm(s, system, user);
  const j = extractJson<{ models?: string[]; currency?: CurrencyCode | null; scenario?: ScenarioKey | null; entities?: Record<string, unknown> }>(out);
  if (!j) throw new Error('The AI reply could not be read as JSON.');
  const validModels = (j.models ?? []).filter((m): m is ModelId => m in ENGINE_MAP);
  const ent: Entities = { ...base.entities };
  for (const [k, v] of Object.entries(j.entities ?? {})) {
    if (typeof v === 'number' && Number.isFinite(v) && ENTITY_KEYS.includes(k) && ent[k] === undefined) ent[k] = v;
  }
  return {
    ...base,
    models: base.bundle ? base.models : (validModels.length ? validModels.slice(0, 5) : base.models),
    entities: ent,
    currency: base.currency ?? (j.currency ?? undefined),
    scenario: base.scenario ?? (j.scenario ?? undefined),
    notes: [...base.notes, 'AI enhancer reviewed the prompt and uploaded data.'],
  };
}

function compactResult(r: ModelResult): unknown {
  return {
    model: r.title,
    kpis: r.kpis.map((k) => ({ label: k.label, value: k.value })),
    headlineSchedule: r.schedules[0] ? {
      name: r.schedules[0].title,
      columns: r.schedules[0].columns,
      rows: r.schedules[0].rows.slice(0, 8).map((x) => ({ label: x.label, values: x.values.map((v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null)) })),
    } : null,
    ruleBasedHeadline: r.commentary.headline,
  };
}

/** Rewrite the rule-based commentary using the LLM. Falls back to the original on any error. */
export async function writeCommentary(results: ModelResult[], base: Commentary, s: LlmSettings, ctx: { name: string; currency: CurrencyCode; scenario: ScenarioKey }): Promise<Commentary> {
  const system = [
    'You write executive commentary for a consulting-style financial deck. Reply with one JSON object and nothing else.',
    'Schema: {"headline": string, "situation": string, "complication": string, "resolution": string, "recommendations": [{"title": string, "detail": string}] (exactly 3), "risks": [{"risk": string, "mitigant": string}] (exactly 3)}.',
    'Headline is an action title under 22 words that states the conclusion. Situation, complication and resolution are one or two sentences each.',
    'Use only numbers present in the data provided. Write plainly. No hype, no filler, no mention of AI.',
  ].join('\n');
  const user = `Project: ${ctx.name}. Currency: ${ctx.currency}. Scenario: ${ctx.scenario}.\nResults:\n${JSON.stringify(results.map(compactResult))}`;
  try {
    const out = await callLlm(s, system, user, 1500);
    const j = extractJson<Partial<Commentary>>(out);
    if (!j || !j.headline || !Array.isArray(j.recommendations) || !Array.isArray(j.risks)) return base;
    return {
      headline: String(j.headline),
      situation: String(j.situation ?? base.situation),
      complication: String(j.complication ?? base.complication),
      resolution: String(j.resolution ?? base.resolution),
      recommendations: j.recommendations.slice(0, 3).map((r) => ({ title: String(r.title), detail: String(r.detail) })),
      risks: j.risks.slice(0, 3).map((r) => ({ risk: String(r.risk), mitigant: String(r.mitigant) })),
    };
  } catch {
    return base;
  }
}
