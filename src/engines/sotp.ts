import type { DatasetDef, EngineDef, FieldDef } from '../types/models';
import { KP, K, R, around, getRows, num, sensGrid, sum } from './common';
import { money, pc } from '../utils/format';

const fields: FieldDef[] = [
  { key: 'multDelta', label: 'Multiple adjustment (turns, all divisions)', group: 'Valuation', fmt: 'x', def: 0, sc: { bear: -1, bull: 1, mode: 'add' } },
  { key: 'overhead', label: 'Corporate overhead (annual cost)', group: 'Corporate', fmt: 'cur', def: 18 },
  { key: 'overheadMult', label: 'Overhead capitalisation multiple', group: 'Corporate', fmt: 'x', def: 8 },
  { key: 'discount', label: 'Holding / conglomerate discount', group: 'Corporate', fmt: 'pct', def: 0.1, sc: { bear: 0.05, bull: -0.05, mode: 'add' } },
  { key: 'netDebt', label: 'Group net debt', group: 'Bridge', fmt: 'cur', def: 400, entity: 'netDebt' },
  { key: 'minorities', label: 'Minorities and other claims', group: 'Bridge', fmt: 'cur', def: 60 },
  { key: 'associates', label: 'Associates and investments', group: 'Bridge', fmt: 'cur', def: 80 },
  { key: 'shares', label: 'Diluted shares (m)', group: 'Bridge', fmt: 'num', def: 200, entity: 'shares' },
];

const datasets: DatasetDef[] = [
  {
    key: 'divisions',
    label: 'Divisions (max 5) with valuation basis',
    maxRows: 5,
    cols: [
      { key: 'name', label: 'Division', fmt: 'num', text: true },
      { key: 'basis', label: 'Valuation basis', fmt: 'num', text: true },
      { key: 'metric', label: 'Metric (EBITDA / revenue / EBIT / NAV)', fmt: 'cur' },
      { key: 'multiple', label: 'Multiple (x)', fmt: 'x' },
    ],
    rows: [
      { name: 'Consumer', basis: 'EV/EBITDA', metric: 140, multiple: 11 },
      { name: 'Industrial', basis: 'EV/EBITDA', metric: 95, multiple: 8.5 },
      { name: 'Technology', basis: 'EV/Revenue', metric: 210, multiple: 3.2 },
      { name: 'Real Estate', basis: 'NAV', metric: 320, multiple: 0.9 },
      { name: 'Energy', basis: 'EV/EBIT', metric: 60, multiple: 7 },
    ],
  },
];

export const sotp: EngineDef = {
  id: 'sotp',
  label: 'Sum-of-the-Parts (SOTP)',
  short: 'SOTP',
  description: 'Up to five divisions on mixed valuation bases, capitalised corporate overhead and a net debt bridge.',
  keywords: [[/sotp|sum[- ]of[- ]the[- ]parts|conglomerate|divisional valuation|break[- ]?up value|multi[- ]division/g, 3.5]],
  unit: 'm',
  fields,
  datasets,
  build(p, d, ctx) {
    const divs = getRows(d, 'divisions').slice(0, 5);
    const N = Math.max(1, divs.length);
    const names = divs.map((r) => String(r.name));
    const cols = [...names, 'Total'];
    const z = () => new Array(N + 1).fill(0);
    const metric = z(), mult = z(), adj = z(), val = z(), share = z();
    divs.forEach((r, i) => {
      metric[i] = num(r, 'metric');
      mult[i] = num(r, 'multiple');
      adj[i] = mult[i] + p.multDelta;
      val[i] = metric[i] * adj[i];
    });
    val[N] = sum(val.slice(0, N));
    for (let i = 0; i <= N; i++) share[i] = val[N] ? val[i] / val[N] : 0;
    const gross = val[N];
    const ovCap = -p.overhead * p.overheadMult;
    const netEV = gross + ovCap;
    const discAmt = -netEV * p.discount;
    const adjEV = netEV + discAmt;
    const eqV = adjEV - p.netDebt - p.minorities + p.associates;
    const price = eqV / p.shares;
    const rng = `0..${N - 1}`;
    const biggest = Math.max(...share.slice(0, N));
    const biggestName = names[share.indexOf(biggest)];
    const evAt = (delta: number, disc: number) => {
      let g = 0;
      for (let i = 0; i < N; i++) g += metric[i] * (mult[i] + delta);
      const ne = g + ovCap;
      return (ne * (1 - disc) - p.netDebt - p.minorities + p.associates) / p.shares;
    };
    const schedules = [
      {
        id: 'sotp',
        title: 'Divisional Valuation',
        columns: cols,
        rows: [
          R('metric', 'Valuation metric (EBITDA / revenue / EBIT / NAV)', metric, 'cur', { f: (c) => (c === N ? null : null) }),
          R('mult', 'Base multiple', mult, 'x'),
          R('adj', 'Adjusted multiple', adj, 'x', { f: (c) => (c < N ? '{mult}+{p.multDelta}' : null) }),
          R('val', 'Enterprise value', val, 'cur', { bold: true, f: (c) => (c < N ? '{metric}*{adj}' : `SUM({val:${rng}})`) }),
          R('share', '% of gross value', share, 'pct', { f: `IF({val@${N}}=0,0,{val}/{val@${N}})` }),
        ],
      },
    ];
    const valuation = [
      K('gross', 'Gross enterprise value of the parts', gross, 'cur', `{val@${N}}`, 'Bridge'),
      K('ovCap', 'Capitalised corporate overhead', ovCap, 'cur', '-{p.overhead}*{p.overheadMult}', 'Bridge'),
      K('netEV', 'Net enterprise value', netEV, 'cur', '{kv.gross}+{kv.ovCap}', 'Bridge'),
      K('disc', 'Holding / conglomerate discount', discAmt, 'cur', '-{kv.netEV}*{p.discount}', 'Bridge'),
      K('ev', 'Enterprise value after discount', adjEV, 'cur', '{kv.netEV}+{kv.disc}', 'Bridge'),
      K('nd', 'Less: net debt', -p.netDebt, 'cur', '-{p.netDebt}', 'Bridge'),
      K('min', 'Less: minorities and other claims', -p.minorities, 'cur', '-{p.minorities}', 'Bridge'),
      K('assoc', 'Plus: associates and investments', p.associates, 'cur', '{p.associates}', 'Bridge'),
      K('eqV', 'Equity value', eqV, 'cur', '{kv.ev}+{kv.nd}+{kv.min}+{kv.assoc}', 'Conclusion'),
      K('price', 'Implied value per share', price, 'price', '{kv.eqV}/{p.shares}', 'Conclusion'),
    ];
    const sens = ctx.noSens
      ? undefined
      : sensGrid({
          title: 'Value per share: multiple adjustment vs holding discount',
          rowLabel: 'Multiple adj. (turns)',
          colLabel: 'Holding discount',
          rowVals: around(p.multDelta, 1),
          colVals: [0, 0.05, 0.1, 0.15, 0.2],
          rowFmt: 'x',
          colFmt: 'pct',
          fmt: 'price',
          baseCol: 2,
          eval: (r, c) => evAt(r, c),
        });
    const football = divs.map((_r, i) => ({
      label: `${names[i]} (${String(divs[i].basis)} ±1x)`,
      low: metric[i] * (adj[i] - 1),
      high: metric[i] * (adj[i] + 1),
      mid: val[i],
    }));
    football.push({ label: 'Group EV (discount 0-20%)', low: netEV * 0.8, high: netEV, mid: adjEV });
    const cur = ctx.currency;
    return {
      kpis: [
        KP('Gross EV of the parts', gross, 'cur', '{kv.gross}'),
        KP('Capitalised overhead', ovCap, 'cur', '{kv.ovCap}'),
        KP('EV after discount', adjEV, 'cur', '{kv.ev}', `${pc(p.discount, 0)} discount`),
        KP('Equity value', eqV, 'cur', '{kv.eqV}'),
        KP('Implied share price', price, 'price', '{kv.price}', cur),
        KP('Largest division', biggest, 'pct', undefined, biggestName),
      ],
      schedules,
      valuation,
      sens,
      football,
      charts: [
        {
          id: 'proj', title: 'Value by division', kind: 'combo', categories: names, fmt: 'cur', secondaryFmt: 'pct',
          series: [
            { name: 'Enterprise value', values: val.slice(0, N), type: 'bar' },
            { name: '% of gross', values: share.slice(0, N), type: 'line', secondary: true },
          ],
        },
        {
          id: 'bridge', title: 'Gross EV to equity value', kind: 'waterfall', fmt: 'cur',
          categories: ['Gross EV (total)', 'Overhead', 'Discount', 'Net debt', 'Minorities', 'Associates', 'Equity value (total)'],
          series: [{ name: 'Value', values: [gross, ovCap, discAmt, -p.netDebt, -p.minorities, p.associates, 0] }],
        },
        { id: 'mult', title: 'Applied multiples', kind: 'bar', categories: names, fmt: 'x', series: [{ name: 'Adjusted multiple', values: adj.slice(0, N) }] },
      ],
      commentary: {
        headline: `The parts are worth ${money(gross, cur)}; after overhead and a ${pc(p.discount, 0)} discount the equity is ${money(eqV, cur)}`,
        situation: `${N} divisions are valued on their own basis (${divs.map((r) => String(r.basis)).join(', ')}), led by ${biggestName} at ${pc(biggest, 0)} of gross value.`,
        complication: `Corporate overhead of ${money(p.overhead, cur)} capitalises to ${money(-ovCap, cur)}, and a holding discount of ${pc(p.discount, 0)} removes a further ${money(-discAmt, cur)}.`,
        resolution: `Net debt of ${money(p.netDebt, cur)} and minorities of ${money(p.minorities, cur)}, offset by ${money(p.associates, cur)} of associates, leave ${money(eqV, cur)} of equity value, or ${cur} ${price.toFixed(2)} per share.`,
        recommendations: [
          { title: 'Close the holding discount', detail: `Each 5 points of discount is worth ${cur} ${((netEV * 0.05) / p.shares).toFixed(2)} per share.` },
          { title: 'Review the lowest-multiple divisions', detail: 'Test disposal or separate listing where parts trade below peers.' },
          { title: 'Cut central cost', detail: `Each ${money(1, cur)} of overhead saved adds ${money(p.overheadMult, cur)} of value.` },
        ],
        risks: [
          { risk: 'Peer multiples differ by division', mitigant: 'Use a dedicated peer set for each division.' },
          { risk: 'Separation dis-synergies', mitigant: 'Model stranded costs and tax leakage on disposal.' },
          { risk: 'Discount persists', mitigant: 'Set a portfolio simplification plan with milestones.' },
        ],
      },
      deck: {
        projTitle: 'Division value contribution',
        projTable: {
          columns: cols,
          rows: [
            { label: 'Metric', values: metric, fmt: 'cur' },
            { label: 'Multiple', values: adj, fmt: 'x' },
            { label: 'Enterprise value', values: val, fmt: 'cur', bold: true },
            { label: '% of gross', values: share, fmt: 'pct' },
          ],
        },
        cashTitle: 'Net debt bridge and corporate costs',
        coverage: [
          { label: 'Capitalised overhead', value: ovCap, fmt: 'cur' },
          { label: 'Holding discount', value: discAmt, fmt: 'cur' },
          { label: 'Net debt', value: p.netDebt, fmt: 'cur' },
          { label: 'Associates', value: p.associates, fmt: 'cur' },
        ],
        valuationTitle: 'SOTP valuation by division',
      },
    };
  },
};
