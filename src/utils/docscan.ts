import type { PolicyNote } from '../types/models';

/** Topic scan for an uploaded accounting, tax or policy document. Rule-based: free, offline, same result every time. */
interface Topic { id: string; title: string; rx: RegExp; check: string }
export const TOPICS: Topic[] = [
  { id: 'leases', title: 'Leases', rx: /\b(lease|lessee|lessor|right[- ]of[- ]use|IFRS ?16|ASC ?842|Ind ?AS ?116)\b/i, check: 'Use the lease and development-cost bridge. Compare multiples on one lease basis.' },
  { id: 'dev', title: 'Development and research costs', rx: /\b(development costs?|research and development|R&D|IAS ?38|ASC ?730|capitali[sz]ed? (software|development))\b/i, check: 'Use the bridge for capitalised development costs. Check EBITDA comparability.' },
  { id: 'goodwill', title: 'Goodwill and business combinations', rx: /\b(goodwill|business combination|purchase price allocation|IFRS ?3|ASC ?805|Ind ?AS ?103)\b/i, check: 'Review the purchase accounting inputs in the M&A models.' },
  { id: 'impair', title: 'Impairment', rx: /\b(impairment|IAS ?36|ASC ?360|recoverable amount)\b/i, check: 'Impairment is not forecast. Consider a downside case.' },
  { id: 'rev', title: 'Revenue recognition', rx: /\b(revenue recognition|IFRS ?15|ASC ?606|performance obligation|deferred revenue)\b/i, check: 'Check the revenue growth input against recognised revenue, not billings.' },
  { id: 'intlimit', title: 'Interest deduction limits', rx: /\b(interest (deduction|limitation)|thin capitali[sz]ation|163\(j\)|94B|30% of (tax[- ])?EBITDA|earnings stripping)\b/i, check: 'The models deduct all interest. Reduce the tax shield or lower the tax rate benefit if a cap applies.' },
  { id: 'taxrate', title: 'Tax rates and regimes', rx: /\b(corporate (income )?tax|tax rate|corporation tax|minimum alternate tax|pillar two|top-?up tax)\b/i, check: 'Set the tax rate input, and record the rule on the Accounting and rules sheet.' },
  { id: 'withholding', title: 'Withholding and cross-border tax', rx: /\b(withholding tax|transfer pricing|permanent establishment|double tax)\b/i, check: 'Not modelled. Record as a limit and take advice.' },
  { id: 'deftax', title: 'Deferred tax', rx: /\b(deferred tax|IAS ?12|ASC ?740|tax losses?)\b/i, check: 'Deferred tax and loss carry-forward are not modelled.' },
  { id: 'inventory', title: 'Inventory', rx: /\b(inventor(y|ies)|LIFO|FIFO|IAS ?2)\b/i, check: 'Check days inventory outstanding and the costing method.' },
  { id: 'fin', title: 'Financial instruments', rx: /\b(financial instruments?|IFRS ?9|ASC ?326|expected credit loss|hedg(e|ing)|derivative)\b/i, check: 'Hedging and expected credit losses are not modelled.' },
  { id: 'cons', title: 'Consolidation and foreign currency', rx: /\b(consolidat(ed|ion)|IFRS ?10|foreign (currency|exchange)|IAS ?21|translation)\b/i, check: 'Use the consolidation model for translation. Average and closing rates are not separated.' },
  { id: 'cov', title: 'Covenants and capital requirements', rx: /\b(covenant|capital adequacy|regulatory capital|leverage ratio|minimum capital)\b/i, check: 'Covenants are not tested beyond the ratios shown. Add them to your review.' },
  { id: 'div', title: 'Dividends and distributions', rx: /\b(dividend|distribution|buy-?back|share repurchase)\b/i, check: 'Dividends are not forecast. Check cash and distribution limits.' },
];

const sentences = (text: string): string[] => text.replace(/\s+/g, ' ').split(/(?<=[.!?;])\s+(?=[A-Z0-9(])/).map((s) => s.trim()).filter((s) => s.length > 25 && s.length < 420);

/** Finds topics a document touches and the sentences that mention them. Nothing is applied: the user reviews each. */
export function scanDocument(text: string, title: string): { notes: PolicyNote[]; topics: { id: string; title: string; hits: number; check: string }[] } {
  const ss = sentences(text);
  const notes: PolicyNote[] = [];
  const topics: { id: string; title: string; hits: number; check: string }[] = [];
  for (const t of TOPICS) {
    const hit = ss.filter((s) => t.rx.test(s));
    if (!hit.length) continue;
    topics.push({ id: t.id, title: t.title, hits: hit.length, check: t.check });
    hit.slice(0, 2).forEach((q, i) => notes.push({ id: `${t.id}-${Date.now()}-${i}`, title: `${t.title} (${title})`, text: t.check, source: 'uploaded', quote: q, topics: [t.title], confirmed: false }));
  }
  return { notes, topics };
}
