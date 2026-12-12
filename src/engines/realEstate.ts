import type { DatasetDef, EngineDef, FieldDef } from '../types/models';
import { KP, K, R, around, fromCol, getRows, irr, num, sensGrid, sum } from './common';
import { money, mx, pc } from '../utils/format';

const fields: FieldDef[] = [
  { key: 'mode', label: 'Mode (1 = development, 0 = stabilised acquisition)', group: 'Scope', fmt: 'int', def: 1 },
  { key: 'landCost', label: 'Land cost (development)', group: 'Development cost', fmt: 'cur', def: 120 },
  { key: 'gfa', label: 'Gross floor area (sqft)', group: 'Development cost', fmt: 'int', def: 600000, entity: 'gfa' },
  { key: 'efficiency', label: 'Efficiency (NLA / GFA)', group: 'Development cost', fmt: 'pct', def: 0.8 },
  { key: 'hardCostPsf', label: 'Hard cost per sqft GFA', group: 'Development cost', fmt: 'int', def: 450, sc: { bear: 0.08, bull: -0.04, mode: 'mul' } },
  { key: 'softPct', label: 'Soft costs (% hard)', group: 'Development cost', fmt: 'pct', def: 0.12 },
  { key: 'contPct', label: 'Contingency (% hard + soft)', group: 'Development cost', fmt: 'pct', def: 0.05 },
  { key: 'constructionYears', label: 'Construction period (years, 1 to 4)', group: 'Development cost', fmt: 'int', def: 3 },
  { key: 'acqPrice', label: 'Acquisition price (stabilised mode)', group: 'Acquisition', fmt: 'cur', def: 450, entity: 'purchasePrice' },
  { key: 'rentPsf', label: 'Rent per sqft NLA p.a.', group: 'Income', fmt: 'num', def: 130, entity: 'rentPsf' },
  { key: 'rentAdj', label: 'Rent adjustment (scenario / sensitivity)', group: 'Income', fmt: 'pct', def: 0, sc: { bear: -0.08, bull: 0.05, mode: 'add' } },
  { key: 'rentGrowth', label: 'Rent growth p.a.', group: 'Income', fmt: 'pct', def: 0.03, entity: 'growth' },
  { key: 'occY1', label: 'Occupancy in first operating year', group: 'Income', fmt: 'pct', def: 0.4 },
  { key: 'occStep', label: 'Occupancy ramp per year', group: 'Income', fmt: 'pct', def: 0.3 },
  { key: 'stabOcc', label: 'Stabilised occupancy', group: 'Income', fmt: 'pct', def: 0.93, entity: 'occupancy', sc: { bear: -0.05, bull: 0.02, mode: 'add' } },
  { key: 'opexRatio', label: 'Operating expenses (% of income)', group: 'Income', fmt: 'pct', def: 0.28 },
  { key: 'capRate', label: 'Exit cap rate', group: 'Exit', fmt: 'pct', def: 0.07, entity: 'capRate', sc: { bear: 0.01, bull: -0.005, mode: 'add' } },
  { key: 'exitCosts', label: 'Exit costs (% price)', group: 'Exit', fmt: 'pct', def: 0.02 },
  { key: 'ltc', label: 'Loan-to-cost', group: 'Financing', fmt: 'pct', def: 0.55, entity: 'debtPct' },
  { key: 'debtRate', label: 'Interest rate', group: 'Financing', fmt: 'pct', def: 0.065, entity: 'interestRate', sc: { bear: 0.01, bull: -0.005, mode: 'add' } },
  { key: 'amortPct', label: 'Annual amortisation (% of loan, operating years)', group: 'Financing', fmt: 'pct', def: 0.01 },
  { key: 'lpPct', label: 'LP share of equity', group: 'Waterfall', fmt: 'pct', def: 0.9 },
  { key: 'pref', label: 'Tier 1 preferred return (IRR hurdle)', group: 'Waterfall', fmt: 'pct', def: 0.08 },
  { key: 'hurdle2', label: 'Tier 2 IRR hurdle', group: 'Waterfall', fmt: 'pct', def: 0.12 },
  { key: 'promote2', label: 'GP promote above hurdle 1', group: 'Waterfall', fmt: 'pct', def: 0.2 },
  { key: 'promote3', label: 'GP promote above hurdle 2', group: 'Waterfall', fmt: 'pct', def: 0.3 },
];

const datasets: DatasetDef[] = [
  {
    key: 'unitmix',
    label: 'Unit mix / rent roll (optional; overrides GFA and rent when filled)',
    maxRows: 12,
    cols: [
      { key: 'type', label: 'Unit type', fmt: 'num', text: true },
      { key: 'units', label: 'Units', fmt: 'int' },
      { key: 'sqft', label: 'Sqft per unit', fmt: 'int' },
      { key: 'rentPsf', label: 'Rent per sqft p.a.', fmt: 'num' },
    ],
    rows: [],
  },
];

export const realEstate: EngineDef = {
  id: 'realEstate',
  label: 'Real Estate Development & Acquisition',
  short: 'Real Estate',
  description: 'Development vs stabilised toggle, S-curve construction draws, NOI, DSCR, exit cap, IRR and GP/LP waterfall.',
  keywords: [[/real estate|property|tower|development|gfa|nla|rent roll|unit mix|cap rate|noi|building|residential|office tower|mall|hotel|dscr/g, 2]],
  unit: 'm',
  fields,
  datasets,
  build(p, d, ctx) {
    const T = 10;
    const cols = Array.from({ length: T + 1 }, (_, i) => `Y${i}`);
    const mix = getRows(d, 'unitmix').filter((r) => num(r, 'units') > 0);
    const mixNla = mix.reduce((s, r) => s + num(r, 'units') * num(r, 'sqft'), 0);
    const useMix = mix.length > 0 && mixNla > 0;
    const nla = useMix ? mixNla : p.gfa * p.efficiency;
    const gfaEff = useMix ? mixNla / p.efficiency : p.gfa;
    const rentBase = useMix ? mix.reduce((s, r) => s + num(r, 'units') * num(r, 'sqft') * num(r, 'rentPsf'), 0) / mixNla : p.rentPsf;
    const rentEff = rentBase * (1 + p.rentAdj);
    const cy = Math.min(4, Math.max(1, Math.round(p.constructionYears)));
    const hard = (gfaEff * p.hardCostPsf) / 1e6;
    const soft = hard * p.softPct;
    const cont = (hard + soft) * p.contPct;
    const devCost = hard + soft + cont;
    const dev = p.mode === 1;
    const totalCost = dev ? p.landCost + devCost : p.acqPrice;
    const debtTotal = p.ltc * totalCost;
    const L = (x: number) => 1 / (1 + Math.exp(-8 * (x / cy - 0.5)));
    const z = () => new Array(T + 1).fill(0);
    const A: Record<string, number[]> = {};
    for (const k of ['t', 'land', 'scw', 'dev', 'cost', 'ops', 'yso', 'occ', 'rent', 'gpr', 'egi', 'opex', 'noi', 'sale', 'draw', 'int', 'amort', 'repay', 'bal', 'ucf', 'lcf', 'dscr', 'contrib', 'dist', 'pre1', 'd1', 'bal1', 'rem1', 'pre2', 'cap2', 'd2', 'bal2', 'd3', 'lpd', 'gpd', 'lpcf', 'gpcf']) A[k] = z();
    for (let i = 0; i <= T; i++) {
      const a = (k: string) => A[k];
      a('t')[i] = i;
      a('land')[i] = i === 0 ? (dev ? p.landCost : p.acqPrice) : 0;
      a('scw')[i] = i >= 1 && i <= cy ? (L(i) - L(i - 1)) / (L(cy) - L(0)) : 0;
      a('dev')[i] = dev && i >= 1 && i <= cy ? devCost * a('scw')[i] : 0;
      a('cost')[i] = a('land')[i] + a('dev')[i];
      a('ops')[i] = dev ? (i > cy ? 1 : 0) : i >= 1 ? 1 : 0;
      a('yso')[i] = a('ops')[i] * (i - (dev ? cy : 0));
      a('occ')[i] = a('ops')[i] * (dev ? Math.min(p.stabOcc, p.occY1 + (a('yso')[i] - 1) * p.occStep) : p.stabOcc);
      a('rent')[i] = i >= 1 ? rentEff * Math.pow(1 + p.rentGrowth, i - 1) : 0;
      a('gpr')[i] = (a('ops')[i] * nla * a('rent')[i]) / 1e6;
      a('egi')[i] = a('gpr')[i] * a('occ')[i];
      a('opex')[i] = a('egi')[i] * p.opexRatio;
      a('noi')[i] = a('egi')[i] - a('opex')[i];
      a('sale')[i] = i === T ? ((a('noi')[i] * (1 + p.rentGrowth)) / p.capRate) * (1 - p.exitCosts) : 0;
      a('draw')[i] = p.ltc * a('cost')[i];
      a('int')[i] = i >= 1 ? a('bal')[i - 1] * p.debtRate : 0;
      a('amort')[i] = a('ops')[i] * p.amortPct * debtTotal;
      a('repay')[i] = i === T ? (a('bal')[i - 1] || 0) + a('draw')[i] - a('amort')[i] : 0;
      a('bal')[i] = (i ? a('bal')[i - 1] : 0) + a('draw')[i] - a('amort')[i] - a('repay')[i];
      a('ucf')[i] = a('noi')[i] - a('cost')[i] + a('sale')[i];
      a('lcf')[i] = a('ucf')[i] + a('draw')[i] - a('int')[i] - a('amort')[i] - a('repay')[i];
      a('dscr')[i] = a('ops')[i] === 1 && a('int')[i] + a('amort')[i] > 0 ? a('noi')[i] / (a('int')[i] + a('amort')[i]) : 0;
      a('contrib')[i] = Math.max(0, -a('lcf')[i]);
      a('dist')[i] = Math.max(0, a('lcf')[i]);
      const prev = (k: string) => (i ? a(k)[i - 1] : 0);
      a('pre1')[i] = prev('bal1') * (1 + p.pref) + a('contrib')[i];
      a('d1')[i] = Math.min(a('dist')[i], a('pre1')[i]);
      a('bal1')[i] = a('pre1')[i] - a('d1')[i];
      a('rem1')[i] = a('dist')[i] - a('d1')[i];
      a('pre2')[i] = prev('bal2') * (1 + p.hurdle2) + a('contrib')[i];
      a('cap2')[i] = Math.max(0, a('pre2')[i] - a('d1')[i]);
      a('d2')[i] = Math.min(a('rem1')[i], a('cap2')[i] / (1 - p.promote2));
      a('bal2')[i] = a('pre2')[i] - a('d1')[i] - (1 - p.promote2) * a('d2')[i];
      a('d3')[i] = a('rem1')[i] - a('d2')[i];
      const inv = a('d1')[i] + (1 - p.promote2) * a('d2')[i] + (1 - p.promote3) * a('d3')[i];
      a('lpd')[i] = p.lpPct * inv;
      a('gpd')[i] = (1 - p.lpPct) * inv + p.promote2 * a('d2')[i] + p.promote3 * a('d3')[i];
      a('lpcf')[i] = -p.lpPct * a('contrib')[i] + a('lpd')[i];
      a('gpcf')[i] = -(1 - p.lpPct) * a('contrib')[i] + a('gpd')[i];
    }
    const uIrr = irr(A.ucf);
    const lIrr = irr(A.lcf);
    const eqIn = -A.lcf.filter((x) => x < 0).reduce((s, x) => s + x, 0);
    const eqOut = A.lcf.filter((x) => x > 0).reduce((s, x) => s + x, 0);
    const em = eqIn ? eqOut / eqIn : 0;
    const dscrPos = A.dscr.filter((x) => x > 0);
    const minD = dscrPos.length ? Math.min(...dscrPos) : 0;
    const avgD = dscrPos.length ? sum(dscrPos) / dscrPos.length : 0;
    const lpIrr = irr(A.lpcf);
    const gpIrr = irr(A.gpcf);
    const stabNoi = (nla * rentBase * (1 + p.rentAdj) * p.stabOcc * (1 - p.opexRatio)) / 1e6;
    const yoc = stabNoi / totalCost;
    const exitValue = A.sale[T] / (1 - p.exitCosts);
    const gpPromote = sum(A.gpd) - (1 - p.lpPct) * sum(A.dist) * 0;
    const lpMoic = (() => { const c = sum(A.lpcf.map((x) => (x < 0 ? -x : 0))); const o = sum(A.lpcf.map((x) => (x > 0 ? x : 0))); return c ? o / c : 0; })();

    const lIrrOf = (over: Record<string, number>) => realEstate.build({ ...p, ...over }, d, { ...ctx, noSens: true }).valuation.find((k) => k.id === 'lIrr')!.value;
    const sens = ctx.noSens
      ? undefined
      : sensGrid({
          title: 'Levered IRR: exit cap rate vs rent adjustment',
          rowLabel: 'Exit cap rate',
          colLabel: 'Rent adjustment',
          rowVals: around(p.capRate, 0.005),
          colVals: around(p.rentAdj, 0.05),
          rowFmt: 'pct',
          colFmt: 'pct',
          fmt: 'pct',
          eval: (r, c) => lIrrOf({ capRate: r, rentAdj: c }),
        });
    const scurve = 'IF(AND({p.mode}=1,{t}>=1,{t}<={p.constructionYears}),{kv.devCost}*(1/(1+EXP(-8*({t}/{p.constructionYears}-0.5)))-1/(1+EXP(-8*(({t}-1)/{p.constructionYears}-0.5))))/(1/(1+EXP(-8*(1-0.5)))-1/(1+EXP(-8*(0-0.5)))),0)';
    const w1 = (f: string) => fromCol(1, f);
    const schedules = [
      {
        id: 'cost',
        title: 'Development Budget and Construction Drawdown (S-curve)',
        columns: cols,
        rows: [
          R('t', 'Year index', A.t, 'int'),
          R('land', 'Land / acquisition cost', A.land, 'cur', { f: 'IF({t}=0,IF({p.mode}=1,{p.landCost},{p.acqPrice}),0)' }),
          R('scw', 'S-curve drawdown weight', A.scw, 'pct', { f: 'IF(AND({p.mode}=1,{t}>=1,{t}<={p.constructionYears}),(1/(1+EXP(-8*({t}/{p.constructionYears}-0.5)))-1/(1+EXP(-8*(({t}-1)/{p.constructionYears}-0.5))))/(1/(1+EXP(-8*(1-0.5)))-1/(1+EXP(-8*(0-0.5)))),0)' }),
          R('dev', 'Construction spend (hard + soft + contingency)', A.dev, 'cur', { f: scurve }),
          R('cost', 'Total project cost', A.cost, 'cur', { bold: true, f: '{land}+{dev}' }),
        ],
      },
      {
        id: 'ops',
        title: 'Operations and NOI',
        columns: cols,
        rows: [
          R('ops', 'Operating flag', A.ops, 'int', { f: 'IF({p.mode}=1,IF({t}>{p.constructionYears},1,0),IF({t}>=1,1,0))' }),
          R('yso', 'Years since opening', A.yso, 'int', { f: '{ops}*({t}-IF({p.mode}=1,{p.constructionYears},0))' }),
          R('occ', 'Occupancy', A.occ, 'pct', { f: '{ops}*IF({p.mode}=1,MIN({p.stabOcc},{p.occY1}+({yso}-1)*{p.occStep}),{p.stabOcc})' }),
          R('rent', 'Rent per sqft NLA', A.rent, 'num', { f: w1('{kv.rentEff}*(1+{p.rentGrowth})^({t}-1)') }),
          R('gpr', 'Gross potential rent', A.gpr, 'cur', { f: '{ops}*{kv.nla}*{rent}/1000000' }),
          R('egi', 'Effective gross income', A.egi, 'cur', { f: '{gpr}*{occ}' }),
          R('opex', 'Operating expenses', A.opex, 'cur', { f: '{egi}*{p.opexRatio}' }),
          R('noi', 'Net operating income', A.noi, 'cur', { bold: true, f: '{egi}-{opex}' }),
          R('sale', 'Net exit proceeds (forward NOI / cap rate, net of costs)', A.sale, 'cur', { f: 'IF({t}=10,{noi}*(1+{p.rentGrowth})/{p.capRate}*(1-{p.exitCosts}),0)' }),
        ],
      },
      {
        id: 'debt',
        title: 'Debt and Returns',
        columns: cols,
        rows: [
          R('draw', 'Loan drawdown (LTC)', A.draw, 'cur', { f: '{p.ltc}*{cost}' }),
          R('amort', 'Scheduled amortisation', A.amort, 'cur', { f: '{ops}*{p.amortPct}*{kv.debtTotal}' }),
          R('repay', 'Loan repayment at exit', A.repay, 'cur', { f: 'IF({t}=10,{bal[-1]}+{draw}-{amort},0)' }),
          R('bal', 'Loan balance', A.bal, 'cur', { bold: true, f: '{bal[-1]}+{draw}-{amort}-{repay}' }),
          R('int', 'Interest', A.int, 'cur', { f: w1('{bal[-1]}*{p.debtRate}') }),
          R('dscr', 'DSCR (NOI / debt service)', A.dscr, 'x', { f: 'IF(AND({ops}=1,({int}+{amort})>0),{noi}/({int}+{amort}),0)' }),
          R('ucf', 'Unlevered cash flow', A.ucf, 'cur', { bold: true, f: '{noi}-{cost}+{sale}' }),
          R('lcf', 'Levered (equity) cash flow', A.lcf, 'cur', { bold: true, f: '{ucf}+{draw}-{int}-{amort}-{repay}' }),
        ],
      },
      {
        id: 'wf',
        title: 'GP / LP Promote Waterfall (3 tiers)',
        columns: cols,
        rows: [
          R('contrib', 'Equity contributions', A.contrib, 'cur', { f: 'MAX(0,-{lcf})' }),
          R('dist', 'Distributable cash', A.dist, 'cur', { f: 'MAX(0,{lcf})' }),
          R('pre1', 'Tier 1 hurdle balance before distribution', A.pre1, 'cur', { f: '{bal1[-1]}*(1+{p.pref})+{contrib}' }),
          R('d1', 'Tier 1: return of capital + preferred return (pro rata)', A.d1, 'cur', { f: 'MIN({dist},{pre1})' }),
          R('bal1', 'Tier 1 hurdle balance', A.bal1, 'cur', { f: '{pre1}-{d1}' }),
          R('rem1', 'Cash remaining after tier 1', A.rem1, 'cur', { f: '{dist}-{d1}' }),
          R('pre2', 'Tier 2 hurdle balance before distribution', A.pre2, 'cur', { f: '{bal2[-1]}*(1+{p.hurdle2})+{contrib}' }),
          R('cap2', 'Tier 2 capacity (to investors)', A.cap2, 'cur', { f: 'MAX(0,{pre2}-{d1})' }),
          R('d2', 'Tier 2 distributions (investors + promote)', A.d2, 'cur', { f: 'MIN({rem1},{cap2}/(1-{p.promote2}))' }),
          R('bal2', 'Tier 2 hurdle balance', A.bal2, 'cur', { f: '{pre2}-{d1}-(1-{p.promote2})*{d2}' }),
          R('d3', 'Tier 3 distributions (investors + promote)', A.d3, 'cur', { f: '{rem1}-{d2}' }),
          R('lpd', 'LP distributions', A.lpd, 'cur', { f: '{p.lpPct}*({d1}+(1-{p.promote2})*{d2}+(1-{p.promote3})*{d3})' }),
          R('gpd', 'GP distributions (co-invest + promote)', A.gpd, 'cur', { f: '(1-{p.lpPct})*({d1}+(1-{p.promote2})*{d2}+(1-{p.promote3})*{d3})+{p.promote2}*{d2}+{p.promote3}*{d3}' }),
          R('lpcf', 'LP net cash flow', A.lpcf, 'cur', { bold: true, f: '-{p.lpPct}*{contrib}+{lpd}' }),
          R('gpcf', 'GP net cash flow', A.gpcf, 'cur', { bold: true, f: '-(1-{p.lpPct})*{contrib}+{gpd}' }),
        ],
      },
    ];
    const valuation = [
      K('nla', useMix ? 'Net lettable area (sqft, from unit mix)' : 'Net lettable area (sqft)', nla, 'int', useMix ? undefined : '{p.gfa}*{p.efficiency}', 'Programme'),
      K('gfaEff', 'Gross floor area used for cost (sqft)', gfaEff, 'int', useMix ? undefined : '{p.gfa}', 'Programme'),
      K('rentEff', useMix ? 'Effective rent per sqft (from unit mix, incl. adjustment)' : 'Effective rent per sqft (incl. adjustment)', rentEff, 'num', useMix ? undefined : '{p.rentPsf}*(1+{p.rentAdj})', 'Programme'),
      K('hard', 'Hard costs', hard, 'cur', '{kv.gfaEff}*{p.hardCostPsf}/1000000', 'Cost'),
      K('soft', 'Soft costs', soft, 'cur', '{kv.hard}*{p.softPct}', 'Cost'),
      K('cont', 'Contingency', cont, 'cur', '({kv.hard}+{kv.soft})*{p.contPct}', 'Cost'),
      K('devCost', 'Total development cost (ex land)', devCost, 'cur', '{kv.hard}+{kv.soft}+{kv.cont}', 'Cost'),
      K('totalCost', 'Total project cost', totalCost, 'cur', 'SUM({cost:*})', 'Cost'),
      K('debtTotal', 'Loan facility (LTC x total cost)', debtTotal, 'cur', '{p.ltc}*{kv.totalCost}', 'Financing'),
      K('stabNoi', 'Stabilised NOI (day-1 rents)', stabNoi, 'cur', '{kv.nla}*{kv.rentEff}*{p.stabOcc}*(1-{p.opexRatio})/1000000', 'Returns'),
      K('yoc', 'Yield on cost', yoc, 'pct', '{kv.stabNoi}/{kv.totalCost}', 'Returns'),
      K('exitValue', 'Gross exit value (Y10)', exitValue, 'cur', '{noi@last}*(1+{p.rentGrowth})/{p.capRate}', 'Returns'),
      K('uIrr', 'Unlevered IRR', uIrr, 'pct', 'IRR({ucf:*})', 'Returns'),
      K('lIrr', 'Levered IRR', lIrr, 'pct', 'IRR({lcf:*})', 'Returns'),
      K('eqIn', 'Peak equity invested', eqIn, 'cur', '-SUMIF({lcf:*},"<0")', 'Returns'),
      K('eqOut', 'Equity distributions', eqOut, 'cur', 'SUMIF({lcf:*},">0")', 'Returns'),
      K('em', 'Equity multiple', em, 'x', '{kv.eqOut}/{kv.eqIn}', 'Returns'),
      K('minD', 'Minimum DSCR (operating years)', minD, 'x', 'SMALL({dscr:*},COUNTIF({dscr:*},0)+1)', 'Credit'),
      K('avgD', 'Average DSCR (operating years)', avgD, 'x', 'AVERAGEIF({dscr:*},">0")', 'Credit'),
      K('lpIrr', 'LP IRR (after promote)', lpIrr, 'pct', 'IRR({lpcf:*})', 'Waterfall'),
      K('gpIrr', 'GP IRR (co-invest + promote)', gpIrr, 'pct', 'IRR({gpcf:*})', 'Waterfall'),
      K('promote', 'GP promote earned', sum(A.d2) * p.promote2 + sum(A.d3) * p.promote3, 'cur', 'SUMPRODUCT({d2:*})*{p.promote2}+SUMPRODUCT({d3:*})*{p.promote3}', 'Waterfall'),
    ];
    void gpPromote;
    void lpMoic;
    const football = [
      { label: 'Exit value: cap rate ±50bps', low: (A.noi[T] * (1 + p.rentGrowth)) / (p.capRate + 0.005), high: (A.noi[T] * (1 + p.rentGrowth)) / (p.capRate - 0.005), mid: exitValue },
      { label: 'Yield-on-cost value at exit cap', low: stabNoi / (p.capRate + 0.005), high: stabNoi / (p.capRate - 0.005), mid: stabNoi / p.capRate },
      { label: 'Total project cost range (±10%)', low: totalCost * 0.9, high: totalCost * 1.1, mid: totalCost },
    ];
    const cur = ctx.currency;
    const lbl = dev ? 'development' : 'stabilised acquisition';
    return {
      kpis: [
        KP('Total project cost', totalCost, 'cur', '{kv.totalCost}', lbl),
        KP('Stabilised NOI', stabNoi, 'cur', '{kv.stabNoi}'),
        KP('Yield on cost', yoc, 'pct', '{kv.yoc}'),
        KP('Unlevered IRR', uIrr, 'pct', '{kv.uIrr}'),
        KP('Levered IRR', lIrr, 'pct', '{kv.lIrr}'),
        KP('Equity multiple', em, 'x', '{kv.em}'),
      ],
      schedules,
      valuation,
      sens,
      football,
      charts: [
        {
          id: 'proj', title: 'NOI and occupancy', kind: 'combo', categories: cols, fmt: 'cur', secondaryFmt: 'pct',
          series: [
            { name: 'Net operating income', values: A.noi, type: 'bar' },
            { name: 'Occupancy', values: A.occ, type: 'line', secondary: true },
          ],
        },
        {
          id: 'cf', title: 'Unlevered vs levered cash flow', kind: 'bar', categories: cols, fmt: 'cur',
          series: [{ name: 'Unlevered', values: A.ucf }, { name: 'Levered', values: A.lcf }],
        },
        {
          id: 'cost', title: 'Construction S-curve spend', kind: 'combo', categories: cols, fmt: 'cur', secondaryFmt: 'cur',
          series: [{ name: 'Project cost', values: A.cost, type: 'bar' }, { name: 'Loan balance', values: A.bal, type: 'line' }],
        },
      ],
      commentary: {
        headline: `${dev ? 'Development' : 'Acquisition'} of ${money(totalCost, cur)} earns ${pc(lIrr)} levered IRR and ${mx(em)} equity multiple at a ${pc(p.capRate)} exit cap`,
        situation: `A ${(nla / 1000).toFixed(0)}k sqft NLA ${dev ? `development over ${cy} years` : 'stabilised asset'} costs ${money(totalCost, cur)}, funded ${pc(p.ltc, 0)} by debt and stabilising at ${money(stabNoi, cur)} NOI (${pc(yoc)} yield on cost).`,
        complication: `Returns hinge on the exit cap rate and lease-up speed: ${mx(minD)} minimum DSCR leaves limited cover while income ramps from ${pc(p.occY1, 0)} to ${pc(p.stabOcc, 0)} occupancy.`,
        resolution: `Unlevered IRR is ${pc(uIrr)} and levered IRR ${pc(lIrr)}; after promote, LPs earn ${pc(lpIrr)} and the GP ${pc(gpIrr)}.`,
        recommendations: [
          { title: 'Pre-let before drawing construction debt', detail: 'Secure anchor tenants to de-risk the lease-up years.' },
          { title: 'Hedge the exit', detail: `A 50bp move in exit cap shifts exit value by about ${money((football[0].high - football[0].low) / 2, cur)}.` },
          { title: 'Negotiate the promote structure', detail: `The GP promote of ${money(sum(A.d2) * p.promote2 + sum(A.d3) * p.promote3, cur)} is earned only above the ${pc(p.pref, 0)} and ${pc(p.hurdle2, 0)} hurdles.` },
        ],
        risks: [
          { risk: 'Construction cost overrun', mitigant: 'Fixed-price contract and 5% contingency held outside the loan.' },
          { risk: 'Slower lease-up', mitigant: 'Interest reserve and phased opening.' },
          { risk: 'Cap rate expansion at exit', mitigant: 'Underwrite at a cap rate 50-100bp above entry.' },
        ],
      },
      deck: {
        projTitle: 'NOI trajectory and cash flows',
        projTable: {
          columns: ['Y1', 'Y3', 'Y5', 'Y7', 'Y10'],
          rows: [
            { label: 'Occupancy', values: [1, 3, 5, 7, 10].map((i) => A.occ[i]), fmt: 'pct' },
            { label: 'NOI', values: [1, 3, 5, 7, 10].map((i) => A.noi[i]), fmt: 'cur', bold: true },
            { label: 'Unlevered CF', values: [1, 3, 5, 7, 10].map((i) => A.ucf[i]), fmt: 'cur' },
            { label: 'Levered CF', values: [1, 3, 5, 7, 10].map((i) => A.lcf[i]), fmt: 'cur' },
          ],
        },
        cashTitle: 'Debt service coverage and capital stack',
        coverage: [
          { label: 'Minimum DSCR', value: minD, fmt: 'x' },
          { label: 'Average DSCR', value: avgD, fmt: 'x' },
          { label: 'Loan facility', value: debtTotal, fmt: 'cur' },
          { label: 'Peak equity', value: eqIn, fmt: 'cur' },
        ],
        valuationTitle: 'Returns waterfall and exit value',
      },
    };
  },
};
