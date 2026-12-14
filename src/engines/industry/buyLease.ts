import type { FieldDef } from '../../types/models';
import { industryEngine } from '../factory';
import { m0, mk, pc1 } from './util';

const fields: FieldDef[] = [
  { key: 'cost', label: 'Price of the asset (machine, vehicle, building, equipment)', group: 'The asset', fmt: 'cur', def: 100, entity: 'capital' },
  { key: 'resid', label: 'Value of the asset at the end of Year 5 (% of price)', group: 'The asset', fmt: 'pct', def: 0.25, sc: { bear: -0.1, bull: 0.05, mode: 'add' } },
  { key: 'maint', label: 'Running and maintenance cost if you own it (% of price per year)', group: 'The asset', fmt: 'pct', def: 0.03 },
  { key: 'taxLife', label: 'Years over which the tax office lets you write the asset off', group: 'Tax', fmt: 'int', def: 5 },
  { key: 'tax', label: 'Tax rate', group: 'Tax', fmt: 'pct', def: 0.25, entity: 'taxRate' },
  { key: 'disc', label: 'Your cost of money after tax (discount rate)', group: 'Money', fmt: 'pct', def: 0.1 },
  { key: 'ltv', label: 'Buy: share of the price you would borrow', group: 'Buy', fmt: 'pct', def: 0.7 },
  { key: 'lr', label: 'Buy: interest rate on the loan', group: 'Buy', fmt: 'pct', def: 0.095, sc: { bear: 0.01, bull: -0.005, mode: 'add' } },
  { key: 'pay', label: 'Lease: yearly payment (% of price)', group: 'Lease', fmt: 'pct', def: 0.25 },
  { key: 'dep', label: 'Lease: refundable deposit (% of price)', group: 'Lease', fmt: 'pct', def: 0.1 },
  { key: 'leaseMaint', label: 'Lease: share of running cost the lessor covers', group: 'Lease', fmt: 'pct', def: 0 },
];

export const buyLease = industryEngine({
  id: 'buyLease', label: 'Buy or Lease: Which Costs Less?', short: 'Buy vs lease',
  description: 'Compares owning an asset (with a loan) against leasing it, after tax and at your cost of money, and shows the lease payment at which the two cost the same.',
  keywords: [[/buy or lease|lease or buy|buy vs lease|buy versus lease|lease vs buy|should (i|we) (buy|lease)|leasing|rent or buy|own or lease/g, 5]],
  fields,
  scheds: [
    { id: 'buy', title: 'Option 1: Buy with a Loan, After Tax', rows: [
      { id: 'yr', label: 'Year', fmt: 'int', f0: '0', f: '{yr[-1]}+1' },
      { id: 'prin', label: 'Loan repaid in the year (equal instalments)', fmt: 'cur', f0: null, f: '{p.cost}*{p.ltv}/5' },
      { id: 'bal', label: 'Loan balance at year end', fmt: 'cur', f0: '{p.cost}*{p.ltv}', f: '{bal[-1]}-{prin}' },
      { id: 'int', label: 'Interest paid on the loan', fmt: 'cur', f0: null, f: '{bal[-1]}*{p.lr}' },
      { id: 'wd', label: 'Tax write-off of the asset', fmt: 'cur', f0: null, f: 'IF({yr}<={p.taxLife},{p.cost}/{p.taxLife},0)' },
      { id: 'tsh', label: 'Tax saved on write-off, interest and running cost', fmt: 'cur', f0: null, f: '({wd}+{int}+{p.cost}*{p.maint})*{p.tax}' },
      { id: 'run', label: 'Running and maintenance cost', fmt: 'cur', f0: null, f: '{p.cost}*{p.maint}' },
      { id: 'sale', label: 'Value of the asset at the end of Year 5', fmt: 'cur', f0: null, f: 'IF({yr}=5,{p.cost}*{p.resid},0)' },
      { id: 'cfB', label: 'Cash flow of buying (negative = money out)', fmt: 'cur', bold: true, f0: '-{p.cost}*(1-{p.ltv})', f: '-{prin}-{int}-{run}+{tsh}+{sale}' },
    ] },
    { id: 'lease', title: 'Option 2: Lease, After Tax', rows: [
      { id: 'pmt', label: 'Lease payment', fmt: 'cur', f0: null, f: '{p.cost}*{p.pay}' },
      { id: 'lrun', label: 'Running cost you still pay', fmt: 'cur', f0: null, f: '{p.cost}*{p.maint}*(1-{p.leaseMaint})' },
      { id: 'lts', label: 'Tax saved on payments and running cost', fmt: 'cur', f0: null, f: '({pmt}+{lrun})*{p.tax}' },
      { id: 'dpr', label: 'Deposit paid and refunded', fmt: 'cur', f0: '-{p.cost}*{p.dep}', f: 'IF({yr}=5,{p.cost}*{p.dep},0)' },
      { id: 'cfL', label: 'Cash flow of leasing (negative = money out)', fmt: 'cur', bold: true, f0: '{dpr}', f: '-{pmt}-{lrun}+{lts}+{dpr}' },
    ] },
    { id: 'pv', title: 'Cost in Today\'s Money', rows: [
      { id: 'df', label: 'Discount factor at your cost of money', fmt: 'num2' as never, f0: '1', f: '1/(1+{p.disc})^{yr}' },
      { id: 'pvB', label: 'Buy: cash flow in today\'s money', fmt: 'cur', f0: '{cfB}', f: '{cfB}*{df}' },
      { id: 'pvL', label: 'Lease: cash flow in today\'s money', fmt: 'cur', f0: '{cfL}', f: '{cfL}*{df}' },
      { id: 'af', label: 'Value today of one unit of after-tax lease payment each year', fmt: 'num2' as never, f0: '0', f: '{af[-1]}+{df}*(1-{p.tax})' },
      { id: 'imp', label: 'Lease seen as a loan: cash received now, then payments (before tax)', fmt: 'cur', f0: '{p.cost}-{p.cost}*{p.dep}', f: '-{p.cost}*{p.pay}+IF({yr}=5,{p.cost}*{p.dep}-{p.cost}*{p.resid},0)' },
    ] },
  ],
  kvs: [
    { id: 'costB', label: 'Buy: net cost in today\'s money', fmt: 'cur', f: '-SUM({pvB:0..last})', group: 'Cost' },
    { id: 'costL', label: 'Lease: net cost in today\'s money', fmt: 'cur', f: '-SUM({pvL:0..last})', group: 'Cost' },
    { id: 'save', label: 'Saving from leasing (negative means buying is cheaper)', fmt: 'cur', f: '{kv.costB}-{kv.costL}', group: 'Cost' },
    { id: 'savePct', label: 'Saving as % of the asset price', fmt: 'pct', f: '{kv.save}/{p.cost}', group: 'Cost' },
    { id: 'brk', label: 'Break-even lease payment per year (leasing and buying cost the same)', fmt: 'cur', f: '({kv.costB}-{p.cost}*{p.dep}*(1-{df@last}))/{af@last}-{p.cost}*{p.maint}*(1-{p.leaseMaint})', group: 'Break-even' },
    { id: 'brkPct', label: 'Break-even lease payment as % of price', fmt: 'pct', f: '{kv.brk}/{p.cost}', group: 'Break-even' },
    { id: 'gap', label: 'Your lease payment less the break-even payment (positive = lease too dear)', fmt: 'cur', f: '{p.cost}*{p.pay}-{kv.brk}', group: 'Break-even' },
    { id: 'impl', label: 'Implied yearly interest rate of the lease, before tax', fmt: 'pct', f: 'IRR({imp:0..last})', group: 'Break-even' },
    { id: 'loanRate', label: 'Interest rate on the loan if you buy', fmt: 'pct', f: '{p.lr}', group: 'Break-even' },
    { id: 'eqB', label: 'Your own money needed up front if you buy', fmt: 'cur', f: '{p.cost}*(1-{p.ltv})', group: 'Cash' },
    { id: 'eqL', label: 'Your own money needed up front if you lease (deposit)', fmt: 'cur', f: '{p.cost}*{p.dep}', group: 'Cash' },
    { id: 'chk', label: 'Loan check: balance at Year 5 is zero (must be zero)', fmt: 'cur', f: 'ROUND({bal@last},6)', group: 'Integrity' },
  ],
  kpis: [
    { label: 'Buy: net cost in today\'s money', kv: 'costB' },
    { label: 'Lease: net cost in today\'s money', kv: 'costL' },
    { label: 'Saving from leasing', kv: 'save' },
    { label: 'Break-even lease payment', kv: 'brk' },
    { label: 'Implied interest rate of the lease', kv: 'impl' },
    { label: 'Own money up front if you buy', kv: 'eqB' },
  ],
  charts: [
    { id: 'cf', title: 'Cash flow after tax: buy vs lease', kind: 'bar', fmt: 'cur', series: [{ name: 'Buy', row: 'cfB' }, { name: 'Lease', row: 'cfL' }] },
    { id: 'pv', title: 'Cash flow in today\'s money', kind: 'line', fmt: 'cur', series: [{ name: 'Buy', row: 'pvB' }, { name: 'Lease', row: 'pvL' }] },
    { id: 'loan', title: 'Loan balance if you buy', kind: 'area', fmt: 'cur', series: [{ name: 'Loan', row: 'bal' }] },
  ],
  sens: { title: 'Saving from leasing: your cost of money vs lease payment', rowLabel: 'Cost of money', rowKey: 'disc', rowStep: 0.02, rowFmt: 'pct', colLabel: 'Lease payment (% of price)', colKey: 'pay', colVals: (p) => [-0.04, -0.02, 0, 0.02, 0.04].map((d) => p.pay + d), colFmt: 'pct', kv: 'save', fmt: 'cur' },
  text: ({ p, V, cur }) => {
    const leaseWins = V.save > 0;
    return mk({
      headline: leaseWins ? `Leasing costs ${m0(V.save, cur)} less than buying, in today's money` : `Buying costs ${m0(-V.save, cur)} less than leasing, in today's money`,
      situation: `The asset costs ${m0(p.cost, cur)}. Buying means ${m0(V.eqB, cur)} of your own money and a loan of ${pc1(p.ltv)} at ${pc1(p.lr)}. Leasing means a ${m0(V.eqL, cur)} deposit and ${m0(p.cost * p.pay, cur)} a year.`,
      complication: `Seen as a loan, the lease costs ${pc1(V.impl)} a year before tax against ${pc1(p.lr)} on the bank loan. The lease payment that would make both equal is ${m0(V.brk, cur)} a year; you were quoted ${m0(p.cost * p.pay, cur)}.`,
      resolution: leaseWins ? 'On these numbers, lease it, unless you value owning the asset after Year 5 more than the saving.' : 'On these numbers, buy it, unless cash is too tight to fund the down payment.',
      recommendations: [
        { title: 'Negotiate to the break-even payment', detail: `A lease payment at or below ${m0(V.brk, cur)} a year makes leasing at least as cheap as buying.` },
        { title: 'Test what the asset is worth at the end', detail: 'The value at Year 5 is the least certain number. The Bear case lowers it by ten points.' },
        { title: 'Consider cash, not only cost', detail: `Leasing frees ${m0(V.eqB - V.eqL, cur)} of cash up front. If that cash earns more than your cost of money in the business, leasing is better than the numbers show.` },
      ],
      risks: [
        { risk: 'The asset ends up worth less than assumed', mitigant: 'This hurts the buy option only. Run the Bear case.' },
        { risk: 'Lease terms differ from what was assumed (return conditions, mileage or usage limits, penalties)', mitigant: 'Read the lease contract. Penalties are not modelled.' },
        { risk: 'Tax treatment differs by country and asset type', mitigant: 'Confirm write-off years and rates with your tax adviser. The model assumes simple straight-line write-off.' },
      ],
    });
  },
  deck: { projTitle: 'Buy and lease cash flows, after tax', rows: ['cfB', 'cfL', 'pvB', 'pvL', 'bal'], cashTitle: 'Cost and break-even', coverage: ['costB', 'costL', 'brk', 'impl'], valuationTitle: 'Saving from leasing: cost of money vs lease payment' },
});
