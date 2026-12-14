import type { DatasetDef, FieldDef } from '../../types/models';
import { industryEngine, type KvSpec, type RowSpec } from '../factory';
import { m0, mk, pc1, x1 } from './util';

const I = [1, 2, 3, 4, 5];
const DEF = [
  { r: 50000, g: 0.08, m: 0.14, c: 0.05, x: 12 },
  { r: 80000, g: 0.1, m: 0.38, c: 0.2, x: 9 },
  { r: 30000, g: 0.06, m: 0.22, c: 0.1, x: 8 },
  { r: 0, g: 0.05, m: 0.15, c: 0.05, x: 8 },
  { r: 0, g: 0.05, m: 0.15, c: 0.05, x: 8 },
];

const fields: FieldDef[] = [
  ...I.flatMap((i): FieldDef[] => {
    const d = DEF[i - 1]; const g = `Division ${i}`;
    return [
      { key: `r${i}`, label: `Division ${i}: revenue in the opening year (0 = not used)`, group: g, fmt: 'cur', def: d.r, entity: `div${i}Rev` },
      { key: `g${i}`, label: `Division ${i}: revenue growth per year`, group: g, fmt: 'pct', def: d.g, sc: { bear: -0.03, bull: 0.02, mode: 'add' } },
      { key: `m${i}`, label: `Division ${i}: EBITDA margin`, group: g, fmt: 'pct', def: d.m, sc: { bear: -0.02, bull: 0.01, mode: 'add' } },
      { key: `c${i}`, label: `Division ${i}: capex (% of revenue)`, group: g, fmt: 'pct', def: d.c },
      { key: `x${i}`, label: `Division ${i}: EV / EBITDA multiple for valuation`, group: g, fmt: 'x', def: d.x },
    ];
  }),
  { key: 'ic', label: 'Sales between divisions (% of combined revenue, removed on consolidation)', group: 'Group', fmt: 'pct', def: 0.04 },
  { key: 'corp', label: 'Head-office cost (% of consolidated revenue)', group: 'Group', fmt: 'pct', def: 0.006 },
  { key: 'da', label: 'Depreciation and amortisation (% of consolidated revenue)', group: 'Group', fmt: 'pct', def: 0.05 },
  { key: 'wc', label: 'Working capital needed (% of extra revenue)', group: 'Group', fmt: 'pct', def: 0.1 },
  { key: 'mi', label: 'Share of profit and value belonging to outside shareholders in subsidiaries (minorities)', group: 'Group', fmt: 'pct', def: 0.08 },
  { key: 'nd0', label: 'Group net debt (opening)', group: 'Financing', fmt: 'cur', def: 60000, entity: 'netDebt' },
  { key: 'int', label: 'Interest rate on net debt', group: 'Financing', fmt: 'pct', def: 0.085 },
  { key: 'tax', label: 'Tax rate', group: 'Financing', fmt: 'pct', def: 0.25, entity: 'taxRate' },
  { key: 'corpMult', label: 'Multiple used to capitalise head-office cost', group: 'Valuation', fmt: 'x', def: 8 },
  { key: 'mshift', label: 'Change in every division multiple (turns)', group: 'Valuation', fmt: 'x', def: 0, sc: { bear: -1, bull: 1, mode: 'add' } },
  { key: 'discount', label: 'Holding company discount on combined value', group: 'Valuation', fmt: 'pct', def: 0.1, sc: { bear: 0.05, bull: -0.05, mode: 'add' } },
];

const datasets: DatasetDef[] = [{
  key: 'divs', label: 'Division names (up to 5)', maxRows: 5,
  cols: [{ key: 'name', label: 'Division', fmt: 'num', text: true }],
  rows: [{ name: 'Consumer' }, { name: 'Telecom' }, { name: 'Materials' }, { name: 'Division 4' }, { name: 'Division 5' }],
}];

const divRows = (fn: (i: number) => RowSpec): RowSpec[] => I.map(fn);

const rows1: RowSpec[] = [
  ...divRows((i) => ({ id: `rev${i}`, label: `Division ${i}: revenue`, fmt: 'cur', f0: `{p.r${i}}`, f: `{rev${i}[-1]}*(1+{p.g${i}})` })),
  { id: 'agg', label: 'Combined revenue of all divisions', fmt: 'cur', bold: true, f: I.map((i) => `{rev${i}}`).join('+') },
  { id: 'ic', label: 'Less: sales between divisions', fmt: 'cur', f: '{agg}*{p.ic}' },
  { id: 'rev', label: 'Consolidated revenue', fmt: 'cur', bold: true, f: '{agg}-{ic}' },
];
const rows2: RowSpec[] = [
  ...divRows((i) => ({ id: `eb${i}`, label: `Division ${i}: EBITDA`, fmt: 'cur', f: `{rev${i}}*{p.m${i}}` })),
  { id: 'aggE', label: 'Combined EBITDA of all divisions', fmt: 'cur', bold: true, f: I.map((i) => `{eb${i}}`).join('+') },
  { id: 'hq', label: 'Less: head-office cost', fmt: 'cur', f: '{rev}*{p.corp}' },
  { id: 'ebitda', label: 'Group EBITDA', fmt: 'cur', bold: true, f: '{aggE}-{hq}' },
  { id: 'da', label: 'Depreciation and amortisation', fmt: 'cur', f: '{rev}*{p.da}' },
  { id: 'ebit', label: 'Operating profit (EBIT)', fmt: 'cur', f: '{ebitda}-{da}' },
  { id: 'int', label: 'Interest on opening net debt', fmt: 'cur', f0: null, f: '{nd[-1]}*{p.int}' },
  { id: 'pbt', label: 'Profit before tax', fmt: 'cur', f0: null, f: '{ebit}-{int}' },
  { id: 'tax', label: 'Tax', fmt: 'cur', f0: null, f: 'MAX(0,{pbt})*{p.tax}' },
  { id: 'ni', label: 'Net income', fmt: 'cur', bold: true, f0: null, f: '{pbt}-{tax}' },
  { id: 'min', label: 'Less: minorities (outside shareholders)', fmt: 'cur', f0: null, f: '{ni}*{p.mi}' },
  { id: 'nip', label: 'Net income to the parent company shareholders', fmt: 'cur', bold: true, f0: null, f: '{ni}-{min}' },
];
const rows3: RowSpec[] = [
  ...divRows((i) => ({ id: `cx${i}`, label: `Division ${i}: capex`, fmt: 'cur', f0: null, f: `{rev${i}}*{p.c${i}}` })),
  { id: 'capex', label: 'Total capex', fmt: 'cur', f0: null, f: I.map((i) => `{cx${i}}`).join('+') },
  { id: 'dwc', label: 'Increase in working capital', fmt: 'cur', f0: null, f: '({rev}-{rev[-1]})*{p.wc}' },
  { id: 'fcf', label: 'Free cash flow after interest, tax and capex', fmt: 'cur', bold: true, f0: null, f: '{ebitda}-{tax}-{capex}-{dwc}-{int}' },
  { id: 'nd', label: 'Group net debt (negative = net cash)', fmt: 'cur', bold: true, f0: '{p.nd0}', f: '{nd[-1]}-{fcf}' },
];
const rows4: RowSpec[] = [
  ...divRows((i) => ({ id: `sh${i}`, label: `Division ${i}: share of combined EBITDA`, fmt: 'pct', f: `{eb${i}}/{aggE}` })),
  { id: 'em', label: 'Group EBITDA margin', fmt: 'pct', bold: true, f: '{ebitda}/{rev}' },
  { id: 'lev', label: 'Net debt / EBITDA', fmt: 'x', f: '{nd}/{ebitda}' },
  { id: 'icr', label: 'Interest cover (EBITDA / interest)', fmt: 'x', f0: null, f: '{ebitda}/{int}' },
];

const evOf = (i: number) => `IF({p.r${i}}>0,{eb${i}@1}*MAX(0,{p.x${i}}+{p.mshift}),0)`;
const kvs: KvSpec[] = [
  ...I.map((i): KvSpec => ({ id: `ev${i}`, label: `Division ${i}: enterprise value (multiple x Year 1 EBITDA)`, fmt: 'cur', f: evOf(i), group: 'Value by division' })),
  { id: 'sum', label: 'Sum of division values', fmt: 'cur', f: I.map((i) => `{kv.ev${i}}`).join('+'), group: 'Value' },
  { id: 'hqv', label: 'Less: head-office cost capitalised', fmt: 'cur', f: '{hq@1}*{p.corpMult}', group: 'Value' },
  { id: 'disc', label: 'Less: holding company discount', fmt: 'cur', f: '({kv.sum}-{kv.hqv})*{p.discount}', group: 'Value' },
  { id: 'ev', label: 'Group enterprise value', fmt: 'cur', f: '{kv.sum}-{kv.hqv}-{kv.disc}', group: 'Value' },
  { id: 'eqPre', label: 'Equity value before minorities (enterprise value less opening net debt)', fmt: 'cur', f: '{kv.ev}-{nd@0}', group: 'Value' },
  { id: 'minV', label: 'Less: value of minorities', fmt: 'cur', f: '{kv.eqPre}*{p.mi}', group: 'Value' },
  { id: 'eqv', label: 'Equity value to parent company shareholders', fmt: 'cur', f: '{kv.eqPre}-{kv.minV}', group: 'Value' },
  { id: 'revG', label: 'Consolidated revenue growth per year (Year 0 to Year 5)', fmt: 'pct', f: '({rev@last}/{rev@0})^(1/5)-1', group: 'Growth' },
  { id: 'em5', label: 'Group EBITDA margin in Year 5', fmt: 'pct', f: '{em@last}', group: 'Profit' },
  { id: 'topSh', label: 'Largest division share of combined EBITDA, Year 1', fmt: 'pct', f: 'MAX(' + I.map((i) => `{sh${i}@1}`).join(',') + ')', group: 'Concentration' },
  { id: 'fcfCum', label: 'Total free cash flow, Years 1 to 5', fmt: 'cur', f: 'SUM({fcf:1..last})', group: 'Cash' },
  { id: 'lev5', label: 'Net debt / EBITDA in Year 5', fmt: 'x', f: '{lev@last}', group: 'Cash' },
  { id: 'icChk', label: 'Elimination check: consolidated revenue plus eliminations less combined revenue (must be zero)', fmt: 'cur', f: 'ROUND(SUM({rev:0..last})+SUM({ic:0..last})-SUM({agg:0..last}),6)', group: 'Integrity' },
  { id: 'shChk', label: 'Share check: division shares of EBITDA add to 100% in Year 1 (difference must be zero)', fmt: 'pct', f: 'ROUND(' + I.map((i) => `{sh${i}@1}`).join('+') + '-1,6)', group: 'Integrity' },
  { id: 'ndChk', label: 'Net debt roll-forward difference (must be zero)', fmt: 'cur', f: 'ROUND({nd@last}-({nd@0}-SUM({fcf:1..last})),6)', group: 'Integrity' },
];

export const conglomerate = industryEngine({
  id: 'conglomerate', label: 'Multi-Division Group: Consolidation and Value', short: 'Conglomerate',
  description: 'Up to five divisions with their own growth, margin, capex and multiple, rolled into consolidated revenue, EBITDA, cash flow and net debt, then valued division by division with a holding discount.',
  keywords: [[/conglomerate|multi[- ]division|multi[- ]business|diversified group|holding company|divisional|business units?|subsidiar(y|ies) of a group|group of companies/g, 4]],
  fields, datasets,
  names: (d) => {
    const out: Record<string, string> = {};
    (d.divs ?? []).slice(0, 5).forEach((r, i) => { const n = String(r.name ?? '').trim(); if (n && n !== `Division ${i + 1}`) out[`Division ${i + 1}`] = n; });
    return out;
  },
  scheds: [
    { id: 'rev', title: 'Revenue by Division and Consolidated', rows: rows1 },
    { id: 'pl', title: 'EBITDA by Division, Group Profit and Minorities', rows: rows2 },
    { id: 'cf', title: 'Capex, Cash Flow and Net Debt', rows: rows3 },
    { id: 'ratio', title: 'Mix, Margin and Leverage', rows: rows4 },
  ],
  kvs,
  kpis: [
    { label: 'Consolidated revenue growth per year', kv: 'revG' },
    { label: 'Group EBITDA margin, Year 5', kv: 'em5' },
    { label: 'Largest division share of EBITDA', kv: 'topSh' },
    { label: 'Net debt / EBITDA, Year 5', kv: 'lev5' },
    { label: 'Group enterprise value', kv: 'ev' },
    { label: 'Equity value to parent shareholders', kv: 'eqv' },
  ],
  charts: [
    { id: 'rev', title: 'Revenue by division', kind: 'bar', fmt: 'cur', series: I.map((i) => ({ name: `Division ${i}`, row: `rev${i}` })) },
    { id: 'eb', title: 'EBITDA by division', kind: 'bar', fmt: 'cur', series: I.map((i) => ({ name: `Division ${i}`, row: `eb${i}` })) },
    { id: 'nd', title: 'Net debt and interest cover', kind: 'combo', fmt: 'cur', secondaryFmt: 'x', series: [{ name: 'Net debt', row: 'nd', type: 'bar' }, { name: 'Interest cover', row: 'icr', type: 'line', secondary: true }] },
  ],
  sens: { title: 'Equity value to parent shareholders: holding discount vs change in division multiples', rowLabel: 'Holding discount', rowKey: 'discount', rowStep: 0.05, rowFmt: 'pct', colLabel: 'Change in every multiple (turns)', colKey: 'mshift', colVals: (p) => [-2, -1, 0, 1, 2].map((d) => p.mshift + d), colFmt: 'x', kv: 'eqv', fmt: 'cur' },
  text: ({ p, V, cur }) => {
    const best = [1, 2, 3, 4, 5].map((i) => [i, V[`ev${i}`]] as const).sort((a, b) => b[1] - a[1])[0];
    return mk({
      headline: `Consolidated revenue grows ${pc1(V.revG)} a year; the group is worth ${m0(V.ev, cur)} and ${m0(V.eqv, cur)} reaches parent shareholders`,
      situation: `Divisions are consolidated after removing ${pc1(p.ic)} of sales made between them. Group EBITDA margin reaches ${pc1(V.em5)} by Year 5.`,
      complication: `The largest division gives ${pc1(V.topSh)} of combined EBITDA. Division ${best[0]} carries the most value (${m0(best[1], cur)}). The holding discount removes ${m0(V.disc, cur)}.`,
      resolution: `Net debt / EBITDA is ${x1(V.lev5)} in Year 5. Equity value after minorities is ${m0(V.eqv, cur)}.`,
      recommendations: [
        { title: 'Look at the mix, not the total', detail: 'A group margin hides divisions that earn a lot and divisions that earn little. The share rows show where profit comes from.' },
        { title: 'Test the holding discount', detail: 'The grid shows how much value depends on the discount and on the multiples you assume for each division.' },
        { title: 'Check cash needs by division', detail: 'High-capex divisions can take most of the cash the others earn. The capex rows show it.' },
      ],
      risks: [
        { risk: 'Sales between divisions are removed at group level only', mitigant: 'Profit made on those sales is not removed. For a real consolidation, add the profit elimination by division pair.' },
        { risk: 'One tax rate, one interest rate and one net debt for the group', mitigant: 'Real groups borrow and pay tax per entity. Add entity-level debt for lending or tax work.' },
        { risk: 'Multiples are inputs, not market data', mitigant: 'Use real peer multiples for each division before relying on the value.' },
      ],
    });
  },
  deck: { projTitle: 'Consolidated revenue, profit and cash', rows: ['agg', 'ic', 'rev', 'aggE', 'ebitda', 'nip', 'fcf', 'nd'], cashTitle: 'Division mix and cash', coverage: ['topSh', 'ev', 'eqv', 'lev5'], valuationTitle: 'Equity value: holding discount vs division multiples' },
});
