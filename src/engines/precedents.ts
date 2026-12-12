import type { DatasetDef, EngineDef, FieldDef } from '../types/models';
import { KP, K, R, around, getRows, mean, median, percentile, sensGrid } from './common';
import { money, mx, pc } from '../utils/format';

const fields: FieldDef[] = [
  { key: 'tRevenue', label: 'Target LTM revenue', group: 'Target', fmt: 'cur', def: 1000, entity: 'revenue' },
  { key: 'tEbitda', label: 'Target LTM EBITDA', group: 'Target', fmt: 'cur', def: 220, entity: 'ebitda' },
  { key: 'netDebt', label: 'Target net debt', group: 'Target', fmt: 'cur', def: 200, entity: 'netDebt' },
  { key: 'shares', label: 'Target diluted shares (m)', group: 'Target', fmt: 'num', def: 100, entity: 'shares' },
  { key: 'unaffected', label: 'Unaffected (30-day) share price', group: 'Target', fmt: 'price', def: 18, entity: 'sharePrice' },
  { key: 'adj', label: 'Adjustment to deal multiples', group: 'Valuation', fmt: 'pct', def: 0, sc: { bear: -0.08, bull: 0.08, mode: 'add' } },
];

const datasets: DatasetDef[] = [
  {
    key: 'deals',
    label: 'Transactions (illustrative, replace with your deal set)',
    maxRows: 12,
    cols: [
      { key: 'target', label: 'Target', fmt: 'num', text: true },
      { key: 'date', label: 'Announced', fmt: 'num', text: true },
      { key: 'ev', label: 'Transaction EV', fmt: 'cur' },
      { key: 'revenue', label: 'LTM revenue', fmt: 'cur' },
      { key: 'ebitda', label: 'LTM EBITDA', fmt: 'cur' },
      { key: 'premium', label: '30-day control premium', fmt: 'pct' },
    ],
    rows: [
      { target: 'Northwind Corp', date: 'Q1-24', ev: 2400, revenue: 1000, ebitda: 200, premium: 0.32 },
      { target: 'Silverline', date: 'Q2-24', ev: 3100, revenue: 1300, ebitda: 270, premium: 0.28 },
      { target: 'Harbor Tech', date: 'Q3-24', ev: 1800, revenue: 720, ebitda: 150, premium: 0.35 },
      { target: 'Crestview', date: 'Q4-24', ev: 4200, revenue: 1700, ebitda: 340, premium: 0.27 },
      { target: 'Meridian', date: 'Q1-25', ev: 2750, revenue: 1150, ebitda: 230, premium: 0.31 },
      { target: 'Ironbridge', date: 'Q2-25', ev: 1550, revenue: 640, ebitda: 128, premium: 0.38 },
      { target: 'Pioneer Labs', date: 'Q3-25', ev: 3600, revenue: 1450, ebitda: 300, premium: 0.3 },
      { target: 'Summit Group', date: 'Q4-25', ev: 2950, revenue: 1200, ebitda: 250, premium: 0.33 },
    ],
  },
];

export const precedents: EngineDef = {
  id: 'precedents',
  label: 'Precedent Transactions (Deal Comps)',
  short: 'Precedents',
  description: 'Transaction EV, LTM multiples and 30-day control premia with implied target valuation range.',
  keywords: [[/precedent|deal comps?|transaction comps?|control premium|m&a comps|comparable transactions?/g, 3.5]],
  unit: 'm',
  fields,
  datasets,
  build(p, d, ctx) {
    const deals = getRows(d, 'deals');
    const N = Math.max(1, deals.length);
    const names = deals.map((r) => String(r.target));
    const z = () => new Array(N).fill(0);
    const ev = z(), rev = z(), ebitda = z(), evrev = z(), evebitda = z(), prem = z();
    deals.forEach((r, i) => {
      const raw = (k: string) => (r[k] === '' || r[k] === undefined ? NaN : Number(r[k]));
      ev[i] = raw('ev'); rev[i] = raw('revenue'); ebitda[i] = raw('ebitda'); prem[i] = raw('premium');
      evrev[i] = rev[i] > 0 ? ev[i] / rev[i] : NaN;
      evebitda[i] = ebitda[i] > 0 ? ev[i] / ebitda[i] : NaN;
    });
    const fin = (a: number[]) => a.filter((x) => Number.isFinite(x));
    const st = (a: number[]) => {
      const f = fin(a);
      return { mean: mean(f), med: median(f), p25: percentile(f, 0.25), p75: percentile(f, 0.75) };
    };
    const sR = st(evrev), sE = st(evebitda), sP = st(prem);
    const a = 1 + p.adj;
    const mcap = p.unaffected * p.shares;
    const premEv = (pr: number) => mcap * (1 + pr) + p.netDebt;
    const imp = {
      rev: [sR.p25 * a * p.tRevenue, sR.med * a * p.tRevenue, sR.p75 * a * p.tRevenue],
      eb: [sE.p25 * a * p.tEbitda, sE.med * a * p.tEbitda, sE.p75 * a * p.tEbitda],
      pr: [premEv(sP.p25), premEv(sP.med), premEv(sP.p75)],
    };
    const evBlend = (imp.rev[1] + imp.eb[1] + imp.pr[1]) / 3;
    const eqV = evBlend - p.netDebt;
    const offerMed = p.unaffected * (1 + sP.med);
    const rng = `0..${N - 1}`;
    const gd = (n_: string, dn: string) => `IF(${dn}>0,${n_}/${dn},"n.m.")`;
    const stat = (id: string, label: string, v: number, fn: string, row: string, fmt: 'x' | 'pct') => K(id, label, v, fmt, fn.replace('RANGE', `{${row}:${rng}}`), 'Deal statistics');

    const schedules = [
      {
        id: 'deals',
        title: 'Precedent Transactions',
        columns: names,
        rows: [
          R('ev', 'Transaction EV', ev, 'cur', { bold: true }),
          R('rev', 'LTM revenue', rev, 'cur'),
          R('ebitda', 'LTM EBITDA', ebitda, 'cur'),
          R('evrev', 'EV / Revenue', evrev, 'x', { f: gd('{ev}', '{rev}') }),
          R('evebitda', 'EV / EBITDA', evebitda, 'x', { f: gd('{ev}', '{ebitda}') }),
          R('prem', '30-day control premium', prem, 'pct'),
        ],
      },
    ];
    const valuation = [
      stat('rMed', 'EV / Revenue: median', sR.med, 'MEDIAN(RANGE)', 'evrev', 'x'),
      stat('r25', 'EV / Revenue: 25th percentile', sR.p25, 'QUARTILE(RANGE,1)', 'evrev', 'x'),
      stat('r75', 'EV / Revenue: 75th percentile', sR.p75, 'QUARTILE(RANGE,3)', 'evrev', 'x'),
      stat('eMean', 'EV / EBITDA: mean', sE.mean, 'AVERAGE(RANGE)', 'evebitda', 'x'),
      stat('eMed', 'EV / EBITDA: median', sE.med, 'MEDIAN(RANGE)', 'evebitda', 'x'),
      stat('e25', 'EV / EBITDA: 25th percentile', sE.p25, 'QUARTILE(RANGE,1)', 'evebitda', 'x'),
      stat('e75', 'EV / EBITDA: 75th percentile', sE.p75, 'QUARTILE(RANGE,3)', 'evebitda', 'x'),
      stat('pMed', 'Control premium: median', sP.med, 'MEDIAN(RANGE)', 'prem', 'pct'),
      stat('p25', 'Control premium: 25th percentile', sP.p25, 'QUARTILE(RANGE,1)', 'prem', 'pct'),
      stat('p75', 'Control premium: 75th percentile', sP.p75, 'QUARTILE(RANGE,3)', 'prem', 'pct'),
      K('mcap', 'Unaffected market capitalisation', mcap, 'cur', '{p.unaffected}*{p.shares}', 'Implied EV'),
      K('iR25', 'Implied EV from EV/Revenue: 25th', imp.rev[0], 'cur', '{kv.r25}*(1+{p.adj})*{p.tRevenue}', 'Implied EV'),
      K('iRMed', 'Implied EV from EV/Revenue: median', imp.rev[1], 'cur', '{kv.rMed}*(1+{p.adj})*{p.tRevenue}', 'Implied EV'),
      K('iR75', 'Implied EV from EV/Revenue: 75th', imp.rev[2], 'cur', '{kv.r75}*(1+{p.adj})*{p.tRevenue}', 'Implied EV'),
      K('iE25', 'Implied EV from EV/EBITDA: 25th', imp.eb[0], 'cur', '{kv.e25}*(1+{p.adj})*{p.tEbitda}', 'Implied EV'),
      K('iEMed', 'Implied EV from EV/EBITDA: median', imp.eb[1], 'cur', '{kv.eMed}*(1+{p.adj})*{p.tEbitda}', 'Implied EV'),
      K('iE75', 'Implied EV from EV/EBITDA: 75th', imp.eb[2], 'cur', '{kv.e75}*(1+{p.adj})*{p.tEbitda}', 'Implied EV'),
      K('iP25', 'Implied EV from control premium: 25th', imp.pr[0], 'cur', '{kv.mcap}*(1+{kv.p25})+{p.netDebt}', 'Implied EV'),
      K('iPMed', 'Implied EV from control premium: median', imp.pr[1], 'cur', '{kv.mcap}*(1+{kv.pMed})+{p.netDebt}', 'Implied EV'),
      K('iP75', 'Implied EV from control premium: 75th', imp.pr[2], 'cur', '{kv.mcap}*(1+{kv.p75})+{p.netDebt}', 'Implied EV'),
      K('ev', 'Blended implied enterprise value', evBlend, 'cur', '({kv.iRMed}+{kv.iEMed}+{kv.iPMed})/3', 'Conclusion'),
      K('eqV', 'Implied equity value', eqV, 'cur', '{kv.ev}-{p.netDebt}', 'Conclusion'),
      K('offer', 'Implied offer price at median premium', offerMed, 'price', '{p.unaffected}*(1+{kv.pMed})', 'Conclusion'),
    ];
    const sens = ctx.noSens
      ? undefined
      : sensGrid({
          title: 'Implied EV: deal EV/EBITDA multiple vs target EBITDA',
          rowLabel: 'EV / EBITDA',
          colLabel: 'Target EBITDA',
          rowVals: around(Math.round(sE.med * 2) / 2, 1),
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
      { label: 'Control premium (25th-75th)', low: imp.pr[0], high: imp.pr[2], mid: imp.pr[1] },
    ];
    const cur = ctx.currency;
    const cat = names;
    return {
      kpis: [
        KP('Implied enterprise value', evBlend, 'cur', '{kv.ev}'),
        KP('Implied equity value', eqV, 'cur', '{kv.eqV}'),
        KP('Median EV / EBITDA', sE.med, 'x', '{kv.eMed}'),
        KP('Median EV / Revenue', sR.med, 'x', '{kv.rMed}'),
        KP('Median control premium', sP.med, 'pct', '{kv.pMed}'),
        KP('Offer price at median premium', offerMed, 'price', '{kv.offer}', cur),
      ],
      schedules,
      valuation,
      sens,
      football,
      charts: [
        {
          id: 'proj', title: 'Deal EV / EBITDA and control premium', kind: 'combo', categories: cat, fmt: 'x', secondaryFmt: 'pct',
          series: [
            { name: 'EV / EBITDA', values: evebitda.map((x) => (Number.isFinite(x) ? x : 0)), type: 'bar' },
            { name: 'Control premium', values: prem.map((x) => (Number.isFinite(x) ? x : 0)), type: 'line', secondary: true },
          ],
        },
        { id: 'size', title: 'Transaction EV', kind: 'bar', categories: cat, fmt: 'cur', series: [{ name: 'EV', values: ev.map((x) => (Number.isFinite(x) ? x : 0)) }] },
        { id: 'evrev', title: 'EV / Revenue by deal', kind: 'bar', categories: cat, fmt: 'x', series: [{ name: 'EV / Revenue', values: evrev.map((x) => (Number.isFinite(x) ? x : 0)) }] },
      ],
      commentary: {
        headline: `Precedent deals imply ${money(evBlend, cur)} EV, with a median ${pc(sP.med)} control premium`,
        situation: `${N} precedent transactions cleared at a median ${mx(sE.med)} LTM EBITDA and ${mx(sR.med)} LTM revenue.`,
        complication: `Control premia of ${pc(sP.p25)} to ${pc(sP.p75)} on the unaffected price of ${cur} ${p.unaffected.toFixed(2)} give a wide band of outcomes for a negotiated deal.`,
        resolution: `Blending the three approaches gives ${money(evBlend, cur)} EV and ${money(eqV, cur)} equity value; a median premium implies an offer of ${cur} ${offerMed.toFixed(2)} per share.`,
        recommendations: [
          { title: 'Open at the lower quartile of premia', detail: `A ${pc(sP.p25)} premium implies ${money(imp.pr[0], cur)} EV; keep the median as the walk-away anchor.` },
          { title: 'Defend with the EBITDA multiple', detail: `${mx(sE.med)} at the median applied to ${money(p.tEbitda, cur)} EBITDA.` },
          { title: 'Adjust for synergy sharing', detail: 'Deal multiples embed buyer synergies; discount them for a standalone view.' },
        ],
        risks: [
          { risk: 'Deal set is dated or not like-for-like', mitigant: 'Weight recent deals and screen on size and sector.' },
          { risk: 'Control premium reflects a hot market', mitigant: 'Compare with the 3-year premium range.' },
          { risk: 'Disclosed multiples use adjusted EBITDA', mitigant: 'Normalise EBITDA definitions across deals.' },
        ],
      },
      deck: {
        projTitle: 'Transaction multiples and control premia',
        projTable: {
          columns: ['EV / Revenue', 'EV / EBITDA', 'Control premium'],
          rows: [
            { label: '75th percentile', values: [sR.p75, sE.p75, sP.p75], fmt: 'x' },
            { label: 'Median', values: [sR.med, sE.med, sP.med], fmt: 'x', bold: true },
            { label: '25th percentile', values: [sR.p25, sE.p25, sP.p25], fmt: 'x' },
          ],
        },
        cashTitle: 'Target metrics applied to deal multiples',
        coverage: [
          { label: 'Target EBITDA', value: p.tEbitda, fmt: 'cur' },
          { label: 'Unaffected market cap', value: mcap, fmt: 'cur' },
          { label: 'Net debt', value: p.netDebt, fmt: 'cur' },
          { label: 'Offer at median premium', value: offerMed, fmt: 'price' },
        ],
        valuationTitle: 'Precedent transactions football field',
      },
    };
  },
};
