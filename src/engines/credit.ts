import type { EngineDef, FieldDef } from '../types/models';
import { K, KP, R, around, fromCol, sensGrid } from './common';
import { mx, pc } from '../utils/format';

const fields: FieldDef[] = [
  { key: 'rev0', label: 'Opening revenue (LTM)', group: 'Operations', fmt: 'cur', def: 1000, entity: 'revenue' },
  { key: 'growth', label: 'Revenue growth', group: 'Operations', fmt: 'pct', def: 0.05, entity: 'growth', sc: { bear: -0.04, bull: 0.02, mode: 'add' } },
  { key: 'margin', label: 'EBITDA margin', group: 'Operations', fmt: 'pct', def: 0.2, entity: 'ebitdaMargin', sc: { bear: -0.04, bull: 0.01, mode: 'add' } },
  { key: 'daPct', label: 'Depreciation and amortisation (% of revenue)', group: 'Operations', fmt: 'pct', def: 0.04, entity: 'daPct' },
  { key: 'capexPct', label: 'Capex (% of revenue)', group: 'Operations', fmt: 'pct', def: 0.05, entity: 'capexPct' },
  { key: 'nwcPct', label: 'Net working capital (% of revenue change)', group: 'Operations', fmt: 'pct', def: 0.1 },
  { key: 'taxRate', label: 'Tax rate', group: 'Operations', fmt: 'pct', def: 0.25, entity: 'taxRate' },
  { key: 'cash0', label: 'Opening cash', group: 'Operations', fmt: 'cur', def: 80, entity: 'cash' },
  { key: 'minCash', label: 'Minimum cash kept', group: 'Operations', fmt: 'cur', def: 50 },
  { key: 'tla', label: 'Term loan A: opening balance', group: 'Debt', fmt: 'cur', def: 250 },
  { key: 'tlaRate', label: 'Term loan A: interest rate', group: 'Debt', fmt: 'pct', def: 0.06 },
  { key: 'tlaAmort', label: 'Term loan A: repayment per year (% of opening balance)', group: 'Debt', fmt: 'pct', def: 0.1 },
  { key: 'tlb', label: 'Term loan B: opening balance', group: 'Debt', fmt: 'cur', def: 300 },
  { key: 'tlbRate', label: 'Term loan B: interest rate', group: 'Debt', fmt: 'pct', def: 0.075 },
  { key: 'tlbAmort', label: 'Term loan B: repayment per year (% of opening balance)', group: 'Debt', fmt: 'pct', def: 0.01 },
  { key: 'sweep', label: 'Share of spare cash used to prepay Term loan B', group: 'Debt', fmt: 'pct', def: 0.5 },
  { key: 'notes', label: 'Senior notes: balance (repaid at maturity, not modelled)', group: 'Debt', fmt: 'cur', def: 200 },
  { key: 'notesRate', label: 'Senior notes: interest rate', group: 'Debt', fmt: 'pct', def: 0.085 },
  { key: 'rcf', label: 'Revolving credit facility: size', group: 'Debt', fmt: 'cur', def: 150 },
  { key: 'rcf0', label: 'Revolving credit facility: drawn at start', group: 'Debt', fmt: 'cur', def: 0 },
  { key: 'rcfRate', label: 'Revolving credit facility: interest rate', group: 'Debt', fmt: 'pct', def: 0.065 },
  { key: 'rcfFee', label: 'Revolving credit facility: fee on undrawn amount', group: 'Debt', fmt: 'pct', def: 0.005 },
  { key: 'shock', label: 'Interest rate shock (added to every rate)', group: 'Debt', fmt: 'pct', def: 0, sc: { bear: 0.015, bull: 0, mode: 'add' } },
  { key: 'maxLev', label: 'Covenant: maximum net debt / EBITDA', group: 'Covenants', fmt: 'x', def: 4 },
  { key: 'minIcr', label: 'Covenant: minimum EBITDA / interest', group: 'Covenants', fmt: 'x', def: 3 },
  { key: 'minDscr', label: 'Covenant: minimum debt service cover', group: 'Covenants', fmt: 'x', def: 1.2 },
];

export const credit: EngineDef = {
  id: 'credit',
  label: 'Debt Schedule and Covenant Tests',
  short: 'Debt and Covenants',
  description: 'Term loans, notes and a revolver with cash sweep, interest cover, debt service cover, leverage and covenant headroom each year.',
  keywords: [[/covenant|debt schedule|revolver|term loan|headroom|debt capacity|credit model|leverage test|dscr|interest cover/g, 3]],
  unit: 'm',
  fields,
  datasets: [],
  build(p, _d, ctx) {
    const n = 5;
    const cols = ['Y0', 'Y1', 'Y2', 'Y3', 'Y4', 'Y5'];
    const z = () => new Array(n + 1).fill(0);
    const t = Array.from({ length: n + 1 }, (_, i) => i);
    const rev = z(), eb = z(), da = z(), ebit = z(), iA = z(), iB = z(), iN = z(), iR = z(), fee = z(), int = z(), ebt = z(), tax = z(), ni = z(), capex = z(), dnwc = z(), cfads = z();
    const mandA = z(), mandB = z(), mand = z(), pre = z(), draw = z(), repay = z(), swp = z(), A = z(), B = z(), N = z(), Rv = z(), cash = z(), nd = z(), lev = z(), icr = z(), dscr = z(), cush = z(), gap = z(), liq = z(), br = z();
    const sh = p.shock;
    for (let i = 0; i <= n; i++) {
      rev[i] = i === 0 ? p.rev0 : rev[i - 1] * (1 + p.growth);
      eb[i] = rev[i] * p.margin;
      if (i === 0) { A[0] = p.tla; B[0] = p.tlb; N[0] = p.notes; Rv[0] = p.rcf0; cash[0] = p.cash0; }
      else {
        da[i] = rev[i] * p.daPct; ebit[i] = eb[i] - da[i];
        iA[i] = A[i - 1] * (p.tlaRate + sh); iB[i] = B[i - 1] * (p.tlbRate + sh); iN[i] = N[i - 1] * (p.notesRate + sh); iR[i] = Rv[i - 1] * (p.rcfRate + sh); fee[i] = (p.rcf - Rv[i - 1]) * p.rcfFee;
        int[i] = iA[i] + iB[i] + iN[i] + iR[i] + fee[i];
        ebt[i] = ebit[i] - int[i]; tax[i] = Math.max(0, ebt[i]) * p.taxRate; ni[i] = ebt[i] - tax[i];
        capex[i] = rev[i] * p.capexPct; dnwc[i] = p.nwcPct * (rev[i] - rev[i - 1]);
        cfads[i] = eb[i] - tax[i] - capex[i] - dnwc[i];
        mandA[i] = Math.min(A[i - 1], p.tla * p.tlaAmort); mandB[i] = Math.min(B[i - 1], p.tlb * p.tlbAmort); mand[i] = mandA[i] + mandB[i];
        pre[i] = cash[i - 1] + cfads[i] - int[i] - mand[i] - p.minCash;
        draw[i] = Math.min(p.rcf - Rv[i - 1], Math.max(0, -pre[i]));
        repay[i] = Math.min(Rv[i - 1], Math.max(0, pre[i]));
        swp[i] = Math.min(B[i - 1] - mandB[i], p.sweep * Math.max(0, pre[i] - repay[i]));
        A[i] = A[i - 1] - mandA[i]; B[i] = B[i - 1] - mandB[i] - swp[i]; N[i] = N[i - 1]; Rv[i] = Rv[i - 1] + draw[i] - repay[i];
        cash[i] = cash[i - 1] + cfads[i] - int[i] - mand[i] + draw[i] - repay[i] - swp[i];
        gap[i] = Math.max(0, p.minCash - cash[i]);
        icr[i] = eb[i] / int[i]; dscr[i] = cfads[i] / (int[i] + mand[i]);
      }
      nd[i] = A[i] + B[i] + N[i] + Rv[i] - cash[i];
      lev[i] = nd[i] / eb[i];
      cush[i] = 1 - nd[i] / (p.maxLev * eb[i]);
      liq[i] = cash[i] + p.rcf - Rv[i];
      br[i] = i === 0 ? (lev[i] > p.maxLev ? 1 : 0) : (lev[i] > p.maxLev ? 1 : 0) + (icr[i] < p.minIcr ? 1 : 0) + (dscr[i] < p.minDscr ? 1 : 0);
    }
    const yrs = t.slice(1);
    const minIcr = Math.min(...icr.slice(1)), minDscr = Math.min(...dscr.slice(1)), peakLev = Math.max(...lev), minCush = Math.min(...cush), breaches = br.reduce((s, x) => s + x, 0), minLiq = Math.min(...liq);
    const run = (over: Record<string, number>) => credit.build({ ...p, ...over }, _d, { ...ctx, noSens: true });
    const levOf = (over: Record<string, number>) => run(over).valuation.find((k) => k.id === 'peakLev')!.value;
    const sens = ctx.noSens ? undefined : sensGrid({
      title: 'Peak net debt / EBITDA: EBITDA margin vs interest rate shock', rowLabel: 'EBITDA margin', colLabel: 'Rate shock', rowVals: around(p.margin, 0.03), colVals: [-0.01, 0, 0.01, 0.02, 0.03],
      rowFmt: 'pct', colFmt: 'pct', fmt: 'x', baseRow: 2, baseCol: 1, eval: (r, c) => levOf({ margin: r, shock: c }),
    });
    const w1 = (f: string) => fromCol(1, f);
    const schedules = [
      { id: 'ops', title: 'Operations and Cash Flow Available for Debt Service', columns: cols, rows: [
        R('t', 'Year index', t, 'int'),
        R('rev', 'Revenue', rev, 'cur', { bold: true, f: (c) => (c === 0 ? '{p.rev0}' : '{rev[-1]}*(1+{p.growth})') }),
        R('eb', 'EBITDA', eb, 'cur', { bold: true, f: '{rev}*{p.margin}' }),
        R('da', 'Depreciation and amortisation', da, 'cur', { f: w1('{rev}*{p.daPct}') }),
        R('ebit', 'Operating profit (EBIT)', ebit, 'cur', { f: w1('{eb}-{da}') }),
        R('int', 'Total interest and fees', int, 'cur', { f: w1('{iA}+{iB}+{iN}+{iR}+{fee}') }),
        R('ebt', 'Profit before tax', ebt, 'cur', { f: w1('{ebit}-{int}') }),
        R('tax', 'Tax', tax, 'cur', { f: w1('MAX(0,{ebt})*{p.taxRate}') }),
        R('ni', 'Net income', ni, 'cur', { bold: true, f: w1('{ebt}-{tax}') }),
        R('capex', 'Capex', capex, 'cur', { f: w1('{rev}*{p.capexPct}') }),
        R('dnwc', 'Increase in net working capital', dnwc, 'cur', { f: w1('{p.nwcPct}*({rev}-{rev[-1]})') }),
        R('cfads', 'Cash flow available for debt service', cfads, 'cur', { bold: true, f: w1('{eb}-{tax}-{capex}-{dnwc}') }),
      ] },
      { id: 'debt', title: 'Debt Schedule (interest on opening balances)', columns: cols, rows: [
        R('iA', 'Term loan A interest', iA, 'cur', { f: w1('{A[-1]}*({p.tlaRate}+{p.shock})') }),
        R('iB', 'Term loan B interest', iB, 'cur', { f: w1('{B[-1]}*({p.tlbRate}+{p.shock})') }),
        R('iN', 'Senior notes interest', iN, 'cur', { f: w1('{N[-1]}*({p.notesRate}+{p.shock})') }),
        R('iR', 'Revolver interest', iR, 'cur', { f: w1('{Rv[-1]}*({p.rcfRate}+{p.shock})') }),
        R('fee', 'Fee on undrawn revolver', fee, 'cur', { f: w1('({p.rcf}-{Rv[-1]})*{p.rcfFee}') }),
        R('mandA', 'Term loan A repayment', mandA, 'cur', { f: w1('MIN({A[-1]},{p.tla}*{p.tlaAmort})') }),
        R('mandB', 'Term loan B repayment', mandB, 'cur', { f: w1('MIN({B[-1]},{p.tlb}*{p.tlbAmort})') }),
        R('mand', 'Scheduled repayments', mand, 'cur', { f: w1('{mandA}+{mandB}') }),
        R('pre', 'Cash above the minimum, before revolver and sweep', pre, 'cur', { f: w1('{cash[-1]}+{cfads}-{int}-{mand}-{p.minCash}') }),
        R('draw', 'Revolver drawn', draw, 'cur', { f: w1('MIN({p.rcf}-{Rv[-1]},MAX(0,-{pre}))') }),
        R('repay', 'Revolver repaid', repay, 'cur', { f: w1('MIN({Rv[-1]},MAX(0,{pre}))') }),
        R('swp', 'Prepayment of Term loan B from spare cash', swp, 'cur', { f: w1('MIN({B[-1]}-{mandB},{p.sweep}*MAX(0,{pre}-{repay}))') }),
        R('A', 'Term loan A balance', A, 'cur', { f: (c) => (c === 0 ? '{p.tla}' : '{A[-1]}-{mandA}') }),
        R('B', 'Term loan B balance', B, 'cur', { f: (c) => (c === 0 ? '{p.tlb}' : '{B[-1]}-{mandB}-{swp}') }),
        R('N', 'Senior notes balance', N, 'cur', { f: (c) => (c === 0 ? '{p.notes}' : '{N[-1]}') }),
        R('Rv', 'Revolver balance', Rv, 'cur', { f: (c) => (c === 0 ? '{p.rcf0}' : '{Rv[-1]}+{draw}-{repay}') }),
        R('cash', 'Cash', cash, 'cur', { bold: true, f: (c) => (c === 0 ? '{p.cash0}' : '{cash[-1]}+{cfads}-{int}-{mand}+{draw}-{repay}-{swp}') }),
        R('nd', 'Net debt', nd, 'cur', { bold: true, f: '{A}+{B}+{N}+{Rv}-{cash}' }),
        R('gap', 'Shortfall below minimum cash', gap, 'cur', { f: w1('MAX(0,{p.minCash}-{cash})') }),
        R('liq', 'Liquidity (cash plus undrawn revolver)', liq, 'cur', { f: '{cash}+{p.rcf}-{Rv}' }),
      ] },
      { id: 'cov', title: 'Covenant Tests', columns: cols, rows: [
        R('lev', 'Net debt / EBITDA', lev, 'x', { bold: true, f: '{nd}/{eb}' }),
        R('icr', 'EBITDA / interest', icr, 'x', { bold: true, f: w1('{eb}/{int}') }),
        R('dscr', 'Debt service cover', dscr, 'x', { bold: true, f: w1('{cfads}/({int}+{mand})') }),
        R('cush', 'EBITDA cushion before the leverage covenant is breached', cush, 'pct', { f: '1-{nd}/({p.maxLev}*{eb})' }),
        R('br', 'Covenant breaches in the year (count)', br, 'int', { f: (c) => (c === 0 ? 'IF({lev}>{p.maxLev},1,0)' : 'IF({lev}>{p.maxLev},1,0)+IF({icr}<{p.minIcr},1,0)+IF({dscr}<{p.minDscr},1,0)') }),
      ] },
    ];
    const valuation = [
      K('levOpen', 'Opening net debt / EBITDA', lev[0], 'x', '{lev@0}', 'Leverage'),
      K('peakLev', 'Peak net debt / EBITDA', peakLev, 'x', 'MAX({lev:*})', 'Leverage'),
      K('levEnd', 'Net debt / EBITDA in Year 5', lev[n], 'x', '{lev@5}', 'Leverage'),
      K('minIcr', 'Lowest EBITDA / interest', minIcr, 'x', 'MIN({icr:1..last})', 'Cover'),
      K('minDscr', 'Lowest debt service cover', minDscr, 'x', 'MIN({dscr:1..last})', 'Cover'),
      K('minCush', 'Lowest EBITDA cushion on the leverage covenant', minCush, 'pct', 'MIN({cush:*})', 'Headroom'),
      K('breaches', 'Covenant breaches over the plan (count)', breaches, 'int', 'SUM({br:*})', 'Headroom'),
      K('minLiq', 'Lowest liquidity', minLiq, 'cur', 'MIN({liq:*})', 'Liquidity'),
      K('maxDraw', 'Highest revolver balance', Math.max(...Rv), 'cur', 'MAX({Rv:*})', 'Liquidity'),
      K('repaid', 'Net debt repaid over five years', nd[0] - nd[n], 'cur', '{nd@0}-{nd@5}', 'Liquidity'),
      K('gapMax', 'Largest shortfall below minimum cash (must be zero)', Math.max(...gap), 'cur', 'MAX({gap:*})', 'Integrity'),
    ];
    const cur = ctx.currency;
    return {
      kpis: [
        KP('Opening net debt / EBITDA', lev[0], 'x', '{kv.levOpen}', `covenant ${mx(p.maxLev)}`),
        KP('Peak net debt / EBITDA', peakLev, 'x', '{kv.peakLev}'),
        KP('Lowest EBITDA / interest', minIcr, 'x', '{kv.minIcr}', `covenant ${mx(p.minIcr)}`),
        KP('Lowest debt service cover', minDscr, 'x', '{kv.minDscr}', `covenant ${mx(p.minDscr)}`),
        KP('Lowest EBITDA cushion', minCush, 'pct', '{kv.minCush}', 'on the leverage covenant'),
        KP('Covenant breaches (count)', breaches, 'int', '{kv.breaches}', breaches ? 'review needed' : 'none in the plan'),
      ],
      schedules, valuation, sens,
      charts: [
        { id: 'lev', title: 'Net debt / EBITDA against the covenant', kind: 'line', categories: cols, fmt: 'x', series: [{ name: 'Net debt / EBITDA', values: lev }, { name: 'Covenant limit', values: new Array(n + 1).fill(p.maxLev) }] },
        { id: 'debt', title: 'Debt by instrument', kind: 'stacked', categories: cols, fmt: 'cur', series: [{ name: 'Term loan A', values: A }, { name: 'Term loan B', values: B }, { name: 'Senior notes', values: N }, { name: 'Revolver', values: Rv }] },
        { id: 'cover', title: 'Interest cover and debt service cover', kind: 'line', categories: yrs.map((y) => `Y${y}`), fmt: 'x', series: [{ name: 'EBITDA / interest', values: icr.slice(1) }, { name: 'Debt service cover', values: dscr.slice(1) }, { name: 'Minimum interest cover', values: new Array(n).fill(p.minIcr) }] },
      ],
      commentary: {
        headline: breaches ? `The plan breaches a covenant ${breaches} time${breaches > 1 ? 's' : ''}, with peak leverage of ${mx(peakLev)}` : `All three covenants hold through Year 5, with peak leverage of ${mx(peakLev)} against ${mx(p.maxLev)}`,
        situation: `Opening net debt is ${mx(lev[0])} EBITDA across two term loans, senior notes and a ${money0(p.rcf, cur)} revolver.`,
        complication: `The tightest point is an EBITDA cushion of ${pc(minCush)} on leverage, interest cover of ${mx(minIcr)} and debt service cover of ${mx(minDscr)}.`,
        resolution: `Net debt falls by ${money0(nd[0] - nd[n], cur)} over five years, ending at ${mx(lev[n])} EBITDA.`,
        recommendations: [
          { title: 'Hold headroom of at least 15%', detail: `The lowest EBITDA cushion is ${pc(minCush)}. Agree covenant levels with lenders that leave room for the Bear case.` },
          { title: 'Test rates', detail: 'Use the grid of margin and rate shocks to find the combination that first breaches the covenant.' },
          { title: 'Plan the notes maturity', detail: 'The notes are treated as outstanding to Year 5. Check the maturity date and refinancing plan.' },
        ],
        risks: [
          { risk: 'EBITDA falls faster than planned', mitigant: 'Agree an equity cure right and keep revolver capacity undrawn.' },
          { risk: 'Rates rise on floating debt', mitigant: 'Hedge part of the term loans and re-run with the rate shock.' },
          { risk: 'Covenant definitions differ from this model', mitigant: 'Read the facility agreement: its EBITDA and debt definitions control.' },
        ],
      },
      deck: {
        projTitle: 'Leverage, cover and covenant tests',
        projTable: { columns: cols, rows: [
          { label: 'EBITDA', values: eb, fmt: 'cur', bold: true }, { label: 'Net debt / EBITDA', values: lev, fmt: 'x', bold: true },
          { label: 'EBITDA / interest', values: icr, fmt: 'x' }, { label: 'Debt service cover', values: dscr, fmt: 'x' } ] },
        cashTitle: 'Liquidity and headroom',
        coverage: [ { label: 'Lowest EBITDA cushion', value: minCush, fmt: 'pct' }, { label: 'Lowest liquidity', value: minLiq, fmt: 'cur' }, { label: 'Net debt repaid over five years', value: nd[0] - nd[n], fmt: 'cur' }, { label: 'Covenant breaches (count)', value: breaches, fmt: 'int' } ],
        valuationTitle: 'Peak leverage by margin and rate shock',
      },
    };
  },
};
const money0 = (v: number, c: string) => `${c} ${v.toFixed(0)}m`;
