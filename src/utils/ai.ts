import type { LlmSettings, PolicyNote } from '../types/models';
import { callLlm, extractJson } from './nlpEngine';

const norm = (s: string) => s.replace(/[\s ]+/g, ' ').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").trim().toLowerCase();

/**
 * Optional AI reading of an accounting, tax or policy document.
 * Guard: a suggestion is kept only if its quoted line really appears in the document. Everything returned is unconfirmed.
 */
export async function suggestPolicyNotes(text: string, title: string, s: LlmSettings, onProgress?: (done: number, total: number) => void): Promise<{ notes: PolicyNote[]; dropped: number; chunks: number; truncated: boolean }> {
  const clean = text.replace(/\r/g, '');
  const size = 11000, max = 6;
  const chunks: string[] = [];
  for (let i = 0; i < clean.length && chunks.length < max; i += size) chunks.push(clean.slice(i, i + size));
  const truncated = clean.length > size * max;
  const system = [
    'You read accounting, tax and regulatory text for a financial modelling tool. Reply with one JSON object and nothing else.',
    'Schema: {"rules":[{"title": string, "summary": string, "quote": string, "topics": string[]}]}.',
    'List up to 8 rules that change financial model inputs or treatment: tax rates, interest limits, accounting treatments, thresholds, dates.',
    '"quote" must be one sentence copied EXACTLY, word for word, from the text (at most 40 words). Never paraphrase the quote. Never invent a rule that the text does not state.',
    '"summary" is one plain sentence on what to check or change in a model. If the text has no such rule, return {"rules":[]}.',
  ].join('\n');
  const found: PolicyNote[] = [];
  let dropped = 0;
  for (let i = 0; i < chunks.length; i++) {
    onProgress?.(i, chunks.length);
    const out = await callLlm(s, system, `Document: ${title}\n\n${chunks[i]}`, 1800);
    const j = extractJson<{ rules?: { title?: string; summary?: string; quote?: string; topics?: string[] }[] }>(out);
    const hay = norm(chunks[i]);
    for (const r of j?.rules ?? []) {
      const q = String(r.quote ?? '').trim();
      if (q.length < 12 || !hay.includes(norm(q))) { dropped++; continue; }
      found.push({ id: `ai-${Date.now()}-${found.length}`, title: String(r.title ?? 'Rule').slice(0, 120), text: String(r.summary ?? '').slice(0, 400), source: 'ai', quote: q, where: `${title}, part ${i + 1} of ${chunks.length}`, topics: (r.topics ?? []).map(String).slice(0, 4), confirmed: false });
    }
  }
  onProgress?.(chunks.length, chunks.length);
  return { notes: found, dropped, chunks: chunks.length, truncated };
}
