import type { DatasetDef, EngineDef, FieldDef } from '../types/models';
import { KP, K, R, around, getRows, num, sensGrid, sum } from './common';
import { money, pc } from '../utils/format';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SEASON = [0.07, 0.07, 0.08, 0.08, 0.08, 0.09, 0.08, 0.08, 0.09, 0.09, 0.09, 0.1];
const REV_VAR = [0.02, 0.035, -0.01, 0.04, 0.03, 0.05];
const OPX_VAR = [0.01, 0.03, 0.02, 0.04, 0.03, 0.02];

const fields: FieldDef[] = [
  { key: 'annualRev', label: 'Annual revenue budget', group: 'Budget', fmt: 'cur', def: 120, entity: 'revenue', sc: { bear: -0.08, bull: 0.05, mode: 'mul' } },
  { key: 'cogsPct', label: 'COGS (% revenue)', group: 'Budget', fmt: 'pct', def: 0.4, entity: 'cogsPct', sc: { bear: 0.02, bull: -0.01, mode: 'add' } },
  { key: 'opexFixed', label: 'Fixed opex per month', group: 'Budget', fmt: 'cur', def: 4.8 },
  { key: 'opexVarPct', label: 'Variable opex (% revenue)', group: 'Budget', fmt: 'pct', def: 0.08 },
  { key: 'capexMonthly', label: 'Capex per month', group: 'Budget', fmt: 'cur', def: 0.45 },
  { key: 'cash0', label: 'Opening cash', group: 'Liquidity', fmt: 'cur', def: 18, entity: 'cash' },
  { key: 'closedMonths', label: 'Months closed (actuals)', group: 'Actuals', fmt: 'int', def: 6 },
];

function defaultActuals() {
  const annual = 120;
  return MONTHS.map((m, i) => {
    const bud = annual * SEASON[i];
    const closed = i < REV_VAR.length;
    const rev = closed ? bud * (1 + REV_VAR[i]) : 0;
    const budOpex = 4.8 + bud * 0.08;
    return {
      month: m,
      season: SEASON[i],
      revenue: Math.round(rev * 100) / 100,
      cogs: closed ? Math.round(rev * 0.415 * 100) / 100 : 0,
      opex: closed ? Math.round(budOpex * (1 + OPX_VAR[i]) * 100) / 100 : 0,
    };
  });
}

const datasets: DatasetDef[] = [
  {
    key: 'actuals',
    label: 'Seasonality and monthly actuals',
    maxRows: 12,
    cols: [
      { key: 'month', label: 'Month', fmt: 'num', text: true },
      { key: 'season', label: 'Seasonality weight', fmt: 'pct' },
      { key: 'revenue', label: 'Actual revenue', fmt: 'cur' },
      { key: 'cogs', label: 'Actual COGS', fmt: 'cur' },
      { key: 'opex', label: 'Actual opex', fmt: 'cur' },
    ],
    rows: defaultActuals(),
  },
];

export const fpa: EngineDef = {
  id: 'fpa',
  label: 'FP&A Budgeting & Rolling Forecast',
  short: 'FP&A / Budget',
  description: 'Monthly budget vs actuals with $ and % variance, YTD view, reforecast, burn and runway.',
  keywords: [[/fp&a|fpa|budget(ing)?|variance|actuals?|reforecast|rolling forecast|bva|burn|runway/g, 2.5]],
  unit: 'm',
  fields,
  datasets,
  build(p, d, ctx) {
    const rows = getRows(d, 'actuals');
    const N = 12;
    const get = (i: number, k: string) => (rows[i] ? num(rows[i], k) : 0);
    const closedN = Math.max(0, Math.min(12, Math.round(p.closedMonths)));
    const z = () => new Array(N + 1).fill(0);
    const season = z(), m = z(), closed = z(), budRev = z(), budCogs = z(), budOpex = z(), budEbitda = z();
    const actRev = z(), actCogs = z(), actOpex = z(), actEbitda = z();
    const varRev = z(), varRevPct = z(), varEbitda = z(), varEbitdaPct = z();
    const reRev = z(), reCogs = z(), reOpex = z(), reEbitda = z(), capex = z(), burn = z(), cash = z();
    for (let i = 0; i < N; i++) {
      m[i] = i + 1;
      season[i] = get(i, 'season');
      closed[i] = m[i] <= p.closedMonths ? 1 : 0;
      budRev[i] = p.annualRev * season[i];
      budCogs[i] = budRev[i] * p.cogsPct;
      budOpex[i] = p.opexFixed + budRev[i] * p.opexVarPct;
      budEbitda[i] = budRev[i] - budCogs[i] - budOpex[i];
      actRev[i] = get(i, 'revenue');
      actCogs[i] = get(i, 'cogs');
      actOpex[i] = get(i, 'opex');
      actEbitda[i] = actRev[i] - actCogs[i] - actOpex[i];
    }
    const spClosed = (a: number[], b: number[]) => a.slice(0, N).reduce((s, x, i) => s + x * closed[i] * b[i], 0);
    const clos = closed.slice(0, N);
    const ytdRevVar = spClosed(actRev, clos) / (spClosed(budRev, clos) || 1) - 1;
    const ytdCogsPct = spClosed(actCogs, clos) / (spClosed(actRev, clos) || 1);
    const ytdOpexVar = spClosed(actOpex, clos) / (spClosed(budOpex, clos) || 1) - 1;
    for (let i = 0; i < N; i++) {
      varRev[i] = closed[i] * (actRev[i] - budRev[i]);
      varRevPct[i] = budRev[i] * closed[i] === 0 ? 0 : varRev[i] / budRev[i];
      varEbitda[i] = closed[i] * (actEbitda[i] - budEbitda[i]);
      varEbitdaPct[i] = budEbitda[i] * closed[i] === 0 ? 0 : varEbitda[i] / Math.abs(budEbitda[i]);
      reRev[i] = closed[i] === 1 ? actRev[i] : budRev[i] * (1 + ytdRevVar);
      reCogs[i] = closed[i] === 1 ? actCogs[i] : reRev[i] * ytdCogsPct;
      reOpex[i] = closed[i] === 1 ? actOpex[i] : budOpex[i] * (1 + ytdOpexVar);
      reEbitda[i] = reRev[i] - reCogs[i] - reOpex[i];
      capex[i] = p.capexMonthly;
      burn[i] = capex[i] - reEbitda[i];
      cash[i] = (i === 0 ? p.cash0 : cash[i - 1]) + reEbitda[i] - capex[i];
    }
    // FY column
    const fyOf = (a: number[]) => sum(a.slice(0, N));
    [season, budRev, budCogs, budOpex, budEbitda, actRev, actCogs, actOpex, actEbitda, varRev, varEbitda, reRev, reCogs, reOpex, reEbitda, capex, burn].forEach((a) => (a[N] = fyOf(a)));
    varRevPct[N] = budRev[N] === 0 ? 0 : varRev[N] / sum(budRev.slice(0, N).map((x, i) => x * closed[i]));
    cash[N] = cash[N - 1];
    const fyFlow = (id: string, base: string) => (c: number) => (c === N ? `SUM({${id}:0..11})` : base);
    const cols = [...MONTHS, 'FY'];

    const budMargin = budEbitda[N] / budRev[N];
    const reMargin = reEbitda[N] / reRev[N];
    const avgBurn = (() => {
      const xs = burn.slice(0, N).filter((_, i) => closed[i] === 0);
      return xs.length ? sum(xs) / xs.length : 0;
    })();
    const cashLast = cash[Math.max(1, closedN) - 1];
    const runway = avgBurn <= 0 ? 99 : cashLast / avgBurn;
    const ytdBudRev = spClosed(budRev, clos.map(() => 1));
    const ytdActRev = spClosed(actRev, clos.map(() => 1));
    const ytdVarPct = ytdBudRev ? ytdActRev / ytdBudRev - 1 : 0;

    const schedules = [
      {
        id: 'bud',
        title: 'Monthly Budget',
        columns: cols,
        rows: [
          R('m', 'Month number', m, 'int'),
          R('closed', 'Closed month flag', closed, 'int', { f: (c) => (c < N ? 'IF({m}<={p.closedMonths},1,0)' : null) }),
          R('season', 'Seasonality weight', season, 'pct', { f: (c) => (c === N ? 'SUM({season:0..11})' : null) }),
          R('budRev', 'Budget revenue', budRev, 'cur', { bold: true, f: fyFlow('budRev', '{p.annualRev}*{season}') }),
          R('budCogs', 'Budget COGS', budCogs, 'cur', { f: fyFlow('budCogs', '{budRev}*{p.cogsPct}') }),
          R('budOpex', 'Budget opex', budOpex, 'cur', { f: fyFlow('budOpex', '{p.opexFixed}+{budRev}*{p.opexVarPct}') }),
          R('budEbitda', 'Budget EBITDA', budEbitda, 'cur', { bold: true, f: '{budRev}-{budCogs}-{budOpex}' }),
        ],
      },
      {
        id: 'act',
        title: 'Actuals and Variance (closed months)',
        columns: cols,
        rows: [
          R('actRev', 'Actual revenue', actRev, 'cur', { f: (c) => (c === N ? 'SUM({actRev:0..11})' : null) }),
          R('actCogs', 'Actual COGS', actCogs, 'cur', { f: (c) => (c === N ? 'SUM({actCogs:0..11})' : null) }),
          R('actOpex', 'Actual opex', actOpex, 'cur', { f: (c) => (c === N ? 'SUM({actOpex:0..11})' : null) }),
          R('actEbitda', 'Actual EBITDA', actEbitda, 'cur', { bold: true, f: '{actRev}-{actCogs}-{actOpex}' }),
          R('varRev', 'Revenue variance ($)', varRev, 'cur', { f: (c) => (c < N ? '{closed}*({actRev}-{budRev})' : 'SUM({varRev:0..11})') }),
          R('varRevPct', 'Revenue variance (%)', varRevPct, 'pct', { f: (c) => (c < N ? 'IF({budRev}*{closed}=0,0,{varRev}/{budRev})' : 'IF(SUMPRODUCT({closed:0..11},{budRev:0..11})=0,0,{varRev}/SUMPRODUCT({closed:0..11},{budRev:0..11}))') }),
          R('varEbitda', 'EBITDA variance ($)', varEbitda, 'cur', { f: (c) => (c < N ? '{closed}*({actEbitda}-{budEbitda})' : 'SUM({varEbitda:0..11})') }),
          R('varEbitdaPct', 'EBITDA variance (%)', varEbitdaPct, 'pct', { f: (c) => (c < N ? 'IF({budEbitda}*{closed}=0,0,{varEbitda}/ABS({budEbitda}))' : null) }),
        ],
      },
      {
        id: 'rf',
        title: 'Rolling Reforecast (actuals + run-rate-adjusted budget)',
        columns: cols,
        rows: [
          R('reRev', 'Reforecast revenue', reRev, 'cur', { bold: true, f: (c) => (c < N ? 'IF({closed}=1,{actRev},{budRev}*(1+{kv.ytdRevVar}))' : 'SUM({reRev:0..11})') }),
          R('reCogs', 'Reforecast COGS', reCogs, 'cur', { f: (c) => (c < N ? 'IF({closed}=1,{actCogs},{reRev}*{kv.ytdCogsPct})' : 'SUM({reCogs:0..11})') }),
          R('reOpex', 'Reforecast opex', reOpex, 'cur', { f: (c) => (c < N ? 'IF({closed}=1,{actOpex},{budOpex}*(1+{kv.ytdOpexVar}))' : 'SUM({reOpex:0..11})') }),
          R('reEbitda', 'Reforecast EBITDA', reEbitda, 'cur', { bold: true, f: '{reRev}-{reCogs}-{reOpex}' }),
          R('capex', 'Capex', capex, 'cur', { f: (c) => (c < N ? '{p.capexMonthly}' : 'SUM({capex:0..11})') }),
          R('burn', 'Net burn (capex - EBITDA)', burn, 'cur', { f: '{capex}-{reEbitda}' }),
          R('cash', 'Ending cash', cash, 'cur', { bold: true, f: (c) => (c < N ? 'IF({m}=1,{p.cash0},{cash[-1]})+{reEbitda}-{capex}' : '{cash[-1]}') }),
        ],
      },
    ];

    const valuation = [
      K('ytdRevVar', 'YTD revenue variance vs budget', ytdRevVar, 'pct', 'SUMPRODUCT({closed:0..11},{actRev:0..11})/SUMPRODUCT({closed:0..11},{budRev:0..11})-1', 'YTD'),
      K('ytdCogsPct', 'YTD COGS % of revenue', ytdCogsPct, 'pct', 'SUMPRODUCT({closed:0..11},{actCogs:0..11})/SUMPRODUCT({closed:0..11},{actRev:0..11})', 'YTD'),
      K('ytdOpexVar', 'YTD opex variance vs budget', ytdOpexVar, 'pct', 'SUMPRODUCT({closed:0..11},{actOpex:0..11})/SUMPRODUCT({closed:0..11},{budOpex:0..11})-1', 'YTD'),
      K('fyBudRev', 'FY budget revenue', budRev[N], 'cur', '{budRev@12}', 'Full year'),
      K('fyReRev', 'FY reforecast revenue', reRev[N], 'cur', '{reRev@12}', 'Full year'),
      K('fyBudEbitda', 'FY budget EBITDA', budEbitda[N], 'cur', '{budEbitda@12}', 'Full year'),
      K('fyReEbitda', 'FY reforecast EBITDA', reEbitda[N], 'cur', '{reEbitda@12}', 'Full year'),
      K('avgBurn', 'Average monthly net burn (open months)', avgBurn, 'cur', 'IFERROR(AVERAGEIF({closed:0..11},0,{burn:0..11}),0)', 'Liquidity'),
      K('cashLast', 'Cash at last closed month', cashLast, 'cur', 'INDEX({cash:0..11},MAX(1,{p.closedMonths}))', 'Liquidity'),
      K('runway', 'Runway (months; 99 = self-funding)', runway, 'num', 'IF({kv.avgBurn}<=0,99,{kv.cashLast}/{kv.avgBurn})', 'Liquidity'),
    ];

    const sens = ctx.noSens
      ? undefined
      : sensGrid({
          title: 'FY reforecast EBITDA: revenue budget vs COGS %',
          rowLabel: 'Annual revenue budget',
          colLabel: 'COGS % of revenue',
          rowVals: around(p.annualRev, p.annualRev * 0.05),
          colVals: around(p.cogsPct, 0.01),
          rowFmt: 'cur',
          colFmt: 'pct',
          fmt: 'cur',
          eval: (r, c) => fpa.build({ ...p, annualRev: r, cogsPct: c }, d, { ...ctx, noSens: true }).valuation.find((k) => k.id === 'fyReEbitda')!.value,
        });
    const cur = ctx.currency;
    const mcat = MONTHS;
    return {
      kpis: [
        KP('FY budget revenue', budRev[N], 'cur', '{kv.fyBudRev}'),
        KP('FY reforecast revenue', reRev[N], 'cur', '{kv.fyReRev}', `${pc(reRev[N] / budRev[N] - 1)} vs budget`),
        KP('YTD revenue variance', ytdVarPct, 'pct', '{kv.ytdRevVar}'),
        KP('FY reforecast EBITDA', reEbitda[N], 'cur', '{kv.fyReEbitda}', `margin ${pc(reMargin)}`),
        KP('Ending cash (Dec)', cash[N], 'cur', '{cash@12}'),
        KP('Runway (months)', runway, 'num', '{kv.runway}', runway >= 99 ? 'self-funding' : undefined),
      ],
      schedules,
      valuation,
      sens,
      charts: [
        {
          id: 'bva', title: 'Budget vs reforecast revenue', kind: 'combo', categories: mcat, fmt: 'cur', secondaryFmt: 'pct',
          series: [
            { name: 'Budget', values: budRev.slice(0, N), type: 'bar' },
            { name: 'Reforecast / actual', values: reRev.slice(0, N), type: 'bar' },
            { name: 'Revenue variance %', values: varRevPct.slice(0, N), type: 'line', secondary: true },
          ],
        },
        {
          id: 'ebitda', title: 'EBITDA: budget vs reforecast', kind: 'bar', categories: mcat, fmt: 'cur',
          series: [{ name: 'Budget EBITDA', values: budEbitda.slice(0, N) }, { name: 'Reforecast EBITDA', values: reEbitda.slice(0, N) }],
        },
        { id: 'cash', title: 'Ending cash', kind: 'area', categories: mcat, fmt: 'cur', series: [{ name: 'Cash', values: cash.slice(0, N) }] },
      ],
      commentary: {
        headline: `FY reforecast lands at ${money(reRev[N], cur)} revenue, ${pc(reRev[N] / budRev[N] - 1)} versus budget, with ${money(reEbitda[N], cur)} EBITDA`,
        situation: `After ${closedN} closed months, revenue is ${pc(ytdRevVar)} against budget and opex is ${pc(ytdOpexVar)} against plan.`,
        complication: `Opex is running ahead of the revenue beat, so EBITDA conversion (${pc(reMargin)} reforecast margin vs ${pc(budMargin)} budget) is the swing factor for the year.`,
        resolution: `The reforecast rolls actuals forward and applies YTD run-rates to open months: FY EBITDA of ${money(reEbitda[N], cur)} versus ${money(budEbitda[N], cur)} budgeted, closing the year with ${money(cash[N], cur)} cash.`,
        recommendations: [
          { title: 'Hold opex to budget in open months', detail: `YTD opex variance of ${pc(ytdOpexVar)} costs about ${money(Math.abs(ytdOpexVar) * sum(budOpex.slice(closedN, N)), cur)} over the remaining months.` },
          { title: 'Adopt the reforecast as the operating plan', detail: 'Re-baseline targets monthly using actuals plus run-rate drivers.' },
          { title: 'Track runway weekly', detail: runway >= 99 ? 'The business is self-funding on the reforecast; keep a minimum cash floor.' : `Runway is ${runway.toFixed(1)} months at the current burn.` },
        ],
        risks: [
          { risk: 'Revenue beat reverses in H2', mitigant: 'Tie hiring releases to rolling 3-month bookings.' },
          { risk: 'Cost creep in fixed opex', mitigant: 'Monthly cost-centre owner reviews with variance thresholds.' },
          { risk: 'Seasonality assumption error', mitigant: 'Refresh weights from the last three years of actuals.' },
        ],
      },
      deck: {
        projTitle: 'Budget versus reforecast by month',
        projTable: {
          columns: ['H1 budget', 'H1 actual / RF', 'H2 budget', 'H2 reforecast', 'FY reforecast'],
          rows: [
            { label: 'Revenue', values: [sum(budRev.slice(0, 6)), sum(reRev.slice(0, 6)), sum(budRev.slice(6, 12)), sum(reRev.slice(6, 12)), reRev[N]], fmt: 'cur', bold: true },
            { label: 'EBITDA', values: [sum(budEbitda.slice(0, 6)), sum(reEbitda.slice(0, 6)), sum(budEbitda.slice(6, 12)), sum(reEbitda.slice(6, 12)), reEbitda[N]], fmt: 'cur' },
            { label: 'Capex', values: [sum(capex.slice(0, 6)), sum(capex.slice(0, 6)), sum(capex.slice(6, 12)), sum(capex.slice(6, 12)), capex[N]], fmt: 'cur' },
          ],
        },
        cashTitle: 'Liquidity, burn and runway',
        coverage: [
          { label: 'Ending cash (Dec)', value: cash[N], fmt: 'cur' },
          { label: 'Avg monthly burn (open months)', value: avgBurn, fmt: 'cur' },
          { label: 'Runway (months)', value: runway, fmt: 'num' },
          { label: 'YTD revenue variance', value: ytdVarPct, fmt: 'pct' },
        ],
        valuationTitle: 'Budget variance summary',
      },
    };
  },
};
