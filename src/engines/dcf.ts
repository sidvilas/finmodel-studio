import type { EngineDef, FieldDef } from '../types/models';
import { KP, K, R, around, fromCol, sensGrid, sum, yearCols } from './common';
import { money, mx, pc } from '../utils/format';

const fields: FieldDef[] = [
  { key: 'revenue0', label: 'LTM revenue', group: 'Operating', fmt: 'cur', def: 1000, entity: 'revenue' },
  { key: 'growth', label: 'Year-1 revenue growth (fades to terminal)', group: 'Operating', fmt: 'pct', def: 0.12, entity: 'growth', sc: { bear: -0.04, bull: 0.03, mode: 'add' } },
  { key: 'ebitdaMargin', label: 'EBITDA margin', group: 'Operating', fmt: 'pct', def: 0.22, entity: 'ebitdaMargin', sc: { bear: -0.025, bull: 0.02, mode: 'add' } },
  { key: 'daPct', label: 'D&A (% revenue)', group: 'Operating', fmt: 'pct', def: 0.04, entity: 'daPct' },
  { key: 'capexPct', label: 'Capex (% revenue)', group: 'Operating', fmt: 'pct', def: 0.05, entity: 'capexPct' },
  { key: 'nwcPct', label: 'Net working capital (% incremental revenue)', group: 'Operating', fmt: 'pct', def: 0.1, entity: 'nwcPct' },
  { key: 'taxRate', label: 'Tax rate', group: 'Operating', fmt: 'pct', def: 0.25, entity: 'taxRate' },
  { key: 'rf', label: 'Risk-free rate', group: 'WACC', fmt: 'pct', def: 0.042, entity: 'riskFree' },
  { key: 'erp', label: 'Equity risk premium', group: 'WACC', fmt: 'pct', def: 0.055 },
  { key: 'beta', label: 'Levered beta', group: 'WACC', fmt: 'num2', def: 1.1, entity: 'beta', sc: { bear: 0.15, bull: -0.1, mode: 'add' } },
  { key: 'sizePremium', label: 'Size / specific premium', group: 'WACC', fmt: 'pct', def: 0 },
  { key: 'kd', label: 'Pre-tax cost of debt', group: 'WACC', fmt: 'pct', def: 0.07, entity: 'interestRate' },
  { key: 'debtWeight', label: 'Debt / capital', group: 'WACC', fmt: 'pct', def: 0.25, entity: 'debtPct' },
  { key: 'waccOverride', label: 'WACC override (0 = build-up)', group: 'WACC', fmt: 'pct', def: 0, entity: 'wacc' },
  { key: 'terminalGrowth', label: 'Terminal growth', group: 'Terminal value', fmt: 'pct', def: 0.025, entity: 'terminalGrowth', sc: { bear: -0.005, bull: 0.005, mode: 'add' } },
  { key: 'exitMultiple', label: 'Exit EV / EBITDA multiple', group: 'Terminal value', fmt: 'x', def: 11, entity: 'exitMultiple', sc: { bear: -1.5, bull: 1.5, mode: 'add' } },
  { key: 'netDebt', label: 'Net debt', group: 'Equity bridge', fmt: 'cur', def: 200, entity: 'netDebt' },
  { key: 'shares', label: 'Diluted shares (m)', group: 'Equity bridge', fmt: 'num', def: 100, entity: 'shares' },
  { key: 'debt0', label: 'Opening debt (for FCFE)', group: 'Equity bridge', fmt: 'cur', def: 300, entity: 'debt' },
  { key: 'repay', label: 'Debt repayment p.a. (for FCFE)', group: 'Equity bridge', fmt: 'cur', def: 20 },
];

export const dcf: EngineDef = {
  id: 'dcf',
  label: 'DCF Valuation (FCFF & FCFE)',
  short: 'DCF',
  description: 'WACC build-up, five-year FCFF/FCFE, Gordon growth and exit multiple terminal values, WACC vs growth sensitivity.',
  keywords: [[/dcf|discounted cash ?flow|wacc|intrinsic value|terminal value|fcff|fcfe|enterprise value/g, 3]],
  unit: 'm',
  fields,
  datasets: [],
  build(p, _d, ctx) {
    const n = 5;
    const cols = yearCols(n);
    const z = () => new Array(n + 1).fill(0);
    const t = z(), g = z(), rev = z(), ebitda = z(), da = z(), ebit = z(), tax = z(), nopat = z(), capex = z(), dnwc = z(), fcff = z(), df = z(), pv = z();
    const dbal = z(), repA = z(), intAT = z(), fcfe = z(), dfe = z(), pvfe = z();
    const ke = p.rf + p.beta * p.erp + p.sizePremium;
    const kdat = p.kd * (1 - p.taxRate);
    const wacc = p.waccOverride > 0 ? p.waccOverride : (1 - p.debtWeight) * ke + p.debtWeight * kdat;
    const guard = (w: number, gr: number) => Math.max(w - gr, 0.005);
    rev[0] = p.revenue0;
    dbal[0] = p.debt0;
    for (let i = 0; i <= n; i++) {
      t[i] = i;
      if (i > 0) {
        g[i] = p.growth - ((p.growth - p.terminalGrowth) * (i - 1)) / 5;
        rev[i] = rev[i - 1] * (1 + g[i]);
      }
      ebitda[i] = rev[i] * p.ebitdaMargin;
      da[i] = rev[i] * p.daPct;
      ebit[i] = ebitda[i] - da[i];
      tax[i] = Math.max(0, ebit[i]) * p.taxRate;
      nopat[i] = ebit[i] - tax[i];
      capex[i] = rev[i] * p.capexPct;
      if (i > 0) {
        dnwc[i] = p.nwcPct * (rev[i] - rev[i - 1]);
        fcff[i] = nopat[i] + da[i] - capex[i] - dnwc[i];
        df[i] = 1 / Math.pow(1 + wacc, i);
        pv[i] = fcff[i] * df[i];
        dbal[i] = Math.max(0, dbal[i - 1] - p.repay);
        repA[i] = dbal[i - 1] - dbal[i];
        intAT[i] = dbal[i - 1] * p.kd * (1 - p.taxRate);
        fcfe[i] = fcff[i] - intAT[i] - repA[i];
        dfe[i] = 1 / Math.pow(1 + ke, i);
        pvfe[i] = fcfe[i] * dfe[i];
      }
    }
    const sumPV = sum(pv);
    const tvG = (fcff[n] * (1 + p.terminalGrowth)) / guard(wacc, p.terminalGrowth);
    const pvTvG = tvG / Math.pow(1 + wacc, n);
    const evG = sumPV + pvTvG;
    const tvX = ebitda[n] * p.exitMultiple;
    const pvTvX = tvX / Math.pow(1 + wacc, n);
    const evX = sumPV + pvTvX;
    const ev = (evG + evX) / 2;
    const eqV = ev - p.netDebt;
    const price = eqV / p.shares;
    const tvShare = (pvTvG + pvTvX) / 2 / ev;
    const impliedExit = tvG / ebitda[n];
    const impliedG = (tvX * wacc - fcff[n]) / (tvX + fcff[n]);
    const sumFe = sum(pvfe);
    const tvFe = (fcfe[n] * (1 + p.terminalGrowth)) / guard(ke, p.terminalGrowth);
    const eqFE = sumFe + tvFe / Math.pow(1 + ke, n);
    const priceFE = eqFE / p.shares;
    const evGrid = (w: number, gr: number) => {
      let s = 0;
      for (let i = 1; i <= n; i++) s += fcff[i] / Math.pow(1 + w, i);
      return s + (fcff[n] * (1 + gr)) / guard(w, gr) / Math.pow(1 + w, n);
    };
    const evExit = (w: number, m: number) => {
      let s = 0;
      for (let i = 1; i <= n; i++) s += fcff[i] / Math.pow(1 + w, i);
      return s + (ebitda[n] * m) / Math.pow(1 + w, n);
    };
    const w1 = (f: string) => fromCol(1, f);
    const mar = ebitda.map((e, i) => e / rev[i]);

    const schedules = [
      {
        id: 'fcff',
        title: 'Free Cash Flow to Firm (FCFF)',
        columns: cols,
        rows: [
          R('t', 'Year index', t, 'int'),
          R('g', 'Revenue growth', g, 'pct', { f: w1('{p.growth}-({p.growth}-{p.terminalGrowth})*({t}-1)/5') }),
          R('rev', 'Revenue', rev, 'cur', { bold: true, f: w1('{rev[-1]}*(1+{g})') }),
          R('ebitda', 'EBITDA', ebitda, 'cur', { bold: true, f: '{rev}*{p.ebitdaMargin}' }),
          R('da', 'D&A', da, 'cur', { f: '{rev}*{p.daPct}' }),
          R('ebit', 'EBIT', ebit, 'cur', { f: '{ebitda}-{da}' }),
          R('tax', 'Taxes on EBIT', tax, 'cur', { f: 'MAX(0,{ebit})*{p.taxRate}' }),
          R('nopat', 'NOPAT', nopat, 'cur', { bold: true, f: '{ebit}-{tax}' }),
          R('capex', 'Capex', capex, 'cur', { f: '{rev}*{p.capexPct}' }),
          R('dnwc', 'Increase in net working capital', dnwc, 'cur', { f: w1('{p.nwcPct}*({rev}-{rev[-1]})') }),
          R('fcff', 'Free cash flow to firm', fcff, 'cur', { bold: true, f: w1('{nopat}+{da}-{capex}-{dnwc}') }),
          R('df', 'Discount factor (WACC)', df, 'num2', { f: w1('1/(1+{kv.wacc})^{t}') }),
          R('pv', 'PV of FCFF', pv, 'cur', { f: w1('{fcff}*{df}') }),
        ],
      },
      {
        id: 'fcfe',
        title: 'Free Cash Flow to Equity (FCFE)',
        columns: cols,
        rows: [
          R('dbal', 'Debt balance', dbal, 'cur', { f: (c) => (c === 0 ? '{p.debt0}' : 'MAX(0,{dbal[-1]}-{p.repay})') }),
          R('repA', 'Debt repayment', repA, 'cur', { f: w1('{dbal[-1]}-{dbal}') }),
          R('intAT', 'After-tax interest', intAT, 'cur', { f: w1('{dbal[-1]}*{p.kd}*(1-{p.taxRate})') }),
          R('fcfe', 'FCFE (FCFF - after-tax interest - repayment)', fcfe, 'cur', { bold: true, f: w1('{fcff}-{intAT}-{repA}') }),
          R('dfe', 'Discount factor (cost of equity)', dfe, 'num2', { f: w1('1/(1+{kv.ke})^{t}') }),
          R('pvfe', 'PV of FCFE', pvfe, 'cur', { f: w1('{fcfe}*{dfe}') }),
        ],
      },
    ];
    const valuation = [
      K('ke', 'Cost of equity (CAPM)', ke, 'pct', '{p.rf}+{p.beta}*{p.erp}+{p.sizePremium}', 'WACC'),
      K('kdat', 'After-tax cost of debt', kdat, 'pct', '{p.kd}*(1-{p.taxRate})', 'WACC'),
      K('wacc', 'WACC', wacc, 'pct', 'IF({p.waccOverride}>0,{p.waccOverride},(1-{p.debtWeight})*{kv.ke}+{p.debtWeight}*{kv.kdat})', 'WACC'),
      K('sumPV', 'Sum of PV of FCFF (Y1-Y5)', sumPV, 'cur', 'SUM({pv:*})', 'FCFF method'),
      K('tvG', 'Terminal value (Gordon growth)', tvG, 'cur', '{fcff@last}*(1+{p.terminalGrowth})/MAX({kv.wacc}-{p.terminalGrowth},0.005)', 'FCFF method'),
      K('pvTvG', 'PV of terminal value (Gordon)', pvTvG, 'cur', '{kv.tvG}/(1+{kv.wacc})^5', 'FCFF method'),
      K('evG', 'Enterprise value (Gordon growth)', evG, 'cur', '{kv.sumPV}+{kv.pvTvG}', 'FCFF method'),
      K('tvX', 'Terminal value (exit multiple)', tvX, 'cur', '{ebitda@last}*{p.exitMultiple}', 'FCFF method'),
      K('pvTvX', 'PV of terminal value (exit multiple)', pvTvX, 'cur', '{kv.tvX}/(1+{kv.wacc})^5', 'FCFF method'),
      K('evX', 'Enterprise value (exit multiple)', evX, 'cur', '{kv.sumPV}+{kv.pvTvX}', 'FCFF method'),
      K('ev', 'Enterprise value (blended)', ev, 'cur', '({kv.evG}+{kv.evX})/2', 'Equity bridge'),
      K('eqV', 'Equity value', eqV, 'cur', '{kv.ev}-{p.netDebt}', 'Equity bridge'),
      K('price', 'Implied value per share', price, 'price', '{kv.eqV}/{p.shares}', 'Equity bridge'),
      K('tvShare', 'Terminal value as % of EV', tvShare, 'pct', '({kv.pvTvG}+{kv.pvTvX})/2/{kv.ev}', 'Diagnostics'),
      K('impExit', 'Implied exit multiple from Gordon growth', impliedExit, 'x', '{kv.tvG}/{ebitda@last}', 'Diagnostics'),
      K('impG', 'Implied perpetual growth from exit multiple', impliedG, 'pct', '({kv.tvX}*{kv.wacc}-{fcff@last})/({kv.tvX}+{fcff@last})', 'Diagnostics'),
      K('sumFe', 'Sum of PV of FCFE (Y1-Y5)', sumFe, 'cur', 'SUM({pvfe:*})', 'FCFE method'),
      K('tvFe', 'Terminal value of FCFE (Gordon)', tvFe, 'cur', '{fcfe@last}*(1+{p.terminalGrowth})/MAX({kv.ke}-{p.terminalGrowth},0.005)', 'FCFE method'),
      K('eqFE', 'Equity value (FCFE method)', eqFE, 'cur', '{kv.sumFe}+{kv.tvFe}/(1+{kv.ke})^5', 'FCFE method'),
      K('priceFE', 'Value per share (FCFE method)', priceFE, 'price', '{kv.eqFE}/{p.shares}', 'FCFE method'),
    ];
    const rowV = around(wacc, 0.01);
    const colV = around(p.terminalGrowth, 0.005);
    const sens = ctx.noSens
      ? undefined
      : sensGrid({
          title: 'Enterprise value (Gordon growth): WACC vs terminal growth',
          rowLabel: 'WACC',
          colLabel: 'Terminal growth',
          rowVals: rowV,
          colVals: colV,
          rowFmt: 'pct',
          colFmt: 'pct',
          fmt: 'cur',
          f: 'SUMPRODUCT({fcff:1..last}/(1+{r})^{t:1..last})+{fcff@last}*(1+{c})/MAX({r}-{c},0.005)/(1+{r})^5',
          eval: (w, gr) => evGrid(w, gr),
        });
    const football = [
      { label: 'DCF: Gordon growth (WACC ±1%)', low: evGrid(wacc + 0.01, p.terminalGrowth), high: evGrid(wacc - 0.01, p.terminalGrowth), mid: evG },
      { label: 'DCF: exit multiple (±1.0x)', low: evExit(wacc, p.exitMultiple - 1), high: evExit(wacc, p.exitMultiple + 1), mid: evX },
      { label: 'DCF: terminal growth (±0.5%)', low: evGrid(wacc, p.terminalGrowth - 0.005), high: evGrid(wacc, p.terminalGrowth + 0.005), mid: evG },
      { label: 'FCFE method + net debt', low: eqFE * 0.95 + p.netDebt, high: eqFE * 1.05 + p.netDebt, mid: eqFE + p.netDebt },
    ];
    const cur = ctx.currency;
    return {
      kpis: [
        KP('Enterprise value', ev, 'cur', '{kv.ev}', 'blended TV methods'),
        KP('Equity value', eqV, 'cur', '{kv.eqV}'),
        KP('Implied share price', price, 'price', '{kv.price}', cur),
        KP('WACC', wacc, 'pct', '{kv.wacc}'),
        KP('Terminal value % of EV', tvShare, 'pct', '{kv.tvShare}'),
        KP('Implied exit multiple', impliedExit, 'x', '{kv.impExit}', 'from Gordon growth'),
      ],
      schedules,
      valuation,
      sens,
      football,
      charts: [
        {
          id: 'proj', title: 'Revenue, EBITDA and margin', kind: 'combo', categories: cols, fmt: 'cur', secondaryFmt: 'pct',
          series: [
            { name: 'Revenue', values: rev, type: 'bar' },
            { name: 'EBITDA', values: ebitda, type: 'bar' },
            { name: 'EBITDA margin', values: mar, type: 'line', secondary: true },
          ],
        },
        {
          id: 'fcf', title: 'Free cash flow: FCFF, FCFE and PV of FCFF', kind: 'combo', categories: cols.slice(1), fmt: 'cur',
          series: [
            { name: 'FCFF', values: fcff.slice(1), type: 'bar' },
            { name: 'FCFE', values: fcfe.slice(1), type: 'bar' },
            { name: 'PV of FCFF', values: pv.slice(1), type: 'line' },
          ],
        },
        {
          id: 'bridge', title: 'Enterprise value to equity value', kind: 'waterfall', fmt: 'cur',
          categories: ['PV of FCFF', 'PV of terminal value', 'Enterprise value (total)', 'Net debt', 'Equity value (total)'],
          series: [{ name: 'Value', values: [sumPV, (pvTvG + pvTvX) / 2, 0, -p.netDebt, 0] }],
        },
      ],
      commentary: {
        headline: `DCF points to ${money(ev, cur)} enterprise value and ${cur} ${price.toFixed(2)} per share at a ${pc(wacc)} WACC`,
        situation: `The business grows revenue from ${money(p.revenue0, cur)} at ${pc(p.growth)}, fading toward ${pc(p.terminalGrowth)}, with a ${pc(p.ebitdaMargin)} EBITDA margin.`,
        complication: `Terminal value is ${pc(tvShare, 0)} of enterprise value, so the answer is sensitive to WACC and exit assumptions: Gordon growth implies ${mx(impliedExit)} EBITDA versus ${mx(p.exitMultiple)} assumed.`,
        resolution: `The blended DCF gives ${money(ev, cur)} EV and ${money(eqV, cur)} equity value after ${money(p.netDebt, cur)} net debt; the FCFE cross-check gives ${cur} ${priceFE.toFixed(2)} per share.`,
        recommendations: [
          { title: 'Anchor on the range, not the point', detail: `Gordon growth runs ${money(football[0].low, cur)} to ${money(football[0].high, cur)} across WACC ±1%.` },
          { title: 'Pressure-test the margin path', detail: `One point of EBITDA margin moves Year-5 EBITDA by ${money(rev[n] * 0.01, cur)}.` },
          { title: 'Triangulate with market multiples', detail: `Reconcile the ${mx(impliedExit)} implied exit multiple with trading and deal comparables.` },
        ],
        risks: [
          { risk: 'WACC understated for the risk profile', mitigant: 'Cross-check beta against a peer set and add a specific premium if warranted.' },
          { risk: 'Terminal value dominance', mitigant: 'Show EV with both TV methods and cap implied multiples.' },
          { risk: 'Optimistic fade in growth', mitigant: 'Use the bear case as the planning floor.' },
        ],
      },
      deck: {
        projTitle: 'Five-year projections and free cash flow',
        projTable: {
          columns: cols,
          rows: [
            { label: 'Revenue', values: rev, fmt: 'cur', bold: true },
            { label: 'EBITDA', values: ebitda, fmt: 'cur' },
            { label: 'EBITDA margin', values: mar, fmt: 'pct' },
            { label: 'FCFF', values: fcff, fmt: 'cur' },
          ],
        },
        cashTitle: 'Cost of capital and terminal value diagnostics',
        coverage: [
          { label: 'Cost of equity', value: ke, fmt: 'pct' },
          { label: 'WACC', value: wacc, fmt: 'pct' },
          { label: 'Terminal value % of EV', value: tvShare, fmt: 'pct' },
          { label: 'Implied perpetual growth (exit)', value: impliedG, fmt: 'pct' },
        ],
        valuationTitle: 'DCF valuation and football field',
      },
    };
  },
};
