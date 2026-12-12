import type { EngineDef, FieldDef } from '../types/models';
import { KP, K, R, around, sensGrid, sum } from './common';
import { mx, pc } from '../utils/format';

const fields: FieldDef[] = [
  { key: 'openCust', label: 'Opening customers', group: 'Base', fmt: 'int', def: 330 },
  { key: 'arpa', label: 'ARPA (monthly recurring revenue per account, k)', group: 'Base', fmt: 'num2', def: 1.2, entity: 'arpa' },
  { key: 'newCust', label: 'New customers in month 1', group: 'Acquisition', fmt: 'num', def: 60 },
  { key: 'newGrowth', label: 'Growth in new customers per month', group: 'Acquisition', fmt: 'pct', def: 0.025, sc: { bear: -0.015, bull: 0.01, mode: 'add' } },
  { key: 'cac', label: 'CAC per new customer (k)', group: 'Acquisition', fmt: 'num2', def: 5.5, entity: 'cac', sc: { bear: 0.15, bull: -0.1, mode: 'mul' } },
  { key: 'exp', label: 'Expansion MRR (% of opening MRR / month)', group: 'Retention', fmt: 'pct', def: 0.012, sc: { bear: -0.004, bull: 0.003, mode: 'add' } },
  { key: 'contr', label: 'Contraction MRR (% / month)', group: 'Retention', fmt: 'pct', def: 0.004 },
  { key: 'churn', label: 'Churn (% of opening customers and MRR / month)', group: 'Retention', fmt: 'pct', def: 0.015, entity: 'churn', sc: { bear: 0.006, bull: -0.003, mode: 'add' } },
  { key: 'gm', label: 'Gross margin', group: 'Costs', fmt: 'pct', def: 0.78, entity: 'grossMargin' },
  { key: 'rdPct', label: 'R&D (% revenue)', group: 'Costs', fmt: 'pct', def: 0.3 },
  { key: 'gaPct', label: 'G&A (% revenue)', group: 'Costs', fmt: 'pct', def: 0.15 },
  { key: 'cash0', label: 'Opening cash (k)', group: 'Liquidity', fmt: 'cur', def: 12000, entity: 'cash', entityScale: 1000 },
];

export const saas: EngineDef = {
  id: 'saas',
  label: 'SaaS / Startup Unit Economics & Cohort',
  short: 'SaaS Unit Economics',
  description: '36-month ARR waterfall with new, expansion and churned MRR, LTV, CAC, payback, NDR and Rule of 40.',
  keywords: [[/saas|startup|start-up|arr\b|mrr|ltv|cac|churn|unit economics|cohort|rule of 40|series [abc]|net dollar retention|ndr/g, 3]],
  unit: 'k',
  fields,
  datasets: [],
  build(p, _d, ctx) {
    const N = 36;
    const cols = Array.from({ length: N }, (_, i) => `M${i + 1}`);
    const z = () => new Array(N).fill(0);
    const A: Record<string, number[]> = {};
    for (const k of ['m', 'openC', 'newC', 'churnC', 'closeC', 'openM', 'newM', 'expM', 'contrM', 'churnM', 'closeM', 'arr', 'arpaR', 'rev', 'cogs', 'gp', 'sm', 'rd', 'ga', 'fcf', 'cum', 'cash']) A[k] = z();
    for (let i = 0; i < N; i++) {
      A.m[i] = i + 1;
      A.openC[i] = i === 0 ? p.openCust : A.closeC[i - 1];
      A.newC[i] = p.newCust * Math.pow(1 + p.newGrowth, i);
      A.churnC[i] = A.openC[i] * p.churn;
      A.closeC[i] = A.openC[i] + A.newC[i] - A.churnC[i];
      A.openM[i] = i === 0 ? p.openCust * p.arpa : A.closeM[i - 1];
      A.newM[i] = A.newC[i] * p.arpa;
      A.expM[i] = A.openM[i] * p.exp;
      A.contrM[i] = A.openM[i] * p.contr;
      A.churnM[i] = A.openM[i] * p.churn;
      A.closeM[i] = A.openM[i] + A.newM[i] + A.expM[i] - A.contrM[i] - A.churnM[i];
      A.arr[i] = A.closeM[i] * 12;
      A.arpaR[i] = A.closeM[i] / A.closeC[i];
      A.rev[i] = (A.openM[i] + A.closeM[i]) / 2;
      A.cogs[i] = A.rev[i] * (1 - p.gm);
      A.gp[i] = A.rev[i] - A.cogs[i];
      A.sm[i] = A.newC[i] * p.cac;
      A.rd[i] = A.rev[i] * p.rdPct;
      A.ga[i] = A.rev[i] * p.gaPct;
      A.fcf[i] = A.gp[i] - A.sm[i] - A.rd[i] - A.ga[i];
      A.cum[i] = (i ? A.cum[i - 1] : 0) + A.fcf[i];
      A.cash[i] = p.cash0 + A.cum[i];
    }
    const ltv = (p.arpa * p.gm) / p.churn;
    const ltvCac = ltv / p.cac;
    const payback = p.cac / (p.arpa * p.gm);
    const ndr = Math.pow(1 + p.exp - p.contr - p.churn, 12);
    const growth3 = A.arr[35] / A.arr[23] - 1;
    const fcfM3 = sum(A.fcf.slice(24, 36)) / sum(A.rev.slice(24, 36));
    const rule40 = growth3 + fcfM3;
    const peakBurn = -Math.min(0, Math.min(...A.cum));
    const minCash = Math.min(...A.cash);
    const be = A.fcf.findIndex((x) => x > 0);
    const sens = ctx.noSens
      ? undefined
      : sensGrid({
          title: 'LTV : CAC ratio: monthly churn vs CAC',
          rowLabel: 'Monthly churn',
          colLabel: 'CAC (k)',
          rowVals: [0.008, 0.011, p.churn, 0.02, 0.025].sort((a, b) => a - b),
          colVals: around(p.cac, p.cac * 0.2),
          rowFmt: 'pct',
          colFmt: 'num2',
          fmt: 'x',
          f: '{p.arpa}*{p.gm}/{r}/{c}',
          baseRow: 0,
          eval: (r, c) => (p.arpa * p.gm) / r / c,
        });
    const ann = (fn: (y: number) => number) => [0, 1, 2].map(fn);
    const rngY = (id: string, y: number) => `SUM({${id}:${12 * y}..${12 * y + 11}})`;
    const schedules = [
      {
        id: 'mrr',
        title: 'Monthly MRR / ARR Waterfall (36 months)',
        columns: cols,
        rows: [
          R('m', 'Month', A.m, 'int'),
          R('openM', 'Opening MRR', A.openM, 'cur', { f: 'IF({m}=1,{p.openCust}*{p.arpa},{closeM[-1]})' }),
          R('newM', '+ New MRR', A.newM, 'cur', { f: '{newC}*{p.arpa}' }),
          R('expM', '+ Expansion MRR', A.expM, 'cur', { f: '{openM}*{p.exp}' }),
          R('contrM', '- Contraction MRR', A.contrM, 'cur', { f: '{openM}*{p.contr}' }),
          R('churnM', '- Churned MRR', A.churnM, 'cur', { f: '{openM}*{p.churn}' }),
          R('closeM', 'Closing MRR', A.closeM, 'cur', { bold: true, f: '{openM}+{newM}+{expM}-{contrM}-{churnM}' }),
          R('arr', 'ARR (closing MRR x 12)', A.arr, 'cur', { bold: true, f: '{closeM}*12' }),
        ],
      },
      {
        id: 'cust',
        title: 'Customers',
        columns: cols,
        rows: [
          R('openC', 'Opening customers', A.openC, 'num', { f: 'IF({m}=1,{p.openCust},{closeC[-1]})' }),
          R('newC', '+ New customers', A.newC, 'num', { f: '{p.newCust}*(1+{p.newGrowth})^({m}-1)' }),
          R('churnC', '- Churned customers', A.churnC, 'num', { f: '{openC}*{p.churn}' }),
          R('closeC', 'Closing customers', A.closeC, 'num', { bold: true, f: '{openC}+{newC}-{churnC}' }),
          R('arpaR', 'ARPA (monthly, k)', A.arpaR, 'num2', { f: '{closeM}/{closeC}' }),
        ],
      },
      {
        id: 'pl',
        title: 'Operating P&L and Cash',
        columns: cols,
        rows: [
          R('rev', 'Revenue (average MRR)', A.rev, 'cur', { bold: true, f: '({openM}+{closeM})/2' }),
          R('cogs', 'Cost of revenue', A.cogs, 'cur', { f: '{rev}*(1-{p.gm})' }),
          R('gp', 'Gross profit', A.gp, 'cur', { f: '{rev}-{cogs}' }),
          R('sm', 'Sales and marketing (CAC x new customers)', A.sm, 'cur', { f: '{newC}*{p.cac}' }),
          R('rd', 'R&D', A.rd, 'cur', { f: '{rev}*{p.rdPct}' }),
          R('ga', 'G&A', A.ga, 'cur', { f: '{rev}*{p.gaPct}' }),
          R('fcf', 'Free cash flow (operating)', A.fcf, 'cur', { bold: true, f: '{gp}-{sm}-{rd}-{ga}' }),
          R('cum', 'Cumulative free cash flow', A.cum, 'cur', { f: '{cum[-1]}+{fcf}' }),
          R('cash', 'Cash balance', A.cash, 'cur', { bold: true, f: '{p.cash0}+{cum}' }),
        ],
      },
      {
        id: 'ann',
        title: 'Annual Summary',
        columns: ['Year 1', 'Year 2', 'Year 3'],
        rows: [
          R('aArr', 'Ending ARR', ann((y) => A.arr[12 * y + 11]), 'cur', { bold: true, f: (c) => `{arr@${12 * c + 11}}` }),
          R('aRev', 'Revenue', ann((y) => sum(A.rev.slice(12 * y, 12 * y + 12))), 'cur', { f: (c) => rngY('rev', c) }),
          R('aNew', 'New customers', ann((y) => sum(A.newC.slice(12 * y, 12 * y + 12))), 'num', { f: (c) => rngY('newC', c) }),
          R('aFcf', 'Free cash flow', ann((y) => sum(A.fcf.slice(12 * y, 12 * y + 12))), 'cur', { f: (c) => rngY('fcf', c) }),
          R('aCash', 'Ending cash', ann((y) => A.cash[12 * y + 11]), 'cur', { f: (c) => `{cash@${12 * c + 11}}` }),
        ],
      },
    ];
    const valuation = [
      K('arr12', 'ARR at month 12', A.arr[11], 'cur', '{arr@11}', 'ARR'),
      K('arr24', 'ARR at month 24', A.arr[23], 'cur', '{arr@23}', 'ARR'),
      K('arr36', 'ARR at month 36', A.arr[35], 'cur', '{arr@35}', 'ARR'),
      K('ltv', 'LTV per customer (ARPA x GM / churn)', ltv, 'cur', '{p.arpa}*{p.gm}/{p.churn}', 'Unit economics'),
      K('cac', 'CAC per new customer', p.cac, 'cur', '{p.cac}', 'Unit economics'),
      K('ltvCac', 'LTV : CAC', ltvCac, 'x', '{kv.ltv}/{kv.cac}', 'Unit economics'),
      K('payback', 'CAC payback (months, gross-margin basis)', payback, 'num', '{kv.cac}/({p.arpa}*{p.gm})', 'Unit economics'),
      K('ndr', 'Net dollar retention (annualised)', ndr, 'pct', '(1+{p.exp}-{p.contr}-{p.churn})^12', 'Retention'),
      K('g3', 'ARR growth, year 3', growth3, 'pct', '{arr@35}/{arr@23}-1', 'Rule of 40'),
      K('fm3', 'Free cash flow margin, year 3', fcfM3, 'pct', 'SUM({fcf:24..35})/SUM({rev:24..35})', 'Rule of 40'),
      K('r40', 'Rule of 40 score', rule40, 'pct', '{kv.g3}+{kv.fm3}', 'Rule of 40'),
      K('peak', 'Peak cumulative cash burn', peakBurn, 'cur', '-MIN(0,MIN({cum:*}))', 'Liquidity'),
      K('minCash', 'Minimum cash balance', minCash, 'cur', 'MIN({cash:*})', 'Liquidity'),
    ];
    const cur = ctx.currency;
    void cur;
    return {
      kpis: [
        KP('ARR (month 36)', A.arr[35], 'cur', '{kv.arr36}', 'k'),
        KP('LTV : CAC', ltvCac, 'x', '{kv.ltvCac}'),
        KP('CAC payback', payback, 'num', '{kv.payback}', 'months'),
        KP('Net dollar retention', ndr, 'pct', '{kv.ndr}'),
        KP('Rule of 40', rule40, 'pct', '{kv.r40}', 'year 3'),
        KP('Peak cash burn', peakBurn, 'cur', '{kv.peak}', 'k'),
      ],
      schedules,
      valuation,
      sens,
      charts: [
        {
          id: 'proj', title: 'ARR and monthly MRR movements', kind: 'combo', categories: cols, fmt: 'cur',
          series: [
            { name: 'New MRR', values: A.newM, type: 'bar' },
            { name: 'Expansion MRR', values: A.expM, type: 'bar' },
            { name: 'Contraction MRR', values: A.contrM.map((x) => -x), type: 'bar' },
            { name: 'Churned MRR', values: A.churnM.map((x) => -x), type: 'bar' },
            { name: 'ARR', values: A.arr, type: 'line' },
          ],
        },
        { id: 'cash', title: 'Cash and cumulative free cash flow', kind: 'line', categories: cols, fmt: 'cur', series: [{ name: 'Cash balance', values: A.cash }, { name: 'Cumulative FCF', values: A.cum }] },
        { id: 'cust', title: 'Customers', kind: 'area', categories: cols, fmt: 'num', series: [{ name: 'Closing customers', values: A.closeC }] },
      ],
      commentary: {
        headline: `ARR scales to ${Math.round(A.arr[35]).toLocaleString('en-US')}k with LTV:CAC of ${mx(ltvCac)} and ${payback.toFixed(1)}-month payback`,
        situation: `The business starts with ${p.openCust.toFixed(0)} customers at ${p.arpa.toFixed(2)}k monthly ARPA and adds ${p.newCust.toFixed(0)} customers a month growing ${pc(p.newGrowth)} monthly.`,
        complication: `Monthly churn of ${pc(p.churn)} and CAC of ${p.cac.toFixed(2)}k per customer drive a ${Math.round(peakBurn).toLocaleString('en-US')}k peak cash burn before growth funds itself.`,
        resolution: `Net dollar retention of ${pc(ndr, 0)} and ${mx(ltvCac)} LTV:CAC take the Rule of 40 score to ${pc(rule40, 0)} in year 3; minimum cash is ${Math.round(minCash).toLocaleString('en-US')}k.`,
        recommendations: [
          { title: 'Attack churn first', detail: 'Each 0.5pt of monthly churn is worth more LTV than a 10% CAC reduction; see the sensitivity grid.' },
          { title: 'Fund to the burn peak', detail: `Raise or reserve at least ${Math.round(peakBurn * 1.25).toLocaleString('en-US')}k to cover the peak burn with 25% headroom.` },
          { title: 'Push expansion revenue', detail: `NDR of ${pc(ndr, 0)} means the installed base grows even with no new logos.` },
        ],
        risks: [
          { risk: 'CAC inflation as channels saturate', mitigant: 'Track blended and paid CAC monthly; cap spend by payback threshold.' },
          { risk: 'Churn rises in newer cohorts', mitigant: 'Cohort-level retention reviews and onboarding investment.' },
          { risk: 'Funding window closes', mitigant: 'Maintain 18+ months of runway at all times.' },
        ],
      },
      deck: {
        projTitle: 'ARR, revenue and free cash flow by year',
        projTable: {
          columns: ['Year 1', 'Year 2', 'Year 3'],
          rows: [
            { label: 'Ending ARR (k)', values: ann((y) => A.arr[12 * y + 11]), fmt: 'cur', bold: true },
            { label: 'Revenue (k)', values: ann((y) => sum(A.rev.slice(12 * y, 12 * y + 12))), fmt: 'cur' },
            { label: 'Free cash flow (k)', values: ann((y) => sum(A.fcf.slice(12 * y, 12 * y + 12))), fmt: 'cur' },
            { label: 'Ending cash (k)', values: ann((y) => A.cash[12 * y + 11]), fmt: 'cur' },
          ],
        },
        cashTitle: 'Cash burn, runway and retention',
        coverage: [
          { label: 'Peak cash burn (k)', value: peakBurn, fmt: 'cur' },
          { label: 'Minimum cash (k)', value: minCash, fmt: 'cur' },
          { label: 'Net dollar retention', value: ndr, fmt: 'pct' },
          { label: 'FCF breakeven month', value: be >= 0 ? be + 1 : 0, fmt: 'int' },
        ],
        valuationTitle: 'Unit economics and Rule of 40',
      },
    };
  },
};
