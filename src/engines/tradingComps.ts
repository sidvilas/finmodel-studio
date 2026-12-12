import type { DatasetDef, EngineDef, FieldDef } from '../types/models';
import { KP, K, R, around, getRows, median, mean, num, percentile, sensGrid } from './common';
import { money, mx } from '../utils/format';

const fields: FieldDef[] = [
  { key: 'tRevenue', label: 'Target LTM revenue', group: 'Target', fmt: 'cur', def: 1000, entity: 'revenue' },
  { key: 'tEbitda', label: 'Target LTM EBITDA', group: 'Target', fmt: 'cur', def: 220, entity: 'ebitda' },
  { key: 'tNI', label: 'Target LTM net income', group: 'Target', fmt: 'cur', def: 120 },
  { key: 'netDebt', label: 'Target net debt', group: 'Target', fmt: 'cur', def: 200, entity: 'netDebt' },
  { key: 'shares', label: 'Target diluted shares (m)', group: 'Target', fmt: 'num', def: 100, entity: 'shares' },
  { key: 'adj', label: 'Premium / (discount) to peer multiples', group: 'Valuation', fmt: 'pct', def: 0, sc: { bear: -0.1, bull: 0.1, mode: 'add' } },
];

const datasets: DatasetDef[] = [
  {
    key: 'peers',
    label: 'Peer set (illustrative, replace with your comparables)',
    maxRows: 12,
    cols: [
      { key: 'name', label: 'Company', fmt: 'num', text: true },
      { key: 'price', label: 'Share price', fmt: 'price' },
      { key: 'shares', label: 'Shares (m)', fmt: 'num' },
      { key: 'debt', label: 'Debt', fmt: 'cur' },
      { key: 'cash', label: 'Cash', fmt: 'cur' },
      { key: 'revenue', label: 'LTM revenue', fmt: 'cur' },
      { key: 'ebitda', label: 'LTM EBITDA', fmt: 'cur' },
      { key: 'netIncome', label: 'LTM net income', fmt: 'cur' },
    ],
    rows: [
      { name: 'Alpha Industrial', price: 33, shares: 180, debt: 900, cash: 250, revenue: 3200, ebitda: 640, netIncome: 310 },
      { name: 'Beta Systems', price: 21, shares: 260, debt: 600, cash: 320, revenue: 2400, ebitda: 456, netIncome: 230 },
      { name: 'Gamma Holdings', price: 46, shares: 95, debt: 700, cash: 180, revenue: 2100, ebitda: 357, netIncome: 170 },
      { name: 'Delta Group', price: 14.5, shares: 420, debt: 1100, cash: 300, revenue: 3800, ebitda: 570, netIncome: 260 },
      { name: 'Epsilon Corp', price: 26, shares: 150, debt: 450, cash: 210, revenue: 1500, ebitda: 285, netIncome: 150 },
      { name: 'Zeta Partners', price: 41, shares: 120, debt: 820, cash: 140, revenue: 2650, ebitda: 477, netIncome: 215 },
      { name: 'Eta Services', price: 17.5, shares: 300, debt: 380, cash: 260, revenue: 1900, ebitda: 380, netIncome: 205 },
      { name: 'Theta Global', price: 36, shares: 210, debt: 1500, cash: 400, revenue: 4700, ebitda: 799, netIncome: 350 },
    ],
  },
];

export const tradingComps: EngineDef = {
  id: 'tradingComps',
  label: 'Trading Comps (Comparable Companies)',
  short: 'Trading Comps',
  description: 'Market cap, EV, EV/Revenue, EV/EBITDA and P/E for a peer set with quartile statistics and football field.',
  keywords: [[/trading comps?|comparable compan|comps\b|peer multiples?|peer group|relative valuation|trading multiples?/g, 3.5]],
  unit: 'm',
  fields,
  datasets,
  build(p, d, ctx) {
    const peers = getRows(d, 'peers');
    const N = Math.max(1, peers.length);
    const names = peers.map((r) => String(r.name));
    const z = () => new Array(N).fill(0);
    const price = z(), shares = z(), mcap = z(), debt = z(), cash = z(), ev = z(), rev = z(), ebitda = z(), ni = z(), evrev = z(), evebitda = z(), pe = z(), margin = z();
    peers.forEach((r, i) => {
      price[i] = num(r, 'price'); shares[i] = num(r, 'shares'); debt[i] = num(r, 'debt'); cash[i] = num(r, 'cash');
      rev[i] = num(r, 'revenue'); ebitda[i] = num(r, 'ebitda'); ni[i] = num(r, 'netIncome');
      mcap[i] = price[i] * shares[i];
      ev[i] = mcap[i] + debt[i] - cash[i];
      evrev[i] = rev[i] > 0 ? ev[i] / rev[i] : NaN;
      evebitda[i] = ebitda[i] > 0 ? ev[i] / ebitda[i] : NaN;
      pe[i] = ni[i] > 0 ? mcap[i] / ni[i] : NaN;
      margin[i] = rev[i] > 0 ? ebitda[i] / rev[i] : NaN;
    });
    const fin = (a: number[]) => a.filter((x) => Number.isFinite(x));
    const stats = (a: number[]) => {
      const f = fin(a);
      return { mean: mean(f), med: median(f), p25: percentile(f, 0.25), p75: percentile(f, 0.75) };
    };
    const sRev = stats(evrev), sEb = stats(evebitda), sPe = stats(pe);
    const a = 1 + p.adj;
    const impEv = (m: number, metric: number) => m * a * metric;
    const impPeEv = (m: number) => m * a * p.tNI + p.netDebt;
    const imp = {
      rev: [impEv(sRev.p25, p.tRevenue), impEv(sRev.med, p.tRevenue), impEv(sRev.p75, p.tRevenue)],
      eb: [impEv(sEb.p25, p.tEbitda), impEv(sEb.med, p.tEbitda), impEv(sEb.p75, p.tEbitda)],
      pe: [impPeEv(sPe.p25), impPeEv(sPe.med), impPeEv(sPe.p75)],
    };
    const evBlend = (imp.rev[1] + imp.eb[1] + imp.pe[1]) / 3;
    const eqV = evBlend - p.netDebt;
    const price0 = eqV / p.shares;
    const rng = `0..${N - 1}`;
    const guardDiv = (num_: string, den: string) => `IF(${den}>0,${num_}/${den},"n.m.")`;

    const schedules = [
      {
        id: 'comps',
        title: 'Comparable Companies Analysis',
        columns: names,
        rows: [
          R('price', 'Share price', price, 'price'),
          R('shares', 'Shares outstanding (m)', shares, 'num'),
          R('mcap', 'Market capitalisation', mcap, 'cur', { bold: true, f: '{price}*{shares}' }),
          R('debt', 'Debt', debt, 'cur'),
          R('cash', 'Cash', cash, 'cur'),
          R('ev', 'Enterprise value', ev, 'cur', { bold: true, f: '{mcap}+{debt}-{cash}' }),
          R('rev', 'LTM revenue', rev, 'cur'),
          R('ebitda', 'LTM EBITDA', ebitda, 'cur'),
          R('ni', 'LTM net income', ni, 'cur'),
          R('margin', 'EBITDA margin', margin, 'pct', { f: guardDiv('{ebitda}', '{rev}') }),
          R('evrev', 'EV / Revenue', evrev, 'x', { f: guardDiv('{ev}', '{rev}') }),
          R('evebitda', 'EV / EBITDA', evebitda, 'x', { f: guardDiv('{ev}', '{ebitda}') }),
          R('pe', 'P / E', pe, 'x', { f: guardDiv('{mcap}', '{ni}') }),
        ],
      },
    ];
    const stat = (id: string, label: string, v: number, fn: string, row: string) =>
      K(id, label, v, 'x', `${fn.replace('RANGE', `{${row}:${rng}}`)}`, 'Peer statistics');
    const valuation = [
      stat('rMean', 'EV / Revenue: mean', sRev.mean, 'AVERAGE(RANGE)', 'evrev'),
      stat('rMed', 'EV / Revenue: median', sRev.med, 'MEDIAN(RANGE)', 'evrev'),
      stat('r25', 'EV / Revenue: 25th percentile', sRev.p25, 'QUARTILE(RANGE,1)', 'evrev'),
      stat('r75', 'EV / Revenue: 75th percentile', sRev.p75, 'QUARTILE(RANGE,3)', 'evrev'),
      stat('eMean', 'EV / EBITDA: mean', sEb.mean, 'AVERAGE(RANGE)', 'evebitda'),
      stat('eMed', 'EV / EBITDA: median', sEb.med, 'MEDIAN(RANGE)', 'evebitda'),
      stat('e25', 'EV / EBITDA: 25th percentile', sEb.p25, 'QUARTILE(RANGE,1)', 'evebitda'),
      stat('e75', 'EV / EBITDA: 75th percentile', sEb.p75, 'QUARTILE(RANGE,3)', 'evebitda'),
      stat('pMean', 'P / E: mean', sPe.mean, 'AVERAGE(RANGE)', 'pe'),
      stat('pMed', 'P / E: median', sPe.med, 'MEDIAN(RANGE)', 'pe'),
      stat('p25', 'P / E: 25th percentile', sPe.p25, 'QUARTILE(RANGE,1)', 'pe'),
      stat('p75', 'P / E: 75th percentile', sPe.p75, 'QUARTILE(RANGE,3)', 'pe'),
      K('iR25', 'Implied EV from EV/Revenue: 25th', imp.rev[0], 'cur', '{kv.r25}*(1+{p.adj})*{p.tRevenue}', 'Implied EV'),
      K('iRMed', 'Implied EV from EV/Revenue: median', imp.rev[1], 'cur', '{kv.rMed}*(1+{p.adj})*{p.tRevenue}', 'Implied EV'),
      K('iR75', 'Implied EV from EV/Revenue: 75th', imp.rev[2], 'cur', '{kv.r75}*(1+{p.adj})*{p.tRevenue}', 'Implied EV'),
      K('iE25', 'Implied EV from EV/EBITDA: 25th', imp.eb[0], 'cur', '{kv.e25}*(1+{p.adj})*{p.tEbitda}', 'Implied EV'),
      K('iEMed', 'Implied EV from EV/EBITDA: median', imp.eb[1], 'cur', '{kv.eMed}*(1+{p.adj})*{p.tEbitda}', 'Implied EV'),
      K('iE75', 'Implied EV from EV/EBITDA: 75th', imp.eb[2], 'cur', '{kv.e75}*(1+{p.adj})*{p.tEbitda}', 'Implied EV'),
      K('iP25', 'Implied EV from P/E: 25th', imp.pe[0], 'cur', '{kv.p25}*(1+{p.adj})*{p.tNI}+{p.netDebt}', 'Implied EV'),
      K('iPMed', 'Implied EV from P/E: median', imp.pe[1], 'cur', '{kv.pMed}*(1+{p.adj})*{p.tNI}+{p.netDebt}', 'Implied EV'),
      K('iP75', 'Implied EV from P/E: 75th', imp.pe[2], 'cur', '{kv.p75}*(1+{p.adj})*{p.tNI}+{p.netDebt}', 'Implied EV'),
      K('ev', 'Blended enterprise value (average of medians)', evBlend, 'cur', '({kv.iRMed}+{kv.iEMed}+{kv.iPMed})/3', 'Conclusion'),
      K('eqV', 'Equity value', eqV, 'cur', '{kv.ev}-{p.netDebt}', 'Conclusion'),
      K('price', 'Implied value per share', price0, 'price', '{kv.eqV}/{p.shares}', 'Conclusion'),
    ];
    const sens = ctx.noSens
      ? undefined
      : sensGrid({
          title: 'Implied EV: EV/EBITDA multiple vs target EBITDA',
          rowLabel: 'EV / EBITDA',
          colLabel: 'Target EBITDA',
          rowVals: around(Math.round(sEb.med * 2) / 2, 1),
          colVals: around(p.tEbitda, p.tEbitda * 0.05),
          rowFmt: 'x',
          colFmt: 'cur',
          fmt: 'cur',
          f: '{r}*{c}',
          eval: (r, c) => r * c,
        });
    const football = [
      { label: 'EV / Revenue (25th-75th)', low: imp.rev[0], high: imp.rev[2], mid: imp.rev[1] },
      { label: 'EV / EBITDA (25th-75th)', low: imp.eb[0], high: imp.eb[2], mid: imp.eb[1] },
      { label: 'P / E (25th-75th)', low: imp.pe[0], high: imp.pe[2], mid: imp.pe[1] },
    ];
    const cur = ctx.currency;
    return {
      kpis: [
        KP('Blended enterprise value', evBlend, 'cur', '{kv.ev}'),
        KP('Equity value', eqV, 'cur', '{kv.eqV}'),
        KP('Implied share price', price0, 'price', '{kv.price}', cur),
        KP('Median EV / EBITDA', sEb.med, 'x', '{kv.eMed}'),
        KP('Median EV / Revenue', sRev.med, 'x', '{kv.rMed}'),
        KP('Median P / E', sPe.med, 'x', '{kv.pMed}'),
      ],
      schedules,
      valuation,
      sens,
      football,
      charts: [
        {
          id: 'proj', title: 'EV / EBITDA and EBITDA margin by peer', kind: 'combo', categories: names, fmt: 'x', secondaryFmt: 'pct',
          series: [
            { name: 'EV / EBITDA', values: evebitda.map((x) => (Number.isFinite(x) ? x : 0)), type: 'bar' },
            { name: 'EBITDA margin', values: margin.map((x) => (Number.isFinite(x) ? x : 0)), type: 'line', secondary: true },
          ],
        },
        { id: 'evrev', title: 'EV / Revenue by peer', kind: 'bar', categories: names, fmt: 'x', series: [{ name: 'EV / Revenue', values: evrev.map((x) => (Number.isFinite(x) ? x : 0)) }] },
        { id: 'pe', title: 'P / E by peer', kind: 'bar', categories: names, fmt: 'x', series: [{ name: 'P / E', values: pe.map((x) => (Number.isFinite(x) ? x : 0)) }] },
      ],
      commentary: {
        headline: `Peers value the business at ${money(evBlend, cur)} EV, or ${mx(sEb.med)} EBITDA at the median`,
        situation: `${N} listed peers trade at a median ${mx(sEb.med)} EV/EBITDA, ${mx(sRev.med)} EV/Revenue and ${mx(sPe.med)} P/E.`,
        complication: `The interquartile EV/EBITDA range of ${mx(sEb.p25)} to ${mx(sEb.p75)} translates into a ${money(imp.eb[0], cur)} to ${money(imp.eb[2], cur)} valuation range, so peer selection matters.`,
        resolution: `Applying median multiples${p.adj !== 0 ? ` with a ${(p.adj * 100).toFixed(0)}% adjustment` : ''} gives ${money(evBlend, cur)} blended EV, ${money(eqV, cur)} equity value and ${cur} ${price0.toFixed(2)} per share.`,
        recommendations: [
          { title: 'Tighten the peer set', detail: 'Keep peers within a similar growth and margin band before quoting a range.' },
          { title: 'Weight EV/EBITDA most heavily', detail: 'It is the least distorted by capital structure; use P/E as a cross-check.' },
          { title: 'Reconcile with intrinsic value', detail: 'Compare the comps range with the DCF output before taking a view.' },
        ],
        risks: [
          { risk: 'Peers are not truly comparable', mitigant: 'Screen on business mix, growth and margin; document exclusions.' },
          { risk: 'Market multiples are cyclical', mitigant: 'Show a 12-month average alongside spot multiples.' },
          { risk: 'LTM earnings are not representative', mitigant: 'Add forward (NTM) multiples where consensus is available.' },
        ],
      },
      deck: {
        projTitle: 'Peer multiples and operating benchmarks',
        projTable: {
          columns: ['EV / Revenue', 'EV / EBITDA', 'P / E'],
          rows: [
            { label: '75th percentile', values: [sRev.p75, sEb.p75, sPe.p75], fmt: 'x' },
            { label: 'Mean', values: [sRev.mean, sEb.mean, sPe.mean], fmt: 'x' },
            { label: 'Median', values: [sRev.med, sEb.med, sPe.med], fmt: 'x', bold: true },
            { label: '25th percentile', values: [sRev.p25, sEb.p25, sPe.p25], fmt: 'x' },
          ],
        },
        cashTitle: 'Target metrics applied to peer multiples',
        coverage: [
          { label: 'Target EBITDA', value: p.tEbitda, fmt: 'cur' },
          { label: 'Target revenue', value: p.tRevenue, fmt: 'cur' },
          { label: 'Target net income', value: p.tNI, fmt: 'cur' },
          { label: 'Net debt', value: p.netDebt, fmt: 'cur' },
        ],
        valuationTitle: 'Trading comps football field',
      },
    };
  },
};
