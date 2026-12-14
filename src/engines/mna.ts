import type { EngineDef, FieldDef } from '../types/models';
import { K, KP, R, around, fromCol, npv, sensGrid } from './common';
import { money, mx, pc } from '../utils/format';

const fields: FieldDef[] = [
  { key: 'tgtRev', label: 'Target LTM revenue', group: 'Target', fmt: 'cur', def: 800, entity: 'revenue' },
  { key: 'tgtMargin', label: 'Target EBITDA margin', group: 'Target', fmt: 'pct', def: 0.15, entity: 'ebitdaMargin', sc: { bear: -0.02, bull: 0.01, mode: 'add' } },
  { key: 'tgtGrowth', label: 'Target revenue growth', group: 'Target', fmt: 'pct', def: 0.05, entity: 'growth', sc: { bear: -0.03, bull: 0.015, mode: 'add' } },
  { key: 'tgtDa', label: 'Target depreciation and amortisation (% of revenue)', group: 'Target', fmt: 'pct', def: 0.04, entity: 'daPct' },
  { key: 'tgtCapex', label: 'Target capex (% of revenue)', group: 'Target', fmt: 'pct', def: 0.05, entity: 'capexPct' },
  { key: 'tgtNwc', label: 'Target net working capital (% of revenue change)', group: 'Target', fmt: 'pct', def: 0.1 },
  { key: 'tgtNetDebt', label: 'Target net debt (refinanced at close)', group: 'Target', fmt: 'cur', def: 150, entity: 'netDebt' },
  { key: 'tgtBook', label: 'Target book net assets', group: 'Target', fmt: 'cur', def: 400 },
  { key: 'entryMult', label: 'Entry EV / EBITDA multiple', group: 'Price', fmt: 'x', def: 10, entity: 'entryMultiple' },
  { key: 'earnAmt', label: 'Earn-out if targets are met', group: 'Price', fmt: 'cur', def: 30 },
  { key: 'earnProb', label: 'Probability the earn-out is paid', group: 'Price', fmt: 'pct', def: 0.5 },
  { key: 'earnDisc', label: 'Discount rate for the earn-out (paid in Year 3)', group: 'Price', fmt: 'pct', def: 0.1 },
  { key: 'advFee', label: 'Advisory and legal fees (% of enterprise value)', group: 'Fees', fmt: 'pct', def: 0.015 },
  { key: 'finFee', label: 'Financing fees (% of new debt)', group: 'Fees', fmt: 'pct', def: 0.02 },
  { key: 'debtMult', label: 'New acquisition debt (x target EBITDA)', group: 'Financing', fmt: 'x', def: 4, entity: 'debtMultiple' },
  { key: 'debtRate', label: 'Interest rate on new debt', group: 'Financing', fmt: 'pct', def: 0.07, entity: 'interestRate' },
  { key: 'amortPct', label: 'Mandatory repayment (% of new debt per year)', group: 'Financing', fmt: 'pct', def: 0.05 },
  { key: 'cashUsed', label: 'Acquirer balance-sheet cash used', group: 'Financing', fmt: 'cur', def: 50 },
  { key: 'taxRate', label: 'Tax rate', group: 'Financing', fmt: 'pct', def: 0.25, entity: 'taxRate' },
  { key: 'intPct', label: 'Excess price allocated to identifiable intangibles', group: 'Purchase accounting', fmt: 'pct', def: 0.35 },
  { key: 'intLife', label: 'Intangible useful life (years)', group: 'Purchase accounting', fmt: 'int', def: 10 },
  { key: 'stepUp', label: 'Property, plant and equipment fair-value step-up', group: 'Purchase accounting', fmt: 'cur', def: 40 },
  { key: 'stepLife', label: 'Step-up useful life (years)', group: 'Purchase accounting', fmt: 'int', def: 8 },
  { key: 'costSyn', label: 'Run-rate cost synergies (pre-tax)', group: 'Synergies', fmt: 'cur', def: 25, entity: 'synergies', sc: { bear: -0.4, bull: 0.25, mode: 'mul' } },
  { key: 'revSyn', label: 'Run-rate revenue synergies', group: 'Synergies', fmt: 'cur', def: 40, sc: { bear: -0.6, bull: 0.25, mode: 'mul' } },
  { key: 'revSynMargin', label: 'EBITDA margin on revenue synergies', group: 'Synergies', fmt: 'pct', def: 0.3 },
  { key: 'phase1', label: 'Synergy phasing Y1', group: 'Synergies', fmt: 'pct', def: 0.2 },
  { key: 'phase2', label: 'Synergy phasing Y2', group: 'Synergies', fmt: 'pct', def: 0.5 },
  { key: 'phase3', label: 'Synergy phasing Y3', group: 'Synergies', fmt: 'pct', def: 0.8 },
  { key: 'phase4', label: 'Synergy phasing Y4', group: 'Synergies', fmt: 'pct', def: 1 },
  { key: 'phase5', label: 'Synergy phasing Y5', group: 'Synergies', fmt: 'pct', def: 1 },
  { key: 'integ1', label: 'Integration costs Y1 (pre-tax)', group: 'Synergies', fmt: 'cur', def: 20 },
  { key: 'integ2', label: 'Integration costs Y2 (pre-tax)', group: 'Synergies', fmt: 'cur', def: 10 },
  { key: 'acqRev', label: 'Acquirer LTM revenue', group: 'Acquirer', fmt: 'cur', def: 2000 },
  { key: 'acqEbitda', label: 'Acquirer LTM EBITDA', group: 'Acquirer', fmt: 'cur', def: 300 },
  { key: 'acqGrowth', label: 'Acquirer EBITDA growth', group: 'Acquirer', fmt: 'pct', def: 0.04 },
  { key: 'acqNetDebt', label: 'Acquirer net debt before the deal', group: 'Acquirer', fmt: 'cur', def: 600 },
  { key: 'wacc', label: 'Acquirer cost of capital (hurdle for deal return)', group: 'Acquirer', fmt: 'pct', def: 0.09, entity: 'wacc' },
];

export const mna: EngineDef = {
  id: 'mna',
  label: 'M&A Deal Model',
  short: 'M&A Deal',
  description: 'Sources and uses, purchase price allocation and goodwill, earn-out, phased synergies, debt paydown, deal return and combined leverage.',
  keywords: [[/m&a|merger|acquisition|takeover|purchase price allocation|goodwill|sources and uses|earn-?out|synerg/g, 2]],
  unit: 'm',
  fields,
  datasets: [],
  build(p, _d, ctx) {
    const n = 5;
    const cols = ['Close', 'Y1', 'Y2', 'Y3', 'Y4', 'Y5'];
    const z = () => new Array(n + 1).fill(0);
    // ---- sources and uses
    const ebitda0 = p.tgtRev * p.tgtMargin;
    const ev = ebitda0 * p.entryMult;
    const eqPrice = ev - p.tgtNetDebt;
    const advFees = ev * p.advFee;
    const newDebt = p.debtMult * ebitda0;
    const finFees = newDebt * p.finFee;
    const uses = eqPrice + p.tgtNetDebt + advFees + finFees;
    const equityIssued = Math.max(0, uses - newDebt - p.cashUsed);
    const sources = newDebt + p.cashUsed + equityIssued;
    const chk = equityIssued > 0 ? sources - uses : 0;
    // ---- purchase accounting
    const earnExp = p.earnAmt * p.earnProb;
    const earnPV = earnExp / Math.pow(1 + p.earnDisc, 3);
    const consid = eqPrice + earnPV;
    const excess = Math.max(0, consid - p.tgtBook);
    const intang = excess * p.intPct;
    const dtl = p.taxRate * (intang + p.stepUp);
    const netIdent = p.tgtBook + intang + p.stepUp - dtl;
    const goodwill = consid - netIdent;
    const amortInt = intang / p.intLife;
    const depStep = p.stepUp / p.stepLife;
    const invested = ev + advFees + finFees + earnPV;
    // ---- projections
    const t = Array.from({ length: n + 1 }, (_, i) => i);
    const tRev = z(), tEb = z(), phase = z(), costS = z(), revS = z(), integ = z(), ebAdj = z(), ebRep = z(), da = z(), ebit = z(), intr = z(), ebt = z(), tax = z(), ni = z();
    const nopat = z(), capex = z(), dnwc = z(), amort = z(), earn = z(), fcfPre = z(), cashAfter = z(), debt = z(), cum = z(), acqEb = z(), combEb = z(), combND = z(), lev = z(), roic = z(), dscr = z(), synAT = z();
    const phs = [0, p.phase1, p.phase2, p.phase3, p.phase4, p.phase5];
    const ints = [0, p.integ1, p.integ2, 0, 0, 0];
    for (let i = 0; i <= n; i++) {
      tRev[i] = i === 0 ? p.tgtRev : tRev[i - 1] * (1 + p.tgtGrowth);
      tEb[i] = tRev[i] * p.tgtMargin;
      phase[i] = phs[i]; costS[i] = p.costSyn * phase[i]; revS[i] = p.revSyn * phase[i] * p.revSynMargin; integ[i] = ints[i];
      ebAdj[i] = tEb[i] + costS[i] + revS[i];
      ebRep[i] = ebAdj[i] - integ[i];
      acqEb[i] = i === 0 ? p.acqEbitda : acqEb[i - 1] * (1 + p.acqGrowth);
      combEb[i] = acqEb[i] + ebAdj[i];
      if (i === 0) { debt[i] = newDebt; combND[i] = p.acqNetDebt + p.cashUsed + newDebt; lev[i] = combND[i] / combEb[i]; continue; }
      da[i] = tRev[i] * p.tgtDa + amortInt + depStep;
      ebit[i] = ebRep[i] - da[i];
      intr[i] = debt[i - 1] * p.debtRate;
      ebt[i] = ebit[i] - intr[i];
      tax[i] = Math.max(0, ebt[i]) * p.taxRate;
      ni[i] = ebt[i] - tax[i];
      nopat[i] = ebit[i] * (1 - p.taxRate);
      capex[i] = tRev[i] * p.tgtCapex;
      dnwc[i] = p.tgtNwc * (tRev[i] - tRev[i - 1]);
      amort[i] = Math.min(debt[i - 1], newDebt * p.amortPct);
      earn[i] = i === 3 ? earnExp : 0;
      fcfPre[i] = ni[i] + da[i] - capex[i] - dnwc[i];
      cashAfter[i] = fcfPre[i] - amort[i] - earn[i];
      debt[i] = debt[i - 1] - amort[i];
      cum[i] = cum[i - 1] + cashAfter[i];
      combND[i] = p.acqNetDebt + p.cashUsed + debt[i] - cum[i];
      lev[i] = combND[i] / combEb[i];
      roic[i] = nopat[i] / invested;
      dscr[i] = (ebRep[i] - tax[i] - capex[i] - dnwc[i]) / (intr[i] + amort[i]);
      synAT[i] = (costS[i] + revS[i] - integ[i]) * (1 - p.taxRate);
    }
    const synPV = npv(p.wacc, synAT.slice(1));
    const roic3 = roic[3];
    const peakLev = Math.max(...lev);
    const shareRev = p.tgtRev / (p.acqRev + p.tgtRev);
    const shareEb = ebitda0 / (p.acqEbitda + ebitda0);
    const run = (over: Record<string, number>) => mna.build({ ...p, ...over }, _d, { ...ctx, noSens: true });
    const roicOf = (over: Record<string, number>) => run(over).valuation.find((k) => k.id === 'roic3')!.value;
    const sens = ctx.noSens ? undefined : sensGrid({
      title: 'Year-3 return on invested capital: entry multiple vs run-rate cost synergies',
      rowLabel: 'Entry EV / EBITDA', colLabel: 'Run-rate cost synergies', rowVals: around(p.entryMult, 1), colVals: [0, p.costSyn * 0.5, p.costSyn, p.costSyn * 1.5, p.costSyn * 2],
      rowFmt: 'x', colFmt: 'cur', fmt: 'pct', baseRow: 2, baseCol: 2, eval: (r, c) => roicOf({ entryMult: r, costSyn: c }),
    });
    const w1 = (f: string) => fromCol(1, f);
    const schedules = [
      { id: 'ops', title: 'Target Plus Synergies', columns: cols, rows: [
        R('t', 'Year index', t, 'int'),
        R('tRev', 'Target revenue', tRev, 'cur', { bold: true, f: w1('{tRev[-1]}*(1+{p.tgtGrowth})') }),
        R('tEb', 'Target EBITDA', tEb, 'cur', { f: '{tRev}*{p.tgtMargin}' }),
        R('phase', 'Synergy phasing', phase, 'pct', { f: (c) => (c >= 1 ? `{p.phase${c}}` : null) }),
        R('costS', 'Cost synergies (pre-tax)', costS, 'cur', { f: '{p.costSyn}*{phase}' }),
        R('revS', 'EBITDA from revenue synergies', revS, 'cur', { f: '{p.revSyn}*{phase}*{p.revSynMargin}' }),
        R('ebAdj', 'EBITDA including synergies', ebAdj, 'cur', { bold: true, f: '{tEb}+{costS}+{revS}' }),
        R('integ', 'One-off integration costs', integ, 'cur', { f: (c) => (c === 1 ? '{p.integ1}' : c === 2 ? '{p.integ2}' : null) }),
        R('ebRep', 'EBITDA after integration costs', ebRep, 'cur', { f: '{ebAdj}-{integ}' }),
        R('da', 'Depreciation and amortisation (incl. purchase accounting)', da, 'cur', { f: w1('{tRev}*{p.tgtDa}+{kv.amortInt}+{kv.depStep}') }),
        R('ebit', 'Operating profit (EBIT)', ebit, 'cur', { f: w1('{ebRep}-{da}') }),
        R('intr', 'Interest on new debt', intr, 'cur', { f: w1('{debt[-1]}*{p.debtRate}') }),
        R('ebt', 'Profit before tax', ebt, 'cur', { f: w1('{ebit}-{intr}') }),
        R('tax', 'Tax', tax, 'cur', { f: w1('MAX(0,{ebt})*{p.taxRate}') }),
        R('ni', 'Net income from the deal', ni, 'cur', { bold: true, f: w1('{ebt}-{tax}') }),
        R('nopat', 'Operating profit after tax (NOPAT)', nopat, 'cur', { f: w1('{ebit}*(1-{p.taxRate})') }),
        R('synAT', 'After-tax net synergies', synAT, 'cur', { f: w1('({costS}+{revS}-{integ})*(1-{p.taxRate})') }),
      ] },
      { id: 'cash', title: 'Cash Flow, Debt Paydown and Combined Leverage', columns: cols, rows: [
        R('capex', 'Capex', capex, 'cur', { f: w1('{tRev}*{p.tgtCapex}') }),
        R('dnwc', 'Increase in net working capital', dnwc, 'cur', { f: w1('{p.tgtNwc}*({tRev}-{tRev[-1]})') }),
        R('fcfPre', 'Cash flow before debt repayment and earn-out', fcfPre, 'cur', { bold: true, f: w1('{ni}+{da}-{capex}-{dnwc}') }),
        R('amort', 'Mandatory debt repayment', amort, 'cur', { f: w1('MIN({debt[-1]},{kv.newDebt}*{p.amortPct})') }),
        R('earn', 'Expected earn-out payment', earn, 'cur', { f: w1('IF({t}=3,{kv.earnExp},0)') }),
        R('cashAfter', 'Cash flow after debt service and earn-out', cashAfter, 'cur', { bold: true, f: w1('{fcfPre}-{amort}-{earn}') }),
        R('debt', 'New acquisition debt balance', debt, 'cur', { bold: true, f: (c) => (c === 0 ? '{kv.newDebt}' : '{debt[-1]}-{amort}') }),
        R('cum', 'Cumulative cash after debt service', cum, 'cur', { f: w1('{cum[-1]}+{cashAfter}') }),
        R('acqEb', 'Acquirer standalone EBITDA', acqEb, 'cur', { f: (c) => (c === 0 ? '{p.acqEbitda}' : '{acqEb[-1]}*(1+{p.acqGrowth})') }),
        R('combEb', 'Combined EBITDA (before one-off costs)', combEb, 'cur', { bold: true, f: '{acqEb}+{ebAdj}' }),
        R('combND', 'Combined net debt', combND, 'cur', { f: (c) => (c === 0 ? '{p.acqNetDebt}+{p.cashUsed}+{kv.newDebt}' : '{p.acqNetDebt}+{p.cashUsed}+{debt}-{cum}') }),
        R('lev', 'Combined net debt / EBITDA', lev, 'x', { bold: true, f: '{combND}/{combEb}' }),
        R('dscr', 'Debt service cover (cash flow before debt service / interest plus repayment)', dscr, 'x', { f: w1('({ebRep}-{tax}-{capex}-{dnwc})/({intr}+{amort})') }),
        R('roic', 'Return on invested capital', roic, 'pct', { bold: true, f: w1('{nopat}/{kv.invested}') }),
      ] },
    ];
    const valuation = [
      K('ebitda0', 'Target LTM EBITDA', ebitda0, 'cur', '{p.tgtRev}*{p.tgtMargin}', 'Sources and uses'),
      K('ev', 'Entry enterprise value', ev, 'cur', '{kv.ebitda0}*{p.entryMult}', 'Sources and uses'),
      K('eqPrice', 'Equity purchase price', eqPrice, 'cur', '{kv.ev}-{p.tgtNetDebt}', 'Sources and uses'),
      K('refi', 'Target net debt refinanced', p.tgtNetDebt, 'cur', '{p.tgtNetDebt}', 'Sources and uses'),
      K('advFees', 'Advisory and legal fees', advFees, 'cur', '{kv.ev}*{p.advFee}', 'Sources and uses'),
      K('newDebt', 'New acquisition debt', newDebt, 'cur', '{p.debtMult}*{kv.ebitda0}', 'Sources and uses'),
      K('finFees', 'Financing fees', finFees, 'cur', '{kv.newDebt}*{p.finFee}', 'Sources and uses'),
      K('uses', 'Total uses', uses, 'cur', '{kv.eqPrice}+{kv.refi}+{kv.advFees}+{kv.finFees}', 'Sources and uses'),
      K('cashSrc', 'Balance-sheet cash used', p.cashUsed, 'cur', '{p.cashUsed}', 'Sources and uses'),
      K('equityIssued', 'New equity needed (plug)', equityIssued, 'cur', 'MAX(0,{kv.uses}-{kv.newDebt}-{kv.cashSrc})', 'Sources and uses'),
      K('sources', 'Total sources', sources, 'cur', '{kv.newDebt}+{kv.cashSrc}+{kv.equityIssued}', 'Sources and uses'),
      K('chk', 'Sources and uses difference (zero unless debt and cash already exceed the price)', chk, 'cur', 'IF({kv.equityIssued}>0,{kv.sources}-{kv.uses},0)', 'Integrity'),
      K('earnExp', 'Expected earn-out (probability weighted)', earnExp, 'cur', '{p.earnAmt}*{p.earnProb}', 'Purchase accounting'),
      K('earnPV', 'Earn-out at fair value (discounted)', earnPV, 'cur', '{kv.earnExp}/(1+{p.earnDisc})^3', 'Purchase accounting'),
      K('consid', 'Total consideration (price plus earn-out at fair value)', consid, 'cur', '{kv.eqPrice}+{kv.earnPV}', 'Purchase accounting'),
      K('excess', 'Consideration above book net assets', excess, 'cur', 'MAX(0,{kv.consid}-{p.tgtBook})', 'Purchase accounting'),
      K('intang', 'Identifiable intangibles', intang, 'cur', '{kv.excess}*{p.intPct}', 'Purchase accounting'),
      K('dtl', 'Deferred tax liability on step-ups', dtl, 'cur', '{p.taxRate}*({kv.intang}+{p.stepUp})', 'Purchase accounting'),
      K('netIdent', 'Net identifiable assets at fair value', netIdent, 'cur', '{p.tgtBook}+{kv.intang}+{p.stepUp}-{kv.dtl}', 'Purchase accounting'),
      K('gw', 'Goodwill created', goodwill, 'cur', '{kv.consid}-{kv.netIdent}', 'Purchase accounting'),
      K('amortInt', 'Annual intangible amortisation', amortInt, 'cur', '{kv.intang}/{p.intLife}', 'Purchase accounting'),
      K('depStep', 'Annual step-up depreciation', depStep, 'cur', '{p.stepUp}/{p.stepLife}', 'Purchase accounting'),
      K('invested', 'Total invested capital (EV, fees and earn-out)', invested, 'cur', '{kv.ev}+{kv.advFees}+{kv.finFees}+{kv.earnPV}', 'Value and returns'),
      K('roic3', 'Return on invested capital, Year 3', roic3, 'pct', '{roic@3}', 'Value and returns'),
      K('roic5', 'Return on invested capital, Year 5', roic[5], 'pct', '{roic@5}', 'Value and returns'),
      K('spread', 'Year-5 return less cost of capital', roic[5] - p.wacc, 'pct', '{kv.roic5}-{p.wacc}', 'Value and returns'),
      K('synPV', 'Present value of after-tax net synergies (5 years, no terminal value)', synPV, 'cur', 'NPV({p.wacc},{synAT:1..last})', 'Value and returns'),
      K('levClose', 'Combined net debt / EBITDA at close', lev[0], 'x', '{lev@0}', 'Leverage'),
      K('levPeak', 'Peak combined net debt / EBITDA', peakLev, 'x', 'MAX({lev:*})', 'Leverage'),
      K('shareRev', 'Target share of combined revenue', shareRev, 'pct', '{p.tgtRev}/({p.acqRev}+{p.tgtRev})', 'Contribution'),
      K('shareEb', 'Target share of combined EBITDA', shareEb, 'pct', '{kv.ebitda0}/({p.acqEbitda}+{kv.ebitda0})', 'Contribution'),
    ];
    const cur = ctx.currency;
    const beats = roic[5] >= p.wacc;
    return {
      kpis: [
        KP('Entry enterprise value', ev, 'cur', '{kv.ev}', `${mx(p.entryMult)} EBITDA`),
        KP('New equity needed', equityIssued, 'cur', '{kv.equityIssued}'),
        KP('Goodwill created', goodwill, 'cur', '{kv.gw}'),
        KP('Return on invested capital, Year 3', roic3, 'pct', '{kv.roic3}', `hurdle ${pc(p.wacc)}`),
        KP('Return on invested capital, Year 5', roic[5], 'pct', '{kv.roic5}', beats ? 'above the hurdle' : 'below the hurdle'),
        KP('Combined net debt / EBITDA at close', lev[0], 'x', '{kv.levClose}', `peak ${mx(peakLev)}`),
      ],
      schedules, valuation, sens,
      charts: [
        { id: 'su', title: 'Sources and uses', kind: 'stacked', categories: ['Sources', 'Uses'], fmt: 'cur', series: [
          { name: 'New debt', values: [newDebt, 0] }, { name: 'Balance-sheet cash', values: [p.cashUsed, 0] }, { name: 'New equity', values: [equityIssued, 0] },
          { name: 'Equity purchase price', values: [0, eqPrice] }, { name: 'Target net debt refinanced', values: [0, p.tgtNetDebt] }, { name: 'Fees', values: [0, advFees + finFees] } ] },
        { id: 'ebitda', title: 'Combined EBITDA and leverage', kind: 'combo', categories: cols, fmt: 'cur', secondaryFmt: 'x', series: [
          { name: 'Combined EBITDA', values: combEb, type: 'bar' }, { name: 'Net debt / EBITDA', values: lev, type: 'line', secondary: true } ] },
        { id: 'roic', title: 'Return on invested capital against the hurdle', kind: 'line', categories: cols.slice(1), fmt: 'pct', series: [
          { name: 'Return on invested capital', values: roic.slice(1) }, { name: 'Cost of capital', values: new Array(n).fill(p.wacc) } ] },
      ],
      commentary: {
        headline: `The deal earns ${pc(roic[5])} on invested capital by Year 5, ${beats ? 'above' : 'below'} the ${pc(p.wacc)} hurdle`,
        situation: `The acquirer pays ${money(ev, cur)} (${mx(p.entryMult)} EBITDA) for the target, funded by ${money(newDebt, cur)} of new debt, ${money(p.cashUsed, cur)} of cash and ${money(equityIssued, cur)} of new equity.`,
        complication: `Goodwill of ${money(goodwill, cur)} is created and combined net debt starts at ${mx(lev[0])} EBITDA. The return depends on ${money(p.costSyn, cur)} of cost and ${money(p.revSyn, cur)} of revenue synergies arriving on time.`,
        resolution: `Year-3 return is ${pc(roic3)} and Year-5 return ${pc(roic[5])}. Synergies are worth ${money(synPV, cur)} in present value against ${money(advFees + finFees, cur)} of fees.`,
        recommendations: [
          { title: 'Test the price against synergies', detail: 'Use the grid of entry multiple and synergies to find the highest price that still clears the hurdle by Year 5.' },
          { title: 'Tie part of the price to delivery', detail: `The earn-out (${money(p.earnAmt, cur)}) already links ${pc(p.earnProb, 0)} likelihood of payment to results. Consider raising it and lowering the upfront price.` },
          { title: 'Hold leverage headroom', detail: `Peak combined leverage is ${mx(peakLev)}. Check this against existing covenants before signing.` },
        ],
        risks: [
          { risk: 'Synergies arrive late or fall short', mitigant: 'Name owners for each synergy line and report progress monthly.' },
          { risk: 'Fair values change in purchase accounting', mitigant: 'Allow a measurement period and re-run the allocation when valuations are final.' },
          { risk: 'Integration costs exceed plan', mitigant: 'Hold a contingency and release it against milestones.' },
        ],
      },
      deck: {
        projTitle: 'Deal earnings, cash flow and leverage',
        projTable: { columns: cols.slice(1), rows: [
          { label: 'EBITDA including synergies', values: ebAdj.slice(1), fmt: 'cur', bold: true }, { label: 'Net income from the deal', values: ni.slice(1), fmt: 'cur' },
          { label: 'Cash flow after debt service', values: cashAfter.slice(1), fmt: 'cur' }, { label: 'Return on invested capital', values: roic.slice(1), fmt: 'pct', bold: true } ] },
        cashTitle: 'Sources, uses and purchase accounting',
        coverage: [ { label: 'New equity needed', value: equityIssued, fmt: 'cur' }, { label: 'New acquisition debt', value: newDebt, fmt: 'cur' }, { label: 'Goodwill created', value: goodwill, fmt: 'cur' }, { label: 'Combined net debt / EBITDA at close', value: lev[0], fmt: 'x' } ],
        valuationTitle: 'Return sensitivity to price and synergies',
      },
    };
  },
};
