import type { FieldDef } from '../../types/models';
import { industryEngine } from '../factory';
import { m0, mk, pc1, x1 } from './util';

const fields: FieldDef[] = [
  { key: 'need', label: 'Money you need to raise', group: 'The need', fmt: 'cur', def: 100, entity: 'capital' },
  { key: 'projY', label: 'Yearly operating profit the new money earns (% of amount raised, once running)', group: 'The need', fmt: 'pct', def: 0.16, sc: { bear: -0.06, bull: 0.03, mode: 'add' } },
  { key: 'ebitda0', label: 'Operating profit before depreciation today, EBITDA', group: 'The company today', fmt: 'cur', def: 120, entity: 'ebitda' },
  { key: 'da', label: 'Depreciation and amortisation', group: 'The company today', fmt: 'cur', def: 20 },
  { key: 'g', label: 'Growth of existing operating profit per year', group: 'The company today', fmt: 'pct', def: 0.06, sc: { bear: -0.04, bull: 0.02, mode: 'add' } },
  { key: 'debt0', label: 'Existing debt', group: 'The company today', fmt: 'cur', def: 150, entity: 'netDebt' },
  { key: 'r0', label: 'Interest rate on existing debt', group: 'The company today', fmt: 'pct', def: 0.09 },
  { key: 'sh', label: 'Shares in issue (millions)', group: 'The company today', fmt: 'num', def: 50, entity: 'shares' },
  { key: 'px', label: 'Share price today (currency)', group: 'The company today', fmt: 'num', def: 40, entity: 'sharePrice' },
  { key: 'rA', label: 'Interest rate on the new loan', group: 'Terms', fmt: 'pct', def: 0.1, sc: { bear: 0.015, bull: -0.01, mode: 'add' } },
  { key: 'disc', label: 'Discount on the new share issue (below today\'s price)', group: 'Terms', fmt: 'pct', def: 0.08 },
  { key: 'mix', label: 'Mixed option: share of the money raised by shares', group: 'Terms', fmt: 'pct', def: 0.5 },
  { key: 'cov', label: 'Lender limit: maximum debt / EBITDA', group: 'Terms', fmt: 'x', def: 3.5 },
  { key: 'tax', label: 'Tax rate', group: 'Terms', fmt: 'pct', def: 0.25, entity: 'taxRate' },
];

export const debtEquity = industryEngine({
  id: 'debtEquity', label: 'Raise Debt or Equity?', short: 'Debt vs equity',
  description: 'Compares funding a need with a loan, new shares, or a mix, on earnings per share, interest cover and the lender limit, and finds the profit level at which the choice flips.',
  keywords: [[/debt (or|vs|versus) equity|equity (or|vs|versus) debt|raise (debt|equity|capital|funds|money)|fund(ing)? (the|a|an|our|my) (expansion|project|acquisition)|loan or (shares|equity)|issue (shares|equity)|capital structure/g, 5]],
  fields,
  scheds: [
    { id: 'ops', title: 'Operating Profit Before Financing', rows: [
      { id: 'yr', label: 'Year', fmt: 'int', f0: '0', f: '{yr[-1]}+1' },
      { id: 'core', label: 'Operating profit of the existing business (EBIT)', fmt: 'cur', f0: '{p.ebitda0}-{p.da}', f: '{core[-1]}*(1+{p.g})' },
      { id: 'proj', label: 'Operating profit from the new money (ramps up over two years)', fmt: 'cur', f0: '0', f: '{p.need}*{p.projY}*MIN(1,{yr}/2)' },
      { id: 'ebit', label: 'Total operating profit (EBIT)', fmt: 'cur', bold: true, f: '{core}+{proj}' },
      { id: 'ebitda', label: 'Total EBITDA', fmt: 'cur', f: '{ebit}+{p.da}' },
    ] },
    { id: 'A', title: 'Option A: Raise a Loan', rows: [
      { id: 'iA', label: 'Interest (existing plus new loan)', fmt: 'cur', f: '{p.debt0}*{p.r0}+{p.need}*{p.rA}' },
      { id: 'niA', label: 'Net income', fmt: 'cur', f: '({ebit}-{iA})*(1-{p.tax})' },
      { id: 'epsA', label: 'Earnings per share', fmt: 'price', bold: true, f: '{niA}/{p.sh}' },
      { id: 'levA', label: 'Debt / EBITDA', fmt: 'x', f: '({p.debt0}+{p.need})/{ebitda}' },
      { id: 'icA', label: 'Interest cover (EBIT / interest)', fmt: 'x', f: '{ebit}/{iA}' },
    ] },
    { id: 'B', title: 'Option B: Issue New Shares', rows: [
      { id: 'iB', label: 'Interest (existing debt only)', fmt: 'cur', f: '{p.debt0}*{p.r0}' },
      { id: 'shB', label: 'Shares after the issue (millions)', fmt: 'num', f: '{p.sh}+{p.need}/({p.px}*(1-{p.disc}))' },
      { id: 'niB', label: 'Net income', fmt: 'cur', f: '({ebit}-{iB})*(1-{p.tax})' },
      { id: 'epsB', label: 'Earnings per share', fmt: 'price', bold: true, f: '{niB}/{shB}' },
      { id: 'levB', label: 'Debt / EBITDA', fmt: 'x', f: '{p.debt0}/{ebitda}' },
      { id: 'icB', label: 'Interest cover (EBIT / interest)', fmt: 'x', f: '{ebit}/{iB}' },
    ] },
    { id: 'C', title: 'Option C: Mix of Loan and Shares', rows: [
      { id: 'iC', label: 'Interest (existing plus the loan part)', fmt: 'cur', f: '{p.debt0}*{p.r0}+{p.need}*(1-{p.mix})*{p.rA}' },
      { id: 'shC', label: 'Shares after the issue (millions)', fmt: 'num', f: '{p.sh}+{p.need}*{p.mix}/({p.px}*(1-{p.disc}))' },
      { id: 'niC', label: 'Net income', fmt: 'cur', f: '({ebit}-{iC})*(1-{p.tax})' },
      { id: 'epsC', label: 'Earnings per share', fmt: 'price', bold: true, f: '{niC}/{shC}' },
      { id: 'levC', label: 'Debt / EBITDA', fmt: 'x', f: '({p.debt0}+{p.need}*(1-{p.mix}))/{ebitda}' },
      { id: 'icC', label: 'Interest cover (EBIT / interest)', fmt: 'x', f: '{ebit}/{iC}' },
    ] },
  ],
  kvs: [
    { id: 'epsA1', label: 'Loan: earnings per share in Year 1', fmt: 'price', f: '{epsA@1}', group: 'Earnings per share' },
    { id: 'epsB1', label: 'Shares: earnings per share in Year 1', fmt: 'price', f: '{epsB@1}', group: 'Earnings per share' },
    { id: 'epsA5', label: 'Loan: earnings per share in Year 5', fmt: 'price', f: '{epsA@last}', group: 'Earnings per share' },
    { id: 'epsB5', label: 'Shares: earnings per share in Year 5', fmt: 'price', f: '{epsB@last}', group: 'Earnings per share' },
    { id: 'epsC5', label: 'Mix: earnings per share in Year 5', fmt: 'price', f: '{epsC@last}', group: 'Earnings per share' },
    { id: 'gap', label: 'Year 5 earnings per share: loan less shares', fmt: 'price', f: '{kv.epsA5}-{kv.epsB5}', group: 'Earnings per share' },
    { id: 'dil', label: 'Ownership given up by issuing shares', fmt: 'pct', f: '({shB@1}-{p.sh})/{shB@1}', group: 'Dilution' },
    { id: 'levA1', label: 'Loan: debt / EBITDA in Year 1', fmt: 'x', f: '{levA@1}', group: 'Risk' },
    { id: 'icA1', label: 'Loan: interest cover in Year 1', fmt: 'x', f: '{icA@1}', group: 'Risk' },
    { id: 'room', label: 'Room under the lender limit with the loan (positive = within the limit)', fmt: 'x', f: '{p.cov}-{kv.levA1}', group: 'Risk' },
    { id: 'indiff', label: 'Operating profit (EBIT) at which loan and shares give the same earnings per share', fmt: 'cur', f: '(({p.debt0}*{p.r0}+{p.need}*{p.rA})*{shB@1}-({p.debt0}*{p.r0})*{p.sh})/({shB@1}-{p.sh})', group: 'Break-even' },
    { id: 'ebit1', label: 'Expected operating profit (EBIT) in Year 1', fmt: 'cur', f: '{ebit@1}', group: 'Break-even' },
    { id: 'shield', label: 'Tax saved each year on the loan interest', fmt: 'cur', f: '{p.need}*{p.rA}*{p.tax}', group: 'Break-even' },
    { id: 'chk', label: 'Option C is between A and B in Year 1 (difference must be zero)', fmt: 'num', f: 'IF(AND({epsC@1}>=MIN({epsA@1},{epsB@1})-0.000001,{epsC@1}<=MAX({epsA@1},{epsB@1})+0.000001),0,1)', group: 'Integrity' },
  ],
  kpis: [
    { label: 'Loan: earnings per share, Year 5', kv: 'epsA5' },
    { label: 'Shares: earnings per share, Year 5', kv: 'epsB5' },
    { label: 'Mix: earnings per share, Year 5', kv: 'epsC5' },
    { label: 'Loan: debt / EBITDA, Year 1', kv: 'levA1' },
    { label: 'Loan: interest cover, Year 1', kv: 'icA1' },
    { label: 'EBIT where loan and shares tie', kv: 'indiff' },
  ],
  charts: [
    { id: 'eps', title: 'Earnings per share by option', kind: 'line', fmt: 'price', series: [{ name: 'Loan', row: 'epsA' }, { name: 'Shares', row: 'epsB' }, { name: 'Mix', row: 'epsC' }] },
    { id: 'lev', title: 'Debt / EBITDA by option', kind: 'line', fmt: 'x', series: [{ name: 'Loan', row: 'levA' }, { name: 'Shares', row: 'levB' }, { name: 'Mix', row: 'levC' }] },
    { id: 'ic', title: 'Interest cover by option', kind: 'line', fmt: 'x', series: [{ name: 'Loan', row: 'icA' }, { name: 'Shares', row: 'icB' }, { name: 'Mix', row: 'icC' }] },
  ],
  sens: { title: 'Year 5 earnings per share, loan less shares: profit from new money vs loan rate', rowLabel: 'Profit from new money', rowKey: 'projY', rowStep: 0.04, rowFmt: 'pct', colLabel: 'Interest rate on new loan', colKey: 'rA', colVals: (p) => [-0.02, -0.01, 0, 0.01, 0.02].map((d) => p.rA + d), colFmt: 'pct', kv: 'gap', fmt: 'price' },
  text: ({ p, V, cur }) => {
    const loanWins = V.gap > 0;
    return mk({
      headline: loanWins ? `A loan gives higher earnings per share than new shares (${V.epsA5.toFixed(2)} against ${V.epsB5.toFixed(2)} in Year 5)` : `New shares give higher earnings per share than a loan (${V.epsB5.toFixed(2)} against ${V.epsA5.toFixed(2)} in Year 5)`,
      situation: `You need ${m0(p.need, cur)}. A loan costs ${pc1(p.rA)} (${m0(V.shield, cur)} a year of tax saved). New shares sold at a ${pc1(p.disc)} discount give up ${pc1(V.dil)} of the company.`,
      complication: `With the loan, debt / EBITDA is ${x1(V.levA1)} against a lender limit of ${x1(p.cov)}, and interest is covered ${x1(V.icA1)}. ${V.room >= 0 ? 'The loan stays within the limit.' : 'The loan breaks the lender limit.'}`,
      resolution: `The two options tie at operating profit of ${m0(V.indiff, cur)}; Year 1 is expected at ${m0(V.ebit1, cur)}. ${V.ebit1 > V.indiff ? 'Above that level the loan is better for earnings per share.' : 'Below that level shares are better for earnings per share.'}`,
      recommendations: [
        { title: V.room >= 0 && loanWins ? 'Lean to the loan, within the lender limit' : 'Lean to shares or a mix', detail: 'Earnings per share is not the only test. Check headroom under the lender limit in the Bear case before choosing.' },
        { title: 'Test the mix', detail: `Option C raises ${pc1(p.mix)} by shares. Move the mix to find the point where the lender limit is met with the least dilution.` },
        { title: 'Check how sure the new profit is', detail: 'The loan option relies most on the new money earning what you expect. Run the Bear case.' },
      ],
      risks: [
        { risk: 'The new money earns less than planned', mitigant: 'Interest must still be paid. The Bear case lowers the profit from the new money and raises the loan rate.' },
        { risk: 'The share price falls before the issue', mitigant: 'A lower price means more new shares for the same money. Lower the share price and re-run.' },
        { risk: 'The loan repayment schedule is ignored', mitigant: 'The loan is treated as interest-only. Add repayment before using this for lending decisions.' },
      ],
    });
  },
  deck: { projTitle: 'Operating profit and earnings per share by option', rows: ['ebit', 'epsA', 'epsB', 'epsC', 'levA', 'icA'], cashTitle: 'Risk and break-even', coverage: ['levA1', 'icA1', 'indiff', 'dil'], valuationTitle: 'Earnings per share gap: profit from new money vs loan rate' },
});
