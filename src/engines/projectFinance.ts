import type { EngineDef, FieldDef } from '../types/models';
import { KP, K, R, around, fromCol, irr, sensGrid, sum } from './common';
import { money, mx, pc } from '../utils/format';

const fields: FieldDef[] = [
  { key: 'mw', label: 'Installed capacity (MW)', group: 'Asset', fmt: 'num', def: 200, entity: 'mw' },
  { key: 'cf', label: 'Capacity factor', group: 'Asset', fmt: 'pct', def: 0.32, entity: 'capacityFactor', sc: { bear: -0.03, bull: 0.02, mode: 'add' } },
  { key: 'degr', label: 'Annual output degradation', group: 'Asset', fmt: 'pct', def: 0.005 },
  { key: 'tariff', label: 'Tariff (per MWh, year 1)', group: 'Revenue', fmt: 'num', def: 38, entity: 'tariff', sc: { bear: -0.05, bull: 0.03, mode: 'mul' } },
  { key: 'tariffEsc', label: 'Tariff escalation p.a.', group: 'Revenue', fmt: 'pct', def: 0.02 },
  { key: 'opexFixed', label: 'Operating cost, year 1', group: 'Costs', fmt: 'cur', def: 3.2 },
  { key: 'opexEsc', label: 'Opex escalation p.a.', group: 'Costs', fmt: 'pct', def: 0.025 },
  { key: 'capexPerMw', label: 'Capex per MW (m)', group: 'Costs', fmt: 'num2', def: 0.95, entity: 'capexPerMw', sc: { bear: 0.08, bull: -0.04, mode: 'mul' } },
  { key: 'gearing', label: 'Maximum gearing (% of capex)', group: 'Financing', fmt: 'pct', def: 0.9, entity: 'debtPct' },
  { key: 'tenor', label: 'Debt tenor (years, max 20)', group: 'Financing', fmt: 'int', def: 18 },
  { key: 'rate', label: 'All-in interest rate', group: 'Financing', fmt: 'pct', def: 0.055, entity: 'interestRate', sc: { bear: 0.01, bull: -0.005, mode: 'add' } },
  { key: 'dscr', label: 'Target DSCR for sculpting', group: 'Financing', fmt: 'x', def: 1.3, entity: 'dscr' },
  { key: 'dsraMonths', label: 'DSRA (months of debt service)', group: 'Financing', fmt: 'int', def: 6 },
  { key: 'finFeePct', label: 'Financing fees (% of debt)', group: 'Financing', fmt: 'pct', def: 0.02 },
  { key: 'taxRate', label: 'Corporate tax rate', group: 'Tax', fmt: 'pct', def: 0.15, entity: 'taxRate' },
];

export const projectFinance: EngineDef = {
  id: 'projectFinance',
  label: 'Project Finance & Infrastructure',
  short: 'Project Finance',
  description: 'Capacity factor and tariff escalation, DSCR debt sculpting, DSRA, min/avg DSCR, LLCR, project and equity IRR.',
  keywords: [[/project finance|infrastructure|solar|wind|renewable|power plant|ppa|tariff|dscr|llcr|sculpt|concession|capacity factor|\bmw\b/g, 3]],
  unit: 'm',
  fields,
  datasets: [],
  build(p, _d, ctx) {
    const T = 20;
    const cols = Array.from({ length: T + 1 }, (_, i) => `Y${i}`);
    const z = () => new Array(T + 1).fill(0);
    const A: Record<string, number[]> = {};
    for (const k of ['t', 'gen', 'tar', 'rev', 'opex', 'cfads', 'dsT', 'ds', 'bal', 'int', 'prin', 'dsra', 'dsraFlow', 'dep', 'tax', 'utax', 'eqcf', 'pcf', 'dscr']) A[k] = z();
    const capex = p.mw * p.capexPerMw;
    const tenor = Math.min(T, Math.max(1, Math.round(p.tenor)));
    for (let i = 0; i <= T; i++) {
      A.t[i] = i;
      if (i >= 1) {
        A.gen[i] = (p.mw * 8760 * p.cf * Math.pow(1 - p.degr, i - 1)) / 1000;
        A.tar[i] = p.tariff * Math.pow(1 + p.tariffEsc, i - 1);
        A.rev[i] = (A.gen[i] * A.tar[i]) / 1000;
        A.opex[i] = p.opexFixed * Math.pow(1 + p.opexEsc, i - 1);
        A.cfads[i] = A.rev[i] - A.opex[i];
        A.dsT[i] = i <= tenor ? A.cfads[i] / p.dscr : 0;
      }
    }
    let pvCap = 0;
    for (let i = 1; i <= T; i++) pvCap += A.dsT[i] / Math.pow(1 + p.rate, i);
    const debt = Math.min(p.gearing * capex, pvCap);
    const scale = pvCap ? debt / pvCap : 0;
    A.bal[0] = debt;
    for (let i = 1; i <= T; i++) {
      A.ds[i] = A.dsT[i] * scale;
      A.int[i] = A.bal[i - 1] * p.rate;
      A.prin[i] = A.ds[i] - A.int[i];
      A.bal[i] = A.bal[i - 1] - A.prin[i];
      A.dep[i] = capex / T;
      A.tax[i] = Math.max(0, A.cfads[i] - A.dep[i] - A.int[i]) * p.taxRate;
      A.utax[i] = Math.max(0, A.cfads[i] - A.dep[i]) * p.taxRate;
      A.dscr[i] = A.ds[i] > 0 ? A.cfads[i] / A.ds[i] : 0;
    }
    for (let i = 0; i <= T; i++) {
      A.dsra[i] = i < tenor ? (p.dsraMonths / 12) * (i + 1 <= T ? A.ds[i + 1] : 0) : 0;
      A.dsraFlow[i] = (i ? A.dsra[i - 1] : 0) - A.dsra[i];
    }
    const fee = p.finFeePct * debt;
    A.eqcf[0] = -capex - fee + debt + A.dsraFlow[0];
    A.pcf[0] = -capex;
    for (let i = 1; i <= T; i++) {
      A.eqcf[i] = A.cfads[i] - A.tax[i] - A.ds[i] + A.dsraFlow[i];
      A.pcf[i] = A.cfads[i] - A.utax[i];
    }
    const equity = capex + fee + A.dsra[0] - debt;
    const projIrr = irr(A.pcf);
    const eqIrr = irr(A.eqcf);
    const dpos = A.dscr.filter((x) => x > 0);
    const minD = dpos.length ? Math.min(...dpos) : 0;
    const avgD = dpos.length ? sum(dpos) / dpos.length : 0;
    let pvC = 0;
    for (let i = 1; i <= tenor; i++) pvC += A.cfads[i] / Math.pow(1 + p.rate, i);
    const llcr = debt ? pvC / debt : 0;
    const eqIn = -A.eqcf.filter((x) => x < 0).reduce((s, x) => s + x, 0);
    const em = eqIn ? A.eqcf.filter((x) => x > 0).reduce((s, x) => s + x, 0) / eqIn : 0;
    const eqIrrOf = (over: Record<string, number>) => projectFinance.build({ ...p, ...over }, _d, { ...ctx, noSens: true }).valuation.find((k) => k.id === 'eqIrr')!.value;
    const sens = ctx.noSens
      ? undefined
      : sensGrid({
          title: 'Equity IRR: tariff vs capacity factor',
          rowLabel: 'Tariff (per MWh)',
          colLabel: 'Capacity factor',
          rowVals: around(p.tariff, p.tariff * 0.05),
          colVals: around(p.cf, 0.01),
          rowFmt: 'num',
          colFmt: 'pct',
          fmt: 'pct',
          eval: (r, c) => eqIrrOf({ tariff: r, cf: c }),
        });
    const w1 = (f: string) => fromCol(1, f);
    const schedules = [
      {
        id: 'ops',
        title: 'Generation, Revenue and CFADS',
        columns: cols,
        rows: [
          R('t', 'Operating year', A.t, 'int'),
          R('gen', 'Net generation (GWh)', A.gen, 'num', { f: w1('{p.mw}*8760*{p.cf}*(1-{p.degr})^({t}-1)/1000') }),
          R('tar', 'Tariff (per MWh)', A.tar, 'num2', { f: w1('{p.tariff}*(1+{p.tariffEsc})^({t}-1)') }),
          R('rev', 'Revenue', A.rev, 'cur', { bold: true, f: w1('{gen}*{tar}/1000') }),
          R('opex', 'Operating costs', A.opex, 'cur', { f: w1('{p.opexFixed}*(1+{p.opexEsc})^({t}-1)') }),
          R('cfads', 'CFADS (pre-tax)', A.cfads, 'cur', { bold: true, f: w1('{rev}-{opex}') }),
        ],
      },
      {
        id: 'debt',
        title: 'Debt Sculpting to Target DSCR',
        columns: cols,
        rows: [
          R('dsT', 'Target debt service (CFADS / target DSCR, within tenor)', A.dsT, 'cur', { f: w1('IF({t}<={p.tenor},{cfads}/{p.dscr},0)') }),
          R('ds', 'Debt service (scaled to debt amount)', A.ds, 'cur', { bold: true, f: w1('{dsT}*{kv.scale}') }),
          R('int', 'Interest', A.int, 'cur', { f: w1('{bal[-1]}*{p.rate}') }),
          R('prin', 'Principal repayment', A.prin, 'cur', { f: w1('{ds}-{int}') }),
          R('bal', 'Debt balance', A.bal, 'cur', { bold: true, f: (c) => (c === 0 ? '{kv.debt}' : '{bal[-1]}-{prin}') }),
          R('dscr', 'DSCR', A.dscr, 'x', { f: w1('IF({ds}>0,{cfads}/{ds},0)') }),
          R('dsra', 'DSRA balance (required)', A.dsra, 'cur', { f: 'IF({t}<{p.tenor},{p.dsraMonths}/12*{ds[+1]},0)' }),
          R('dsraFlow', 'DSRA release / (funding)', A.dsraFlow, 'cur', { f: '{dsra[-1]}-{dsra}' }),
        ],
      },
      {
        id: 'ret',
        title: 'Tax and Returns',
        columns: cols,
        rows: [
          R('dep', 'Depreciation (straight-line, 20 years)', A.dep, 'cur', { f: w1('{kv.capex}/20') }),
          R('tax', 'Tax (levered)', A.tax, 'cur', { f: w1('MAX(0,{cfads}-{dep}-{int})*{p.taxRate}') }),
          R('utax', 'Tax (unlevered)', A.utax, 'cur', { f: w1('MAX(0,{cfads}-{dep})*{p.taxRate}') }),
          R('pcf', 'Project cash flow (unlevered, after tax)', A.pcf, 'cur', { bold: true, f: (c) => (c === 0 ? '-{kv.capex}' : '{cfads}-{utax}') }),
          R('eqcf', 'Equity cash flow', A.eqcf, 'cur', { bold: true, f: (c) => (c === 0 ? '-{kv.capex}-{kv.fee}+{kv.debt}+{dsraFlow}' : '{cfads}-{tax}-{ds}+{dsraFlow}') }),
        ],
      },
    ];
    const valuation = [
      K('capex', 'Total project capex', capex, 'cur', '{p.mw}*{p.capexPerMw}', 'Funding'),
      K('pvCap', 'Debt capacity at target DSCR (PV of target debt service)', pvCap, 'cur', 'NPV({p.rate},{dsT:1..last})', 'Funding'),
      K('debt', 'Senior debt (lower of gearing cap and sculpted capacity)', debt, 'cur', 'MIN({p.gearing}*{kv.capex},{kv.pvCap})', 'Funding'),
      K('scale', 'Debt service scaling factor', scale, 'num2', 'IF({kv.pvCap}=0,0,{kv.debt}/{kv.pvCap})', 'Funding'),
      K('fee', 'Financing fees', fee, 'cur', '{p.finFeePct}*{kv.debt}', 'Funding'),
      K('dsra0', 'Initial DSRA funding', A.dsra[0], 'cur', '{dsra@0}', 'Funding'),
      K('equity', 'Sponsor equity at financial close', equity, 'cur', '{kv.capex}+{kv.fee}+{kv.dsra0}-{kv.debt}', 'Funding'),
      K('minD', 'Minimum DSCR', minD, 'x', 'SMALL({dscr:*},COUNTIF({dscr:*},0)+1)', 'Credit'),
      K('avgD', 'Average DSCR', avgD, 'x', 'AVERAGEIF({dscr:*},">0")', 'Credit'),
      K('llcr', 'LLCR at financial close', llcr, 'x', 'SUMPRODUCT({cfads:1..last}/(1+{p.rate})^{t:1..last}*({t:1..last}<={p.tenor}))/{kv.debt}', 'Credit'),
      K('projIrr', 'Project IRR (after tax, unlevered)', projIrr, 'pct', 'IRR({pcf:*})', 'Returns'),
      K('eqIrr', 'Equity IRR', eqIrr, 'pct', 'IRR({eqcf:*})', 'Returns'),
      K('em', 'Equity multiple', em, 'x', 'SUMIF({eqcf:*},">0")/-SUMIF({eqcf:*},"<0")', 'Returns'),
    ];
    const cur = ctx.currency;
    const cat = cols.slice(1);
    return {
      kpis: [
        KP('Total project cost', capex, 'cur', '{kv.capex}'),
        KP('Senior debt', debt, 'cur', '{kv.debt}', `${pc(debt / capex, 0)} of capex`),
        KP('Minimum DSCR', minD, 'x', '{kv.minD}', `avg ${mx(avgD)}`),
        KP('LLCR', llcr, 'x', '{kv.llcr}'),
        KP('Project IRR', projIrr, 'pct', '{kv.projIrr}'),
        KP('Equity IRR', eqIrr, 'pct', '{kv.eqIrr}'),
      ],
      schedules,
      valuation,
      sens,
      charts: [
        {
          id: 'proj', title: 'Revenue, CFADS and generation', kind: 'combo', categories: cat, fmt: 'cur', secondaryFmt: 'num',
          series: [
            { name: 'Revenue', values: A.rev.slice(1), type: 'bar' },
            { name: 'CFADS', values: A.cfads.slice(1), type: 'bar' },
            { name: 'Generation (GWh)', values: A.gen.slice(1), type: 'line', secondary: true },
          ],
        },
        {
          id: 'debt', title: 'Debt balance and DSCR', kind: 'combo', categories: cols, fmt: 'cur', secondaryFmt: 'x',
          series: [{ name: 'Debt balance', values: A.bal, type: 'bar' }, { name: 'DSCR', values: A.dscr, type: 'line', secondary: true }],
        },
        { id: 'eq', title: 'Equity cash flow', kind: 'bar', categories: cols, fmt: 'cur', series: [{ name: 'Equity cash flow', values: A.eqcf }] },
      ],
      commentary: {
        headline: `${money(debt, cur)} sculpted senior debt supports a ${pc(eqIrr)} equity IRR with ${mx(minD)} minimum DSCR`,
        situation: `A ${p.mw.toFixed(0)} MW asset at ${pc(p.cf, 0)} capacity factor sells at ${cur} ${p.tariff.toFixed(0)}/MWh escalating ${pc(p.tariffEsc)} p.a., generating ${money(A.cfads[1], cur)} of Year-1 CFADS.`,
        complication: `Output degrades ${pc(p.degr)} a year while costs escalate ${pc(p.opexEsc)}, so cover tightens late in the tenor; the ${p.dsraMonths}-month DSRA ties up ${money(A.dsra[0], cur)} at close.`,
        resolution: `Debt of ${money(debt, cur)} (${pc(debt / capex, 0)} gearing) is sized to the lower of the gearing cap and ${mx(p.dscr)} DSCR sculpting, giving LLCR of ${mx(llcr)}, project IRR ${pc(projIrr)} and equity IRR ${pc(eqIrr)}.`,
        recommendations: [
          { title: 'Lock the tariff and escalation', detail: 'The equity IRR is most sensitive to tariff; secure a long-dated PPA with indexation.' },
          { title: 'Right-size gearing', detail: `${debt < pvCap ? 'Gearing, not DSCR, is the binding constraint: extra debt capacity exists' : 'DSCR sculpting binds: more gearing is not available'}.` },
          { title: 'Hold a P90 case for lenders', detail: `A 1pt lower capacity factor reduces CFADS by about ${money(A.rev[1] * (0.01 / p.cf), cur)} in Year 1.` },
        ],
        risks: [
          { risk: 'Resource risk (capacity factor)', mitigant: 'Independent yield assessment and P90 sizing.' },
          { risk: 'Interest-rate exposure before hedging', mitigant: 'Swap 75-100% of debt at financial close.' },
          { risk: 'Offtaker credit risk', mitigant: 'Credit support or political risk insurance on the PPA.' },
        ],
      },
      deck: {
        projTitle: 'Generation, revenue and CFADS',
        projTable: {
          columns: ['Y1', 'Y5', 'Y10', 'Y15', 'Y20'],
          rows: [
            { label: 'Generation (GWh)', values: [1, 5, 10, 15, 20].map((i) => A.gen[i]), fmt: 'num' },
            { label: 'Revenue', values: [1, 5, 10, 15, 20].map((i) => A.rev[i]), fmt: 'cur', bold: true },
            { label: 'CFADS', values: [1, 5, 10, 15, 20].map((i) => A.cfads[i]), fmt: 'cur' },
            { label: 'DSCR', values: [1, 5, 10, 15, 20].map((i) => A.dscr[i]), fmt: 'x' },
          ],
        },
        cashTitle: 'Debt sculpting and coverage ratios',
        coverage: [
          { label: 'Minimum DSCR', value: minD, fmt: 'x' },
          { label: 'Average DSCR', value: avgD, fmt: 'x' },
          { label: 'LLCR', value: llcr, fmt: 'x' },
          { label: 'Initial DSRA', value: A.dsra[0], fmt: 'cur' },
        ],
        valuationTitle: 'Project and equity returns',
      },
    };
  },
};
