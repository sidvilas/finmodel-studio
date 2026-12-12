import type { EngineDef, FieldDef } from '../types/models';
import { KP, K, R, around, fromCol, mean, sensGrid, sum } from './common';
import { money } from '../utils/format';

const fields: FieldDef[] = [
  { key: 'weeklySales', label: 'Weekly sales (invoiced)', group: 'Receipts', fmt: 'cur', def: 8.5, entity: 'revenue', entityScale: 1 / 52, sc: { bear: -0.08, bull: 0.05, mode: 'mul' } },
  { key: 'wkGrowth', label: 'Weekly sales growth', group: 'Receipts', fmt: 'pct', def: 0.004 },
  { key: 'c0', label: 'Collected in week of sale', group: 'Receipts', fmt: 'pct', def: 0.05 },
  { key: 'c1', label: 'Collected after 2 weeks', group: 'Receipts', fmt: 'pct', def: 0.25 },
  { key: 'c2', label: 'Collected after 4 weeks', group: 'Receipts', fmt: 'pct', def: 0.4, sc: { bear: -0.08, bull: 0.03, mode: 'add' } },
  { key: 'c3', label: 'Collected after 6 weeks', group: 'Receipts', fmt: 'pct', def: 0.3, sc: { bear: 0.08, bull: -0.03, mode: 'add' } },
  { key: 'cogsPct', label: 'Purchases (% of sales)', group: 'Disbursements', fmt: 'pct', def: 0.55, entity: 'cogsPct' },
  { key: 'payroll', label: 'Payroll (bi-weekly)', group: 'Disbursements', fmt: 'cur', def: 5.2 },
  { key: 'rent', label: 'Rent and facilities (monthly)', group: 'Disbursements', fmt: 'cur', def: 4 },
  { key: 'otherOpex', label: 'Other opex (weekly)', group: 'Disbursements', fmt: 'cur', def: 1.1 },
  { key: 'capexWk', label: 'Capex (weekly)', group: 'Disbursements', fmt: 'cur', def: 0.4 },
  { key: 'dio', label: 'Inventory days (DIO)', group: 'Working capital', fmt: 'num', def: 55 },
  { key: 'cash0', label: 'Opening cash', group: 'Liquidity', fmt: 'cur', def: 12, entity: 'cash' },
  { key: 'minCash', label: 'Minimum cash balance', group: 'Liquidity', fmt: 'cur', def: 8 },
  { key: 'rev0', label: 'Opening revolver balance', group: 'Liquidity', fmt: 'cur', def: 10 },
  { key: 'revLimit', label: 'Revolver limit', group: 'Liquidity', fmt: 'cur', def: 40 },
  { key: 'revRate', label: 'Revolver interest rate', group: 'Liquidity', fmt: 'pct', def: 0.09, entity: 'interestRate' },
];

export const cash13: EngineDef = {
  id: 'cash13',
  label: '13-Week Cash Flow & Working Capital',
  short: '13-Week Cash',
  description: 'Weekly receipts and disbursements, DSO/DIO/DPO and an automatic revolver draw / repay sweep.',
  keywords: [[/13[- ]?week|thirteen[- ]week|weekly cash|cash ?flow forecast|liquidity|working capital|revolver|dso|dpo/g, 3]],
  unit: 'm',
  fields,
  datasets: [],
  build(p, _d, ctx) {
    const W = 13;
    const cols = ['Open', ...Array.from({ length: W }, (_, i) => `W${i + 1}`)];
    const z = () => new Array(W + 1).fill(0);
    const hist = (t: number) => p.weeklySales * Math.pow(1 + p.wkGrowth, t - 1); // sales in week t (t<=0 is history)
    const lags: [number, number][] = [[0, p.c0], [2, p.c1], [4, p.c2], [6, p.c3]];
    const wk = z(), sales = z(), runoff = z(), coll = z(), purch = z(), apRun = z(), pay = z(), payroll = z(), rent = z(), other = z(), capex = z(), intr = z();
    const disb = z(), net = z(), pre = z(), draw = z(), rev = z(), cash = z(), ar = z(), ap = z(), gap = z();
    for (let t = 1; t <= W; t++) {
      wk[t] = t;
      sales[t] = hist(t);
    }
    // opening AR: uncollected share of history sales (weeks -5..0)
    ar[0] = 0;
    for (let j = -5; j <= 0; j++) for (const [lag, share] of lags) if (j + lag > 0) ar[0] += share * hist(j);
    ap[0] = 0;
    for (let j = -3; j <= 0; j++) ap[0] += p.cogsPct * hist(j);
    cash[0] = p.cash0;
    rev[0] = p.rev0;
    for (let t = 1; t <= W; t++) {
      runoff[t] = 0;
      for (const [lag, share] of lags) if (t - lag <= 0) runoff[t] += share * hist(t - lag);
      coll[t] = lags.reduce((s, [lag, share]) => s + (t - lag >= 1 ? share * sales[t - lag] : 0), 0) + runoff[t];
      purch[t] = sales[t] * p.cogsPct;
      apRun[t] = t - 4 <= 0 ? p.cogsPct * hist(t - 4) : 0;
      pay[t] = (t - 4 >= 1 ? purch[t - 4] : 0) + apRun[t];
      payroll[t] = t % 2 === 0 ? p.payroll : 0;
      rent[t] = t % 4 === 1 ? p.rent : 0;
      other[t] = p.otherOpex;
      capex[t] = p.capexWk;
      intr[t] = t % 4 === 0 ? (rev[t - 1] * p.revRate) / 12 : 0;
      disb[t] = pay[t] + payroll[t] + rent[t] + other[t] + capex[t] + intr[t];
      net[t] = coll[t] - disb[t];
      pre[t] = cash[t - 1] + net[t];
      draw[t] = Math.min(p.revLimit - rev[t - 1], Math.max(-rev[t - 1], p.minCash - pre[t]));
      rev[t] = rev[t - 1] + draw[t];
      cash[t] = pre[t] + draw[t];
      ar[t] = ar[t - 1] + sales[t] - coll[t];
      ap[t] = ap[t - 1] + purch[t] - pay[t];
      gap[t] = Math.max(0, p.minCash - cash[t]);
    }
    const w1 = (f: string) => fromCol(1, f);
    const sl = (a: number[]) => a.slice(1);
    const minCash = Math.min(...sl(cash));
    const peakRev = Math.max(...rev);
    const totRec = sum(coll);
    const dso = ar[W] / mean(sl(sales)) * 7;
    const dpo = ap[W] / mean(sl(purch)) * 7;
    const ccc = dso + p.dio - dpo;
    const gapMax = Math.max(...sl(gap));

    const schedules = [
      {
        id: 'wk',
        title: '13-Week Cash Flow',
        columns: cols,
        rows: [
          R('wk', 'Week number', wk, 'int'),
          R('sales', 'Invoiced sales', sales, 'cur', { f: (c) => (c === 0 ? null : c === 1 ? '{p.weeklySales}' : '{sales[-1]}*(1+{p.wkGrowth})') }),
          R('runoff', 'Opening AR run-off (history)', runoff, 'cur'),
          R('coll', 'Customer receipts', coll, 'cur', { bold: true, f: w1('{p.c0}*{sales}+{p.c1}*{sales[-2]}+{p.c2}*{sales[-4]}+{p.c3}*{sales[-6]}+{runoff}') }),
          R('purch', 'Purchases (accrued)', purch, 'cur', { f: w1('{sales}*{p.cogsPct}') }),
          R('apRun', 'Opening AP run-off (history)', apRun, 'cur'),
          R('pay', 'Supplier payments (4-week terms)', pay, 'cur', { f: w1('{purch[-4]}+{apRun}') }),
          R('payroll', 'Payroll', payroll, 'cur', { f: w1('IF(MOD({wk},2)=0,{p.payroll},0)') }),
          R('rent', 'Rent and facilities', rent, 'cur', { f: w1('IF(MOD({wk},4)=1,{p.rent},0)') }),
          R('other', 'Other opex', other, 'cur', { f: w1('{p.otherOpex}') }),
          R('capex', 'Capex', capex, 'cur', { f: w1('{p.capexWk}') }),
          R('intr', 'Revolver interest (monthly)', intr, 'cur', { f: w1('IF(MOD({wk},4)=0,{rev[-1]}*{p.revRate}/12,0)') }),
          R('disb', 'Total disbursements', disb, 'cur', { bold: true, f: w1('{pay}+{payroll}+{rent}+{other}+{capex}+{intr}') }),
          R('net', 'Net cash flow before revolver', net, 'cur', { bold: true, f: w1('{coll}-{disb}') }),
        ],
      },
      {
        id: 'rv',
        title: 'Liquidity and Revolver Sweep',
        columns: cols,
        rows: [
          R('pre', 'Cash before revolver', pre, 'cur', { f: w1('{cash[-1]}+{net}') }),
          R('draw', 'Revolver draw / (repayment)', draw, 'cur', { f: w1('MIN({p.revLimit}-{rev[-1]},MAX(-{rev[-1]},{p.minCash}-{pre}))') }),
          R('rev', 'Revolver balance', rev, 'cur', { bold: true, f: w1('{rev[-1]}+{draw}') }),
          R('cash', 'Ending cash', cash, 'cur', { bold: true, f: w1('{pre}+{draw}') }),
          R('gap', 'Funding gap vs minimum cash', gap, 'cur', { f: w1('MAX(0,{p.minCash}-{cash})') }),
          R('ar', 'Accounts receivable', ar, 'cur', { f: w1('{ar[-1]}+{sales}-{coll}') }),
          R('ap', 'Accounts payable', ap, 'cur', { f: w1('{ap[-1]}+{purch}-{pay}') }),
        ],
      },
    ];
    const valuation = [
      K('minCash', 'Minimum ending cash balance', minCash, 'cur', 'MIN({cash:1..last})', 'Liquidity'),
      K('peakRev', 'Peak revolver balance', peakRev, 'cur', 'MAX({rev:*})', 'Liquidity'),
      K('endCash', 'Ending cash (Week 13)', cash[W], 'cur', '{cash@last}', 'Liquidity'),
      K('headroom', 'Revolver headroom at peak', p.revLimit - peakRev, 'cur', '{p.revLimit}-{kv.peakRev}', 'Liquidity'),
      K('gapMax', 'Largest funding gap', gapMax, 'cur', 'MAX({gap:1..last})', 'Liquidity'),
      K('totRec', 'Total receipts (13 weeks)', totRec, 'cur', 'SUM({coll:*})', 'Flows'),
      K('dso', 'DSO (days)', dso, 'num', '{ar@last}/AVERAGE({sales:1..last})*7', 'Working capital'),
      K('dio', 'DIO (days, input)', p.dio, 'num', '{p.dio}', 'Working capital'),
      K('dpo', 'DPO (days)', dpo, 'num', '{ap@last}/AVERAGE({purch:1..last})*7', 'Working capital'),
      K('ccc', 'Cash conversion cycle (days)', ccc, 'num', '{kv.dso}+{kv.dio}-{kv.dpo}', 'Working capital'),
    ];
    const sens = ctx.noSens
      ? undefined
      : sensGrid({
          title: 'Peak revolver balance: weekly sales vs payroll',
          rowLabel: 'Weekly sales',
          colLabel: 'Payroll (bi-weekly)',
          rowVals: around(p.weeklySales, p.weeklySales * 0.05),
          colVals: around(p.payroll, p.payroll * 0.08),
          rowFmt: 'cur',
          colFmt: 'cur',
          fmt: 'cur',
          eval: (r, c) => cash13.build({ ...p, weeklySales: r, payroll: c }, _d, { ...ctx, noSens: true }).valuation.find((k) => k.id === 'peakRev')!.value,
        });
    const cur = ctx.currency;
    const wkc = cols.slice(1);
    return {
      kpis: [
        KP('Minimum cash', minCash, 'cur', '{kv.minCash}', `floor ${money(p.minCash, cur)}`),
        KP('Peak revolver', peakRev, 'cur', '{kv.peakRev}', `limit ${money(p.revLimit, cur)}`),
        KP('Ending cash (W13)', cash[W], 'cur', '{kv.endCash}'),
        KP('Total receipts', totRec, 'cur', '{kv.totRec}'),
        KP('DSO (days)', dso, 'num', '{kv.dso}'),
        KP('Cash conversion cycle', ccc, 'num', '{kv.ccc}', 'days'),
      ],
      schedules,
      valuation,
      sens,
      charts: [
        {
          id: 'flows', title: 'Weekly receipts vs disbursements', kind: 'combo', categories: wkc, fmt: 'cur',
          series: [
            { name: 'Receipts', values: sl(coll), type: 'bar' },
            { name: 'Disbursements', values: sl(disb), type: 'bar' },
            { name: 'Net cash flow', values: sl(net), type: 'line' },
          ],
        },
        { id: 'liq', title: 'Cash and revolver balance', kind: 'line', categories: wkc, fmt: 'cur', series: [{ name: 'Ending cash', values: sl(cash) }, { name: 'Revolver', values: sl(rev) }] },
        { id: 'draw', title: 'Revolver draw / (repayment)', kind: 'bar', categories: wkc, fmt: 'cur', series: [{ name: 'Draw / repay', values: sl(draw) }] },
      ],
      commentary: {
        headline: `Liquidity holds above the ${money(p.minCash, cur)} floor with the revolver peaking at ${money(peakRev, cur)} of ${money(p.revLimit, cur)}`,
        situation: `The 13-week view opens with ${money(p.cash0, cur)} of cash and ${money(p.rev0, cur)} drawn on the revolver, with receipts of ${money(totRec, cur)} expected over the period.`,
        complication: `Receipts lag sales by up to six weeks while payroll, rent and supplier terms fall on fixed dates, so cash dips in the weeks where those payments cluster.`,
        resolution: `The revolver sweep keeps cash at ${money(minCash, cur)} or better, with a largest funding gap of ${money(gapMax, cur)} and a cash conversion cycle of ${ccc.toFixed(0)} days.`,
        recommendations: [
          { title: 'Pull collections forward', detail: `Each day of DSO is worth about ${money(mean(sl(sales)) / 7, cur)} of cash.` },
          { title: 'Re-time disbursements', detail: 'Avoid paying rent, payroll and large suppliers in the same week.' },
          { title: 'Agree a headroom trigger', detail: `Escalate if revolver headroom falls below ${money(p.revLimit - peakRev, cur)}.` },
        ],
        risks: [
          { risk: 'Customer payment slippage', mitigant: 'Weekly collections calls on the top 20 balances.' },
          { risk: 'Revolver limit breach', mitigant: 'Pre-agree a temporary limit increase with the lender.' },
          { risk: 'Supplier term tightening', mitigant: 'Dual-source critical suppliers and monitor credit insurance cover.' },
        ],
      },
      deck: {
        projTitle: 'Weekly cash build and revolver usage',
        projTable: {
          columns: ['W1', 'W4', 'W7', 'W10', 'W13'],
          rows: [
            { label: 'Receipts', values: [1, 4, 7, 10, 13].map((i) => coll[i]), fmt: 'cur', bold: true },
            { label: 'Disbursements', values: [1, 4, 7, 10, 13].map((i) => disb[i]), fmt: 'cur' },
            { label: 'Ending cash', values: [1, 4, 7, 10, 13].map((i) => cash[i]), fmt: 'cur' },
            { label: 'Revolver balance', values: [1, 4, 7, 10, 13].map((i) => rev[i]), fmt: 'cur' },
          ],
        },
        cashTitle: 'Working capital and revolver headroom',
        coverage: [
          { label: 'DSO (days)', value: dso, fmt: 'num' },
          { label: 'DPO (days)', value: dpo, fmt: 'num' },
          { label: 'Cash conversion cycle', value: ccc, fmt: 'num' },
          { label: 'Revolver headroom at peak', value: p.revLimit - peakRev, fmt: 'cur' },
        ],
        valuationTitle: 'Liquidity summary',
      },
    };
  },
};
