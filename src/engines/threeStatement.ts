import type { EngineDef, FieldDef } from '../types/models';
import { KP, K, R, around, sensGrid, yearCols } from './common';
import { money, pc, mx } from '../utils/format';

const fields: FieldDef[] = [
  { key: 'revenue0', label: 'LTM revenue', group: 'Operating', fmt: 'cur', def: 1000, entity: 'revenue' },
  { key: 'growth', label: 'Revenue growth (p.a.)', group: 'Operating', fmt: 'pct', def: 0.12, entity: 'growth', sc: { bear: -0.05, bull: 0.03, mode: 'add' } },
  { key: 'grossMargin', label: 'Gross margin', group: 'Operating', fmt: 'pct', def: 0.42, entity: 'grossMargin', sc: { bear: -0.02, bull: 0.015, mode: 'add' } },
  { key: 'ebitdaMargin', label: 'EBITDA margin', group: 'Operating', fmt: 'pct', def: 0.22, entity: 'ebitdaMargin', sc: { bear: -0.03, bull: 0.02, mode: 'add' } },
  { key: 'daPct', label: 'D&A (% revenue)', group: 'Operating', fmt: 'pct', def: 0.04, entity: 'daPct' },
  { key: 'capexPct', label: 'Capex (% revenue)', group: 'Operating', fmt: 'pct', def: 0.06, entity: 'capexPct' },
  { key: 'taxRate', label: 'Tax rate', group: 'Operating', fmt: 'pct', def: 0.25, entity: 'taxRate' },
  { key: 'dso', label: 'Receivable days (DSO)', group: 'Working capital', fmt: 'num', def: 45, sc: { bear: 8, bull: -5, mode: 'add' } },
  { key: 'dio', label: 'Inventory days (DIO)', group: 'Working capital', fmt: 'num', def: 60, sc: { bear: 10, bull: -5, mode: 'add' } },
  { key: 'dpo', label: 'Payable days (DPO)', group: 'Working capital', fmt: 'num', def: 40 },
  { key: 'cash0', label: 'Opening cash', group: 'Balance sheet', fmt: 'cur', def: 150, entity: 'cash' },
  { key: 'ppe0', label: 'Opening net PP&E', group: 'Balance sheet', fmt: 'cur', def: 400 },
  { key: 'debt0', label: 'Opening debt', group: 'Financing', fmt: 'cur', def: 300, entity: 'debt' },
  { key: 'interestRate', label: 'Interest rate on debt', group: 'Financing', fmt: 'pct', def: 0.07, entity: 'interestRate', sc: { bear: 0.01, bull: -0.005, mode: 'add' } },
  { key: 'cashYield', label: 'Yield on cash', group: 'Financing', fmt: 'pct', def: 0.02 },
  { key: 'repay', label: 'Mandatory debt repayment p.a.', group: 'Financing', fmt: 'cur', def: 30 },
  { key: 'payout', label: 'Dividend payout (% NI)', group: 'Financing', fmt: 'pct', def: 0.2 },
];

export const threeStatement: EngineDef = {
  id: 'threeStatement',
  label: 'Three-Statement Integrated Model',
  short: '3-Statement',
  description: 'Integrated income statement, balance sheet and cash flow with PP&E, working capital and debt schedules.',
  keywords: [
    [/three[- ]?statement|3[- ]?statement|integrated (financial )?model|income statement|balance sheet|cash flow statement|p&l|pro ?forma financials?/g, 3],
    [/projection|forecast|5[- ]?year (model|plan)/g, 0.5],
  ],
  unit: 'm',
  fields,
  datasets: [],
  build(p, _d, ctx) {
    const n = 5;
    const cols = yearCols(n);
    const z = () => new Array(n + 1).fill(0);
    const [rev, cogs, gp, opex, ebitda, da, ebit, intr, ebt, tax, ni] = [z(), z(), z(), z(), z(), z(), z(), z(), z(), z(), z()];
    const [cash, ar, inv, ppe, ta, ap, debt, eq, tle, chk] = [z(), z(), z(), z(), z(), z(), z(), z(), z(), z()];
    const [dAR, dInv, dAP, cfo, capex, cfi, repay, div, cff, net, fcf] = [z(), z(), z(), z(), z(), z(), z(), z(), z(), z(), z()];
    const opexPct = p.grossMargin - p.ebitdaMargin;

    rev[0] = p.revenue0;
    for (let i = 0; i <= n; i++) {
      if (i > 0) rev[i] = rev[i - 1] * (1 + p.growth);
      cogs[i] = rev[i] * (1 - p.grossMargin);
      gp[i] = rev[i] - cogs[i];
      opex[i] = rev[i] * opexPct;
      ebitda[i] = gp[i] - opex[i];
      da[i] = rev[i] * p.daPct;
      ebit[i] = ebitda[i] - da[i];
      ar[i] = (rev[i] * p.dso) / 365;
      inv[i] = (cogs[i] * p.dio) / 365;
      ap[i] = (cogs[i] * p.dpo) / 365;
      if (i === 0) {
        cash[0] = p.cash0;
        ppe[0] = p.ppe0;
        debt[0] = p.debt0;
        ta[0] = cash[0] + ar[0] + inv[0] + ppe[0];
        eq[0] = ta[0] - ap[0] - debt[0];
      } else {
        intr[i] = debt[i - 1] * p.interestRate - cash[i - 1] * p.cashYield;
        ebt[i] = ebit[i] - intr[i];
        tax[i] = Math.max(0, ebt[i]) * p.taxRate;
        ni[i] = ebt[i] - tax[i];
        capex[i] = rev[i] * p.capexPct;
        dAR[i] = -(ar[i] - ar[i - 1]);
        dInv[i] = -(inv[i] - inv[i - 1]);
        dAP[i] = ap[i] - ap[i - 1];
        cfo[i] = ni[i] + da[i] + dAR[i] + dInv[i] + dAP[i];
        cfi[i] = -capex[i];
        repay[i] = Math.min(debt[i - 1], p.repay);
        div[i] = Math.max(0, ni[i]) * p.payout;
        cff[i] = -repay[i] - div[i];
        net[i] = cfo[i] + cfi[i] + cff[i];
        fcf[i] = cfo[i] - capex[i];
        cash[i] = cash[i - 1] + net[i];
        ppe[i] = ppe[i - 1] + capex[i] - da[i];
        debt[i] = debt[i - 1] - repay[i];
        eq[i] = eq[i - 1] + ni[i] - div[i];
        ta[i] = cash[i] + ar[i] + inv[i] + ppe[i];
      }
      tle[i] = ap[i] + debt[i] + eq[i];
      chk[i] = Math.round((ta[i] - tle[i]) * 1000) / 1000;
    }
    const mar = ebitda.map((e, i) => e / rev[i]);
    const ndebt = debt[n] - cash[n];
    const lev = ndebt / ebitda[n];
    const icr = intr[n] > 0 ? ebitda[n] / intr[n] : 0;
    const cagr = Math.pow(rev[n] / rev[0], 1 / n) - 1;
    const cumFcf = fcf.slice(1).reduce((s, x) => s + x, 0);
    const maxChk = chk.reduce((s, x) => s + Math.abs(x), 0);
    const from1 = (f: string) => (c: number) => (c >= 1 ? f : null);

    const schedules = [
      {
        id: 'is',
        title: 'Income Statement',
        columns: cols,
        rows: [
          R('rev', 'Revenue', rev, 'cur', { bold: true, f: '{rev[-1]}*(1+{p.growth})', fFrom: 1 }),
          R('cogs', 'Cost of goods sold', cogs, 'cur', { f: '{rev}*(1-{p.grossMargin})' }),
          R('gp', 'Gross profit', gp, 'cur', { bold: true, f: '{rev}-{cogs}' }),
          R('opex', 'Operating expenses', opex, 'cur', { f: '{rev}*({p.grossMargin}-{p.ebitdaMargin})' }),
          R('ebitda', 'EBITDA', ebitda, 'cur', { bold: true, f: '{gp}-{opex}' }),
          R('margin', 'EBITDA margin', mar, 'pct', { indent: true, f: '{ebitda}/{rev}' }),
          R('da', 'Depreciation & amortisation', da, 'cur', { f: '{rev}*{p.daPct}' }),
          R('ebit', 'EBIT', ebit, 'cur', { bold: true, f: '{ebitda}-{da}' }),
          R('intr', 'Net interest expense', intr, 'cur', { f: from1('{debt[-1]}*{p.interestRate}-{cash[-1]}*{p.cashYield}') }),
          R('ebt', 'Profit before tax', ebt, 'cur', { f: from1('{ebit}-{intr}') }),
          R('tax', 'Income tax', tax, 'cur', { f: from1('MAX(0,{ebt})*{p.taxRate}') }),
          R('ni', 'Net income', ni, 'cur', { bold: true, f: from1('{ebt}-{tax}') }),
        ],
      },
      {
        id: 'bs',
        title: 'Balance Sheet',
        columns: cols,
        rows: [
          R('cash', 'Cash', cash, 'cur', { f: from1('{cash[-1]}+{net}') }),
          R('ar', 'Accounts receivable', ar, 'cur', { f: '{rev}*{p.dso}/365' }),
          R('inv', 'Inventory', inv, 'cur', { f: '{cogs}*{p.dio}/365' }),
          R('ppe', 'Net PP&E', ppe, 'cur', { f: from1('{ppe[-1]}+{capex}-{da}') }),
          R('ta', 'Total assets', ta, 'cur', { bold: true, f: '{cash}+{ar}+{inv}+{ppe}' }),
          R('ap', 'Accounts payable', ap, 'cur', { f: '{cogs}*{p.dpo}/365' }),
          R('debt', 'Debt', debt, 'cur', { f: from1('{debt[-1]}-{repay}') }),
          R('eq', "Shareholders' equity", eq, 'cur', { f: (c) => (c === 0 ? '{ta}-{ap}-{debt}' : '{eq[-1]}+{ni}-{div}') }),
          R('tle', 'Total liabilities & equity', tle, 'cur', { bold: true, f: '{ap}+{debt}+{eq}' }),
          R('chk', 'Balance check (Assets - L&E = 0)', chk, 'num2', { f: 'ROUND({ta}-{tle},3)' }),
        ],
      },
      {
        id: 'cfs',
        title: 'Cash Flow Statement',
        columns: cols,
        rows: [
          R('cf_ni', 'Net income', ni, 'cur', { f: from1('{ni}') }),
          R('cf_da', 'D&A', da.map((x, i) => (i ? x : 0)), 'cur', { f: from1('{da}') }),
          R('dAR', '(Increase) / decrease in receivables', dAR, 'cur', { f: from1('-({ar}-{ar[-1]})') }),
          R('dInv', '(Increase) / decrease in inventory', dInv, 'cur', { f: from1('-({inv}-{inv[-1]})') }),
          R('dAP', 'Increase / (decrease) in payables', dAP, 'cur', { f: from1('{ap}-{ap[-1]}') }),
          R('cfo', 'Cash flow from operations', cfo, 'cur', { bold: true, f: from1('{cf_ni}+{cf_da}+{dAR}+{dInv}+{dAP}') }),
          R('capex', 'Capital expenditure', capex, 'cur', { f: from1('{rev}*{p.capexPct}') }),
          R('cfi', 'Cash flow from investing', cfi, 'cur', { bold: true, f: from1('-{capex}') }),
          R('repay', 'Debt repayment', repay, 'cur', { f: from1('MIN({debt[-1]},{p.repay})') }),
          R('div', 'Dividends', div, 'cur', { f: from1('MAX(0,{ni})*{p.payout}') }),
          R('cff', 'Cash flow from financing', cff, 'cur', { bold: true, f: from1('-{repay}-{div}') }),
          R('net', 'Net change in cash', net, 'cur', { bold: true, f: from1('{cfo}+{cfi}+{cff}') }),
          R('fcf', 'Free cash flow (CFO - capex)', fcf, 'cur', { f: from1('{cfo}-{capex}') }),
        ],
      },
    ];

    const valuation = [
      K('ndebt', 'Net debt (Y5)', ndebt, 'cur', '{debt@last}-{cash@last}', 'Credit'),
      K('lev', 'Net debt / EBITDA (Y5)', lev, 'x', '{kv.ndebt}/{ebitda@last}', 'Credit'),
      K('icr', 'Interest cover (EBITDA / net interest, Y5)', icr, 'x', 'IF({intr@last}>0,{ebitda@last}/{intr@last},0)', 'Credit'),
      K('cagr', 'Revenue CAGR (Y0-Y5)', cagr, 'pct', '({rev@last}/{rev@first})^(1/5)-1', 'Growth'),
      K('ebitdaY5', 'EBITDA (Y5)', ebitda[n], 'cur', '{ebitda@last}', 'Growth'),
      K('cumfcf', 'Cumulative free cash flow (Y1-Y5)', cumFcf, 'cur', 'SUM({fcf:1..last})', 'Cash'),
      K('maxchk', 'Sum of absolute balance-check differences', maxChk, 'num2', 'SUMPRODUCT(ABS({chk:*}))', 'Integrity'),
    ];

    const sens = ctx.noSens
      ? undefined
      : sensGrid({
          title: 'Year-5 net income: revenue growth vs EBITDA margin',
          rowLabel: 'Revenue growth',
          colLabel: 'EBITDA margin',
          rowVals: around(p.growth, 0.03),
          colVals: around(p.ebitdaMargin, 0.02),
          rowFmt: 'pct',
          colFmt: 'pct',
          fmt: 'cur',
          eval: (g, m) => (threeStatement.build({ ...p, growth: g, ebitdaMargin: m }, _d, { ...ctx, noSens: true }).valuation.find((k) => k.id === 'ni5')?.value ?? 0),
        });
    valuation.push(K('ni5', 'Net income (Y5)', ni[n], 'cur', '{ni@last}', 'Growth'));

    const cur = ctx.currency;
    return {
      kpis: [
        KP('Revenue (Y5)', rev[n], 'cur', '{rev@last}', `CAGR ${pc(cagr)}`),
        KP('EBITDA (Y5)', ebitda[n], 'cur', '{ebitda@last}', `margin ${pc(mar[n])}`),
        KP('Net income (Y5)', ni[n], 'cur', '{ni@last}'),
        KP('Cumulative FCF', cumFcf, 'cur', '{kv.cumfcf}', 'Y1-Y5'),
        KP('Ending cash (Y5)', cash[n], 'cur', '{cash@last}'),
        KP('Net debt / EBITDA', lev, 'x', '{kv.lev}', 'Y5'),
      ],
      schedules,
      valuation,
      sens,
      charts: [
        {
          id: 'proj', title: 'Revenue and EBITDA margin', kind: 'combo', categories: cols, fmt: 'cur', secondaryFmt: 'pct',
          series: [
            { name: 'Revenue', values: rev, type: 'bar' },
            { name: 'EBITDA', values: ebitda, type: 'bar' },
            { name: 'EBITDA margin', values: mar, type: 'line', secondary: true },
          ],
        },
        {
          id: 'cash', title: 'Cash flow build', kind: 'bar', categories: cols.slice(1), fmt: 'cur',
          series: [
            { name: 'Operating CF', values: cfo.slice(1) },
            { name: 'Investing CF', values: cfi.slice(1) },
            { name: 'Financing CF', values: cff.slice(1) },
            { name: 'Net change', values: net.slice(1) },
          ],
        },
        {
          id: 'debt', title: 'Cash vs debt', kind: 'line', categories: cols, fmt: 'cur',
          series: [{ name: 'Cash', values: cash }, { name: 'Debt', values: debt }],
        },
      ],
      commentary: {
        headline: `Revenue compounds at ${pc(cagr)} to ${money(rev[n], cur)} with ${pc(mar[n])} EBITDA margin and self-funded deleveraging`,
        situation: `The business generates ${money(p.revenue0, cur)} of LTM revenue at a ${pc(p.ebitdaMargin)} EBITDA margin, carrying ${money(p.debt0, cur)} of debt against ${money(p.cash0, cur)} of cash.`,
        complication: `Growth of ${pc(p.growth)} p.a. absorbs working capital and ${pc(p.capexPct)} of revenue in capex, so free cash flow depends on holding margins and receivable days at ${p.dso.toFixed(0)}.`,
        resolution: `The integrated model balances in every period (check = ${maxChk.toFixed(3)}), generates ${money(cumFcf, cur)} of cumulative free cash flow and takes net debt / EBITDA to ${mx(lev)}.`,
        recommendations: [
          { title: 'Lock in the margin plan', detail: `Each 1pt of EBITDA margin is worth about ${money(rev[n] * 0.01, cur)} of Year-5 EBITDA.` },
          { title: 'Release working capital', detail: `Cutting DSO by 5 days frees about ${money((rev[n] * 5) / 365, cur)} of cash by Year 5.` },
          { title: 'Set a capital allocation rule', detail: `Agree a leverage ceiling and payout policy now; the base case reaches ${mx(lev)} net leverage.` },
        ],
        risks: [
          { risk: 'Growth undershoot versus plan', mitigant: 'Stage capex against booked revenue and review quarterly.' },
          { risk: 'Margin compression from input costs', mitigant: 'Pricing clauses and supplier hedging for the largest cost lines.' },
          { risk: 'Working-capital drift', mitigant: 'Weekly DSO/DIO dashboard with collection owners.' },
        ],
      },
      deck: {
        projTitle: 'Revenue, EBITDA and margin trajectory',
        projTable: {
          columns: cols,
          rows: [
            { label: 'Revenue', values: rev, fmt: 'cur', bold: true },
            { label: 'EBITDA', values: ebitda, fmt: 'cur' },
            { label: 'EBITDA margin', values: mar, fmt: 'pct' },
            { label: 'Net income', values: ni, fmt: 'cur' },
            { label: 'Free cash flow', values: fcf, fmt: 'cur' },
          ],
        },
        cashTitle: 'Cash generation and balance sheet capacity',
        coverage: [
          { label: 'Net debt / EBITDA (Y5)', value: lev, fmt: 'x' },
          { label: 'Interest cover (Y5)', value: icr, fmt: 'x' },
          { label: 'Cumulative FCF', value: cumFcf, fmt: 'cur' },
          { label: 'Ending cash', value: cash[n], fmt: 'cur' },
        ],
        valuationTitle: 'Returns and credit profile',
      },
    };
  },
};
