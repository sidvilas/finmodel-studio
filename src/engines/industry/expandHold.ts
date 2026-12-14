import type { FieldDef } from '../../types/models';
import { industryEngine } from '../factory';
import { m0, mk, n1, pc1 } from './util';

const fields: FieldDef[] = [
  { key: 'rev0', label: 'Revenue today', group: 'The business today', fmt: 'cur', def: 5000, entity: 'revenue' },
  { key: 'gH', label: 'Growth if you do nothing (hold) per year', group: 'The business today', fmt: 'pct', def: 0.04, sc: { bear: -0.02, bull: 0.01, mode: 'add' } },
  { key: 'mH', label: 'Operating profit margin today, EBITDA', group: 'The business today', fmt: 'pct', def: 0.18 },
  { key: 'capex', label: 'Cost of the expansion (capex)', group: 'The expansion', fmt: 'cur', def: 800, entity: 'capital', sc: { bear: 0.15, bull: -0.05, mode: 'mul' } },
  { key: 'share0', label: 'Share of the cost spent in Year 0 (rest in Year 1)', group: 'The expansion', fmt: 'pct', def: 0.7 },
  { key: 'inc', label: 'Extra revenue at full running, in today\'s money', group: 'The expansion', fmt: 'cur', def: 1500, sc: { bear: -0.2, bull: 0.1, mode: 'mul' } },
  { key: 'lag', label: 'Years before the expansion earns anything', group: 'The expansion', fmt: 'int', def: 1, sc: { bear: 1, bull: 0, mode: 'add' } },
  { key: 'ramp', label: 'Years to reach full running after that', group: 'The expansion', fmt: 'int', def: 3 },
  { key: 'mI', label: 'Operating margin on the extra revenue', group: 'The expansion', fmt: 'pct', def: 0.22, sc: { bear: -0.04, bull: 0.02, mode: 'add' } },
  { key: 'fix', label: 'Extra fixed cost per year once running', group: 'The expansion', fmt: 'cur', def: 120 },
  { key: 'gI', label: 'Growth of the extra revenue per year', group: 'The expansion', fmt: 'pct', def: 0.03 },
  { key: 'life', label: 'Years over which the expansion is written off for tax', group: 'Tax and money', fmt: 'int', def: 10 },
  { key: 'tax', label: 'Tax rate', group: 'Tax and money', fmt: 'pct', def: 0.25, entity: 'taxRate' },
  { key: 'wc', label: 'Working capital needed (% of extra revenue)', group: 'Tax and money', fmt: 'pct', def: 0.12 },
  { key: 'disc', label: 'Return you need from the money (discount rate)', group: 'Tax and money', fmt: 'pct', def: 0.12, entity: 'wacc' },
  { key: 'exit', label: 'Value at Year 5 of the extra profit (multiple of EBITDA)', group: 'Tax and money', fmt: 'x', def: 7, entity: 'exitMultiple', sc: { bear: -1.5, bull: 1, mode: 'add' } },
];

export const expandHold = industryEngine({
  id: 'expandHold', label: 'Expand or Hold?', short: 'Expand vs hold',
  description: 'Judges an expansion by what it adds on top of doing nothing: extra cash flow, value in today\'s money, return, payback, and how late or costly it can be before it stops paying.',
  keywords: [[/expand or hold|expand vs hold|expansion decision|should (i|we) expand|new plant|new capacity|capacity expansion|is (it|the) (expansion|investment) (worth|good)|invest in (a )?(new|additional)|capital project|capex decision|go ahead with/g, 5]],
  fields,
  scheds: [
    { id: 'base', title: 'If You Hold: the Business as It Is', rows: [
      { id: 'yr', label: 'Year', fmt: 'int', f0: '0', f: '{yr[-1]}+1' },
      { id: 'revH', label: 'Revenue if you hold', fmt: 'cur', f0: '{p.rev0}', f: '{revH[-1]}*(1+{p.gH})' },
      { id: 'ebH', label: 'EBITDA if you hold', fmt: 'cur', bold: true, f: '{revH}*{p.mH}' },
    ] },
    { id: 'exp', title: 'What the Expansion Adds', rows: [
      { id: 'ph', label: 'Share of full running reached', fmt: 'pct', f0: '0', f: 'MIN(1,MAX(0,({yr}-{p.lag})/{p.ramp}))' },
      { id: 'revI', label: 'Extra revenue', fmt: 'cur', f0: '0', f: '{p.inc}*(1+{p.gI})^{yr}*{ph}' },
      { id: 'ebI', label: 'Extra EBITDA (after extra fixed cost)', fmt: 'cur', bold: true, f0: '0', f: 'IF({ph}>0,{revI}*{p.mI}-{p.fix}*{ph},0)' },
      { id: 'dpI', label: 'Tax write-off on the expansion', fmt: 'cur', f0: '0', f: 'IF({yr}<={p.life},{p.capex}/{p.life},0)' },
      { id: 'txI', label: 'Tax on extra profit (a loss reduces tax)', fmt: 'cur', f0: '0', f: '({ebI}-{dpI})*{p.tax}' },
      { id: 'cpI', label: 'Spend on the expansion', fmt: 'cur', f0: '{p.capex}*{p.share0}', f: 'IF({yr}=1,{p.capex}*(1-{p.share0}),0)' },
      { id: 'wcI', label: 'Working capital tied up', fmt: 'cur', f0: '0', f: '({revI}-{revI[-1]})*{p.wc}' },
      { id: 'fcI', label: 'Extra cash flow from the expansion', fmt: 'cur', bold: true, f0: '-{cpI}', f: '{ebI}-{txI}-{cpI}-{wcI}' },
      { id: 'tv', label: 'Value of the expansion at the end of Year 5', fmt: 'cur', f0: '0', f: 'IF({yr}=5,{ebI}*{p.exit},0)' },
      { id: 'cf', label: 'Extra cash flow including end value', fmt: 'cur', bold: true, f0: '{fcI}', f: '{fcI}+{tv}' },
    ] },
    { id: 'val', title: 'Is the Expansion Worth It?', rows: [
      { id: 'df', label: 'Discount factor', fmt: 'num2' as never, f0: '1', f: '1/(1+{p.disc})^{yr}' },
      { id: 'pv', label: 'Extra cash flow in today\'s money', fmt: 'cur', f0: '{cf}', f: '{cf}*{df}' },
      { id: 'cum', label: 'Running total of extra cash flow, before end value', fmt: 'cur', f0: '{fcI}', f: '{cum[-1]}+{fcI}' },
      { id: 'neg', label: 'Year still below break-even (1 = yes)', fmt: 'int', f0: 'IF({cum}<0,1,0)', f: 'IF({cum}<0,1,0)' },
      { id: 'revT', label: 'Total revenue with the expansion', fmt: 'cur', f: '{revH}+{revI}' },
      { id: 'ebT', label: 'Total EBITDA with the expansion', fmt: 'cur', f: '{ebH}+{ebI}' },
      { id: 'mT', label: 'Total EBITDA margin with the expansion', fmt: 'pct', f: '{ebT}/{revT}' },
    ] },
  ],
  kvs: [
    { id: 'npv', label: 'Value created by expanding, in today\'s money (NPV)', fmt: 'cur', f: 'SUM({pv:0..last})', group: 'Verdict' },
    { id: 'irr', label: 'Yearly return on the expansion (IRR)', fmt: 'pct', f: 'IRR({cf:0..last})', group: 'Verdict' },
    { id: 'spread', label: 'Return less the return you need', fmt: 'pct', f: '{kv.irr}-{p.disc}', group: 'Verdict' },
    { id: 'pb', label: 'Years below break-even before end value (6 = does not pay back within the plan)', fmt: 'int', f: 'SUM({neg:0..last})', group: 'Verdict' },
    { id: 'moic', label: 'Cash back per unit invested, before end value', fmt: 'x', f: 'SUM({fcI:1..last})/{p.capex}', group: 'Verdict' },
    { id: 'eb5', label: 'Extra EBITDA in Year 5', fmt: 'cur', f: '{ebI@last}', group: 'What it adds' },
    { id: 'tvShare', label: 'End value in today\'s money as % of value created (over 100% means cash earned within the plan does not cover the spend)', fmt: 'pct', f: 'IF({kv.npv}>0,({tv@last}*{df@last})/{kv.npv},0)', group: 'What it adds' },
    { id: 'pk', label: 'Largest cash outlay in the plan (lowest running total)', fmt: 'cur', f: 'MIN({cum:0..last})', group: 'What it adds' },
    { id: 'm5', label: 'Group EBITDA margin in Year 5 with the expansion', fmt: 'pct', f: '{mT@last}', group: 'What it adds' },
    { id: 'm5h', label: 'EBITDA margin in Year 5 if you hold', fmt: 'pct', f: '{p.mH}', group: 'What it adds' },
    { id: 'chk', label: 'Spend check: Year 0 plus Year 1 spend equals the cost (must be zero)', fmt: 'cur', f: 'ROUND({cpI@0}+{cpI@1}-{p.capex},6)', group: 'Integrity' },
  ],
  kpis: [
    { label: 'Value created by expanding (NPV)', kv: 'npv' },
    { label: 'Yearly return (IRR)', kv: 'irr' },
    { label: 'Return above the return you need', kv: 'spread' },
    { label: 'Years below break-even', kv: 'pb' },
    { label: 'Extra EBITDA in Year 5', kv: 'eb5' },
    { label: 'Share of value from the end value', kv: 'tvShare' },
  ],
  charts: [
    { id: 'cf', title: 'Extra cash flow from the expansion', kind: 'bar', fmt: 'cur', series: [{ name: 'Extra cash flow', row: 'fcI' }, { name: 'End value', row: 'tv' }] },
    { id: 'cum', title: 'Running total of extra cash flow, before end value', kind: 'area', fmt: 'cur', series: [{ name: 'Running total', row: 'cum' }] },
    { id: 'eb', title: 'EBITDA: hold vs expand', kind: 'line', fmt: 'cur', series: [{ name: 'Hold', row: 'ebH' }, { name: 'Expand', row: 'ebT' }] },
  ],
  sens: { title: 'Value created (NPV): cost overrun vs extra revenue', rowLabel: 'Cost of the expansion', rowKey: 'capex', rowStep: 150, rowFmt: 'cur', colLabel: 'Extra revenue at full running', colKey: 'inc', colVals: (p) => [-0.4, -0.2, 0, 0.2, 0.4].map((d) => p.inc * (1 + d)), colFmt: 'cur', kv: 'npv', fmt: 'cur' },
  text: ({ p, V, cur }) => {
    const go = V.npv > 0 && V.spread > 0;
    return mk({
      headline: go ? `Expanding adds ${m0(V.npv, cur)} of value over holding, at a ${pc1(V.irr)} yearly return` : `At these numbers the expansion destroys ${m0(-V.npv, cur)} of value against holding`,
      situation: `Holding gives ${pc1(p.gH)} growth at ${pc1(p.mH)} margin. The expansion costs ${m0(p.capex, cur)}, starts earning after ${n1(p.lag)} year(s) and reaches full running ${n1(p.ramp)} years later.`,
      complication: `It adds ${m0(V.eb5, cur)} of EBITDA by Year 5. ${V.tvShare > 0.5 ? `Over half the value (${pc1(V.tvShare)}) comes from the assumed end value, so the case depends on the exit multiple.` : `The end value supplies ${pc1(V.tvShare)} of the value, so most of the case rests on cash earned within the plan.`}`,
      resolution: go ? `Go ahead, if you can fund ${m0(-V.pk, cur)} before it pays back and you trust the extra revenue. The return beats your ${pc1(p.disc)} requirement by ${pc1(V.spread)}.` : `Hold, or rework the expansion until the return beats ${pc1(p.disc)}. The grid shows how much extra revenue or how little cost would be needed.`,
      recommendations: [
        { title: 'Find the break-even in the grid', detail: 'Read where the value turns negative: that is the cost or the revenue shortfall the project can absorb.' },
        { title: 'Delay and overrun matter as much as demand', detail: 'The Bear case adds a year of delay and 15% to the cost. Check it before approving.' },
        { title: 'Stage the spend', detail: 'If the first phase proves demand, commit the rest later. Model that as a smaller first expansion.' },
      ],
      risks: [
        { risk: 'Extra revenue arrives later or lower than planned', mitigant: 'Run the Bear case and read the grid. Get a customer commitment or contract before spending.' },
        { risk: 'The end value assumes a market multiple', mitigant: 'Lower the exit multiple. If the answer flips, do not rely on it.' },
        { risk: 'Hold is not truly "nothing"', mitigant: 'A competitor expanding may cut your growth below what is assumed for Hold. Lower the hold growth to test.' },
      ],
    });
  },
  deck: { projTitle: 'What the expansion adds', rows: ['revI', 'ebI', 'fcI', 'tv', 'cf', 'cum'], cashTitle: 'Hold vs expand', coverage: ['npv', 'irr', 'pb', 'eb5'], valuationTitle: 'Value created: cost of expansion vs extra revenue' },
});
