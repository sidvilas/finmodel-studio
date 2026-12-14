/**
 * Line-item classifier: a small naive Bayes model over character n-grams of the label.
 * Fixed training data, no randomness, no network: the same label always gets the same answer.
 * It is a second opinion beside the pattern rules. Where the two disagree the user is asked, never guessed for.
 */
export const CLASSES = ['revenue', 'cogs', 'opex', 'ebitda', 'da', 'ebit', 'interest', 'tax', 'netIncome', 'capex', 'debt', 'cash', 'receivables', 'inventory', 'payables', 'other'] as const;
export type LineClass = typeof CLASSES[number];

export const TRAIN: Record<LineClass, string[]> = {
  revenue: ['revenue', 'revenues', 'total revenue', 'net revenue', 'net sales', 'sales', 'total sales', 'turnover', 'revenue from operations', 'operating revenue', 'income from operations', 'top line', 'gross sales', 'sales revenue', 'service revenue', 'product revenue', 'subscription revenue', 'total net revenues', 'revenue (net)', 'net turnover', 'total operating income'],
  cogs: ['cost of goods sold', 'cost of sales', 'cost of revenue', 'cogs', 'direct costs', 'cost of services', 'cost of products sold', 'materials consumed', 'purchases of stock in trade', 'cost of materials', 'direct expenses', 'production costs', 'cost of goods', 'cost of merchandise sold', 'cost of production', 'cost of sales including freight', 'raw material costs', 'cost of operations'],
  opex: ['operating expenses', 'opex', 'sg&a', 'selling general and administrative', 'selling and distribution', 'general and administrative', 'administrative expenses', 'overheads', 'employee benefit expense', 'staff costs', 'other operating expenses', 'marketing expenses', 'research and development expense', 'other expenses', 'total operating costs'],
  ebitda: ['ebitda', 'adjusted ebitda', 'earnings before interest tax depreciation and amortisation', 'operating profit before depreciation', 'ebitda margin amount', 'normalised ebitda', 'reported ebitda', 'pbdit'],
  da: ['depreciation', 'amortisation', 'depreciation and amortisation', 'd&a', 'depreciation & amortization', 'amortization of intangibles', 'depreciation of property plant and equipment', 'depreciation expense', 'impairment and amortisation'],
  ebit: ['ebit', 'operating income', 'operating profit', 'profit from operations', 'earnings before interest and tax', 'income from operations before tax', 'pbit', 'operating earnings'],
  interest: ['interest expense', 'finance costs', 'finance cost', 'interest cost', 'net interest expense', 'interest on borrowings', 'interest paid', 'borrowing costs', 'interest and finance charges', 'financial expenses'],
  tax: ['income tax', 'tax expense', 'provision for tax', 'taxes', 'income tax expense', 'current tax', 'provision for income taxes', 'tax charge', 'corporation tax', 'total tax expense', 'income tax provision', 'taxes on income', 'tax payable on profits', 'deferred and current taxes', 'tax (expense) benefit'],
  netIncome: ['net income', 'net profit', 'profit after tax', 'pat', 'net earnings', 'profit for the year', 'profit for the period', 'net profit after tax', 'earnings attributable to shareholders', 'net income attributable to owners', 'net loss'],
  capex: ['capex', 'capital expenditure', 'capital expenditures', 'purchase of property plant and equipment', 'purchase of fixed assets', 'additions to property plant and equipment', 'investment in fixed assets', 'payments for property and equipment', 'purchase of ppe'],
  debt: ['total debt', 'borrowings', 'long term debt', 'bank loans', 'notes payable', 'term loans', 'loans', 'gross debt', 'short term borrowings', 'debentures', 'bonds payable', 'long term borrowings', 'senior debt'],
  cash: ['cash', 'cash and cash equivalents', 'cash & equivalents', 'cash balance', 'cash at bank', 'cash and bank balances', 'closing cash', 'cash in hand'],
  receivables: ['accounts receivable', 'trade receivables', 'receivables', 'debtors', 'trade debtors', 'amounts due from customers', 'sundry debtors', 'net receivables'],
  inventory: ['inventory', 'inventories', 'stock', 'stock in trade', 'finished goods', 'raw materials and consumables', 'merchandise inventory'],
  payables: ['accounts payable', 'trade payables', 'payables', 'creditors', 'trade creditors', 'sundry creditors', 'amounts due to suppliers', 'accrued liabilities and payables'],
  other: ['total assets', 'total liabilities', 'share capital', 'retained earnings', 'goodwill', 'intangible assets', 'deferred tax asset', 'dividends paid', 'number of employees', 'basic earnings per share', 'notes to the accounts', 'prepaid expenses', 'other income', 'investments', 'lease liabilities', 'provisions', 'share premium', 'comparative figures', 'page', 'unaudited', 'segment information', 'headcount', 'earnings per share', 'diluted eps', 'dividend declared', 'number of ordinary shares', 'interest income', 'gain on sale of assets', 'total current assets', 'total current liabilities', 'right of use assets', 'deferred income', 'contract liabilities', 'trade and other non current assets', 'reserves and surplus', 'accumulated depreciation', 'book value', 'source', 'footnote', 'currency', 'in millions', 'total equity', 'minority interest', 'exceptional items', 'foreign exchange gain', 'growth rate', 'margin', 'ratio', 'check', 'year ended', 'restated', 'audited', 'note'],
};

const norm = (s: string) => ' ' + s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
const grams = (s: string): string[] => {
  const t = norm(s); const out: string[] = [];
  for (const n of [3, 4]) for (let i = 0; i + n <= t.length; i++) out.push(t.slice(i, i + n));
  for (const w of t.trim().split(' ')) if (w) out.push('w:' + w);
  return out;
};

interface Model { logPrior: Record<string, number>; logLik: Record<string, Map<string, number>>; unk: Record<string, number> }
const build = (data: Record<string, string[]>): Model => {
  const vocab = new Set<string>(); const counts: Record<string, Map<string, number>> = {}; const tot: Record<string, number> = {}; const docs: Record<string, number> = {};
  let nDocs = 0;
  for (const [c, labels] of Object.entries(data)) {
    counts[c] = new Map(); tot[c] = 0; docs[c] = labels.length; nDocs += labels.length;
    for (const l of labels) for (const g of grams(l)) { counts[c].set(g, (counts[c].get(g) ?? 0) + 1); tot[c]++; vocab.add(g); }
  }
  const V = vocab.size; const logPrior: Record<string, number> = {}; const logLik: Record<string, Map<string, number>> = {}; const unk: Record<string, number> = {};
  for (const c of Object.keys(data)) {
    logPrior[c] = Math.log(docs[c] / nDocs);
    logLik[c] = new Map();
    for (const [g, k] of counts[c]) logLik[c].set(g, Math.log((k + 0.5) / (tot[c] + 0.5 * V)));
    unk[c] = Math.log(0.5 / (tot[c] + 0.5 * V));
  }
  return { logPrior, logLik, unk };
};
const predictWith = (m: Model, label: string): { cls: LineClass; p: number } => {
  const gs = grams(label); const scores: [string, number][] = [];
  for (const c of Object.keys(m.logPrior)) { let s = m.logPrior[c]; for (const g of gs) s += m.logLik[c].get(g) ?? m.unk[c]; scores.push([c, s]); }
  const mx = Math.max(...scores.map((x) => x[1])); const z = scores.reduce((a, [, s]) => a + Math.exp(s - mx), 0);
  const best = scores.reduce((a, b) => (b[1] > a[1] ? b : a));
  return { cls: best[0] as LineClass, p: 1 / z };
};

let MODEL: Model | null = null;
/** Class and confidence (0..1) for a row label. */
export function classify(label: string): { cls: LineClass; p: number } {
  if (!MODEL) MODEL = build(TRAIN);
  return predictWith(MODEL, label);
}

/** Confidence needed before a label is read without asking. Below it the line goes to the review screen. */
export const AUTO_ACCEPT = 0.9;

/** Accuracy on labels the model never saw. Used by the test script and shown on the Method tab. */
export function evaluate(test: { label: string; cls: LineClass }[]): { n: number; correct: number; accuracy: number; confident: number; confidentAccuracy: number; perClass: Record<string, { n: number; correct: number }> } {
  const m = build(TRAIN);
  let correct = 0, confident = 0, confCorrect = 0; const per: Record<string, { n: number; correct: number }> = {};
  for (const t of test) {
    const r = predictWith(m, t.label); const ok = r.cls === t.cls;
    per[t.cls] ??= { n: 0, correct: 0 }; per[t.cls].n++; if (ok) { correct++; per[t.cls].correct++; }
    if (r.p >= AUTO_ACCEPT) { confident++; if (ok) confCorrect++; }
  }
  return { n: test.length, correct, accuracy: correct / test.length, confident, confidentAccuracy: confident ? confCorrect / confident : 1, perClass: per };
}
