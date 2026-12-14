import type { FieldDef } from '../../types/models';
import { industryEngine } from '../factory';
import { m0, mk, pc1 } from './util';

const fields: FieldDef[] = [
  { key: 'capital', label: 'Money you have to invest', group: 'Your capital', fmt: 'cur', def: 150, entity: 'capital' },
  { key: 'stamp', label: 'Entry costs: stamp duty, registration, brokerage (% of price). Check your state.', group: 'Common', fmt: 'pct', def: 0.07 },
  { key: 'fd', label: 'Safe benchmark: fixed deposit rate (before tax)', group: 'Common', fmt: 'pct', def: 0.07 },
  { key: 'taxInc', label: 'Tax on income and profit (assumption: check with your CA)', group: 'Common', fmt: 'pct', def: 0.3 },
  { key: 'cg', label: 'Tax on property sale gain (assumption: check with your CA)', group: 'Common', fmt: 'pct', def: 0.125 },
  { key: 'st', label: 'Stress test: prices fall and costs rise by', group: 'Common', fmt: 'pct', def: 0.15 },
  { key: 'yA', label: 'A. Rented commercial: rent yield on price paid', group: 'A. Rented commercial property', fmt: 'pct', def: 0.07, sc: { bear: -0.015, bull: 0.01, mode: 'add' } },
  { key: 'rg', label: 'A. Rent growth per year', group: 'A. Rented commercial property', fmt: 'pct', def: 0.04 },
  { key: 'apA', label: 'A. Price growth per year', group: 'A. Rented commercial property', fmt: 'pct', def: 0.05, sc: { bear: -0.03, bull: 0.02, mode: 'add' } },
  { key: 'opA', label: 'A. Running cost (% of rent): maintenance, vacancy, tax', group: 'A. Rented commercial property', fmt: 'pct', def: 0.15 },
  { key: 'eqB', label: 'B. Own development: your share of project cost (rest from buyer advances or bank)', group: 'B. Build and sell', fmt: 'pct', def: 0.5 },
  { key: 'mB', label: 'B. Sale value above project cost (margin on cost)', group: 'B. Build and sell', fmt: 'pct', def: 0.3, sc: { bear: -0.08, bull: 0.05, mode: 'add' } },
  { key: 'bdr', label: 'B. Interest rate on borrowed money', group: 'B. Build and sell', fmt: 'pct', def: 0.11 },
  { key: 'startB', label: 'B. Year sales start (after approvals and construction)', group: 'B. Build and sell', fmt: 'int', def: 3 },
  { key: 'sprd', label: 'Years taken to sell out (B and C)', group: 'B. Build and sell', fmt: 'int', def: 2 },
  { key: 'dly', label: 'Delay in years (B and C)', group: 'B. Build and sell', fmt: 'int', def: 0, sc: { bear: 1, bull: 0, mode: 'add' } },
  { key: 'ovr', label: 'Cost overrun (B and C, % of cost)', group: 'B. Build and sell', fmt: 'pct', def: 0.05, sc: { bear: 0.05, bull: -0.03, mode: 'add' } },
  { key: 'crC', label: 'C. Joint development with landowner: your cost as a share of total sale value', group: 'C. Joint development (JDA)', fmt: 'pct', def: 0.45 },
  { key: 'osC', label: 'C. Landowner share of sale value', group: 'C. Joint development (JDA)', fmt: 'pct', def: 0.35 },
  { key: 'gD', label: 'D. Land only: price growth per year', group: 'D. Land only', fmt: 'pct', def: 0.08, sc: { bear: -0.05, bull: 0.03, mode: 'add' } },
  { key: 'hD', label: 'D. Holding cost (% of land value per year)', group: 'D. Land only', fmt: 'pct', def: 0.005 },
];

export const allocator = industryEngine({
  id: 'allocator', label: 'Where to Invest: Property Routes Compared', short: 'Where to invest',
  description: 'Compares ways to put a lump sum into real estate (rent, build and sell, joint development, land) against a fixed deposit, with entry costs, tax, delay and a stress test.',
  keywords: [[/how to invest|where to invest|to invest|invest (my|our|the)|real estate compan|property compan|what should i do with|how should i invest|jda|joint development|land bank|set up (my|a) (business|company)/g, 4]],
  fields,
  scheds: [
    { id: 'path', title: 'Your Money Over Time, After Tax (Year 5 = end of plan)', rows: [
      { id: 'yr', label: 'Year', fmt: 'int', f0: '0', f: '{yr[-1]}+1' },
      { id: 'assetA', label: 'A. Property value', fmt: 'cur', f0: '{p.capital}*(1-{p.stamp})', f: '{assetA[-1]}*(1+{p.apA})' },
      { id: 'noiA', label: 'A. Rent after running costs, after tax', fmt: 'cur', f0: null, f: '{p.capital}*(1-{p.stamp})*{p.yA}*(1+{p.rg})^({yr}-1)*(1-{p.opA})*(1-{p.taxInc})' },
      { id: 'cumA', label: 'A. Rent collected so far', fmt: 'cur', f0: '0', f: '{cumA[-1]}+{noiA}' },
      { id: 'wA', label: 'A. Rented commercial property: total wealth', fmt: 'cur', bold: true, f0: '{p.capital}*(1-{p.stamp})', f: '{assetA}-MAX(0,{assetA}-{p.capital})*{p.cg}+{cumA}' },
      { id: 'costB', label: 'B. Total project cost you must fund (your money plus advances or loan)', fmt: 'cur', f0: '{p.capital}/{p.eqB}', f: '{costB[-1]}' },
      { id: 'gdvB', label: 'B. Total sale value of the project', fmt: 'cur', f0: '{costB}*(1+{p.mB})', f: '{gdvB[-1]}' },
      { id: 'intB', label: 'B. Interest on borrowed money (average 60% drawn until sales start)', fmt: 'cur', f0: '({costB}-{p.capital})*{p.bdr}*({p.startB}+{p.dly})*0.6', f: '{intB[-1]}' },
      { id: 'pbB', label: 'B. Profit before tax', fmt: 'cur', f0: '{gdvB}-{costB}*(1+{p.ovr})-{intB}', f: '{pbB[-1]}' },
      { id: 'profB', label: 'B. Profit after tax', fmt: 'cur', f0: '{pbB}*IF({pbB}>0,1-{p.taxInc},1)', f: '{profB[-1]}' },
      { id: 'gdvC', label: 'C. Total sale value of the project', fmt: 'cur', f0: '{p.capital}/{p.crC}', f: '{gdvC[-1]}' },
      { id: 'pbC', label: 'C. Profit before tax (your share of sales less your cost)', fmt: 'cur', f0: '{gdvC}*(1-{p.osC})-{p.capital}*(1+{p.ovr})', f: '{pbC[-1]}' },
      { id: 'profC', label: 'C. Profit after tax', fmt: 'cur', f0: '{pbC}*IF({pbC}>0,1-{p.taxInc},1)', f: '{profC[-1]}' },
      { id: 'sold', label: 'Share of B and C sold', fmt: 'pct', f0: '0', f: 'MIN(1,MAX(0,({yr}-{p.startB}-{p.dly}+1)/{p.sprd}))' },
      { id: 'idleB', label: 'B. Cash returned from sales, earning the fixed deposit rate after tax', fmt: 'cur', f0: '0', f: '{idleB[-1]}*(1+{p.fd}*(1-{p.taxInc}))+({p.capital}+{profB})*({sold}-{sold[-1]})' },
      { id: 'idleC', label: 'C. Cash returned from sales, earning the fixed deposit rate after tax', fmt: 'cur', f0: '0', f: '{idleC[-1]}*(1+{p.fd}*(1-{p.taxInc}))+({p.capital}+{profC})*({sold}-{sold[-1]})' },
      { id: 'wB', label: 'B. Build and sell: total wealth', fmt: 'cur', bold: true, f0: '{p.capital}', f: '{p.capital}*(1-{sold})+{idleB}' },
      { id: 'wC', label: 'C. Joint development: total wealth', fmt: 'cur', bold: true, f0: '{p.capital}', f: '{p.capital}*(1-{sold})+{idleC}' },
      { id: 'landD', label: 'D. Land value', fmt: 'cur', f0: '{p.capital}*(1-{p.stamp})', f: '{landD[-1]}*(1+{p.gD})' },
      { id: 'holdD', label: 'D. Holding costs so far', fmt: 'cur', f0: '0', f: '{holdD[-1]}+{landD}*{p.hD}' },
      { id: 'wD', label: 'D. Land only: total wealth', fmt: 'cur', bold: true, f0: '{p.capital}*(1-{p.stamp})', f: '{landD}-{holdD}-MAX(0,{landD}-{p.capital})*{p.cg}' },
      { id: 'wE', label: 'Fixed deposit: total wealth', fmt: 'cur', bold: true, f0: '{p.capital}', f: '{p.capital}*(1+{p.fd}*(1-{p.taxInc}))^{yr}' },
    ] },
  ],
  kvs: [
    { id: 'costB', label: 'B. Total project cost you must fund (your money plus advances or loan)', fmt: 'cur', f: '{costB@0}', group: 'Size' },
    { id: 'gdvB', label: 'B. Total sale value of the project', fmt: 'cur', f: '{gdvB@0}', group: 'Size' },
    { id: 'intB', label: 'B. Interest on borrowed money', fmt: 'cur', f: '{intB@0}', group: 'Size' },
    { id: 'profB', label: 'B. Profit after tax', fmt: 'cur', f: '{profB@0}', group: 'Size' },
    { id: 'gdvC', label: 'C. Total sale value of the project', fmt: 'cur', f: '{gdvC@0}', group: 'Size' },
    { id: 'profC', label: 'C. Profit after tax', fmt: 'cur', f: '{profC@0}', group: 'Size' },
    { id: 'cagrA', label: 'A. Rented commercial: yearly return over 5 years', fmt: 'pct', f: '({wA@last}/{p.capital})^(1/5)-1', group: 'Return' },
    { id: 'cagrB', label: 'B. Build and sell: yearly return over 5 years', fmt: 'pct', f: '({wB@last}/{p.capital})^(1/5)-1', group: 'Return' },
    { id: 'cagrC', label: 'C. Joint development: yearly return over 5 years', fmt: 'pct', f: '({wC@last}/{p.capital})^(1/5)-1', group: 'Return' },
    { id: 'cagrD', label: 'D. Land only: yearly return over 5 years', fmt: 'pct', f: '({wD@last}/{p.capital})^(1/5)-1', group: 'Return' },
    { id: 'cagrE', label: 'Fixed deposit: yearly return over 5 years', fmt: 'pct', f: '({wE@last}/{p.capital})^(1/5)-1', group: 'Return' },
    { id: 'best', label: 'Best yearly return among the four property routes', fmt: 'pct', f: 'MAX({kv.cagrA},{kv.cagrB},{kv.cagrC},{kv.cagrD})', group: 'Return' },
    { id: 'wB5', label: 'B. Wealth at Year 5', fmt: 'cur', f: '{wB@last}', group: 'Result' },
    { id: 'sA', label: 'Stress: A. wealth at Year 5 if prices fall', fmt: 'cur', f: '{wA@last}-{assetA@last}*{p.st}', group: 'Stress' },
    { id: 'sB', label: 'Stress: B. wealth at Year 5 if prices fall and costs rise', fmt: 'cur', f: '{wB@last}+({gdvB@0}*(1-{p.st})-{costB@0}*(1+{p.ovr}+{p.st})-{intB@0})*IF({gdvB@0}*(1-{p.st})-{costB@0}*(1+{p.ovr}+{p.st})-{intB@0}>0,1-{p.taxInc},1)-{profB@0}', group: 'Stress' },
    { id: 'sC', label: 'Stress: C. wealth at Year 5 if prices fall and costs rise', fmt: 'cur', f: '{wC@last}+({gdvC@0}*(1-{p.st})*(1-{p.osC})-{p.capital}*(1+{p.ovr}+{p.st}))*IF({gdvC@0}*(1-{p.st})*(1-{p.osC})-{p.capital}*(1+{p.ovr}+{p.st})>0,1-{p.taxInc},1)-{profC@0}', group: 'Stress' },
    { id: 'sD', label: 'Stress: D. wealth at Year 5 if prices fall', fmt: 'cur', f: '{wD@last}-{landD@last}*{p.st}', group: 'Stress' },
    { id: 'chk', label: 'Wealth path check: Year 0 wealth of B, C and fixed deposit equals the money invested (must be zero)', fmt: 'cur', f: 'ROUND(({wB@0}-{p.capital})+({wC@0}-{p.capital})+({wE@0}-{p.capital}),6)', group: 'Integrity' },
  ],
  kpis: [
    { label: 'A. Rented property, yearly return', kv: 'cagrA' },
    { label: 'B. Build and sell, yearly return', kv: 'cagrB' },
    { label: 'C. Joint development, yearly return', kv: 'cagrC' },
    { label: 'D. Land only, yearly return', kv: 'cagrD' },
    { label: 'Fixed deposit, yearly return', kv: 'cagrE' },
    { label: 'Best property route, yearly return', kv: 'best' },
  ],
  charts: [
    { id: 'w', title: 'Your wealth by route, after tax', kind: 'line', fmt: 'cur', series: [{ name: 'A. Rented', row: 'wA' }, { name: 'B. Build and sell', row: 'wB' }, { name: 'C. Joint development', row: 'wC' }, { name: 'D. Land', row: 'wD' }, { name: 'Fixed deposit', row: 'wE' }] },
    { id: 'sold', title: 'Share of project sold (B and C)', kind: 'area', fmt: 'pct', series: [{ name: 'Sold', row: 'sold' }] },
    { id: 'path', title: 'Property value and rent collected (A)', kind: 'bar', fmt: 'cur', series: [{ name: 'Property value', row: 'assetA' }, { name: 'Rent collected', row: 'cumA' }] },
  ],
  sens: { title: 'B. Build and sell, wealth at Year 5: sale margin vs cost overrun', rowLabel: 'Sale margin on cost', rowKey: 'mB', rowStep: 0.05, rowFmt: 'pct', colLabel: 'Cost overrun', colKey: 'ovr', colVals: (p) => [0, 0.05, 0.1, 0.2, 0.3], colFmt: 'pct', kv: 'wB5', fmt: 'cur' },
  text: ({ p, V, cur }) => {
    const routes: [string, number, number][] = [['A. rented commercial property', V.cagrA, V.sA], ['B. build and sell', V.cagrB, V.sB], ['C. joint development', V.cagrC, V.sC], ['D. land only', V.cagrD, V.sD]];
    const top = [...routes].sort((a, b) => b[1] - a[1])[0];
    const safe = [...routes].sort((a, b) => b[2] - a[2])[0];
    const beat = top[1] > V.cagrE;
    return mk({
      headline: `${top[0]} gives the best yearly return (${pc1(top[1])}) on ${m0(p.capital, cur)}, against ${pc1(V.cagrE)} from a fixed deposit`,
      situation: `You have ${m0(p.capital, cur)}. Entry costs take ${pc1(p.stamp)} off any property you buy. Build and sell needs a project of ${m0(V.costB, cur)}, so ${m0(V.costB - p.capital, cur)} must come from buyer advances or a bank.`,
      complication: `In a ${pc1(p.st)} price fall with cost rise, ${safe[0]} holds up best (${m0(safe[2], cur)} at Year 5). Build and sell ends at ${m0(V.sB, cur)}, joint development at ${m0(V.sC, cur)}.`,
      resolution: beat ? `On these assumptions ${top[0]} is worth pursuing, but only if you can live with the stress result above. Otherwise choose ${safe[0]}.` : 'No property route beats a fixed deposit after tax on these assumptions. Change the inputs only if you have evidence for them.',
      recommendations: [
        { title: 'Pick on the stress result, not only the base return', detail: 'The route with the highest return is often the one that loses most in a bad year. The stress lines show both.' },
        { title: 'Test the inputs you are least sure of', detail: 'Rent yield, sale margin and delay move the answer most. Use the grid and the Bear case.' },
        { title: 'Split the money if you can', detail: 'This model compares routes one at a time. Splitting across two routes with different risks is worth testing by running each at half the capital.' },
      ],
      risks: [
        { risk: 'Approvals and delivery delay', mitigant: 'Delay pushes sales out and adds interest. The Bear case adds one year.' },
        { risk: 'Tax rates and entry costs differ by state and by your structure', mitigant: 'These are assumptions, not advice. Confirm with a CA before committing money.' },
        { risk: 'Legal checks: title, RERA registration and escrow rules for buyer money, GST on under-construction sales', mitigant: 'Not modelled. A property lawyer should review any land or project before you pay.' },
        { risk: 'Idle cash is ignored', mitigant: 'Money sits at cost until a project sells. Returns on interim cash are not counted.' },
      ],
    });
  },
  deck: { projTitle: 'Your money by route, after tax', rows: ['wA', 'wB', 'wC', 'wD', 'wE', 'sold'], cashTitle: 'Project size and stress', coverage: ['costB', 'gdvC', 'sB', 'sC'], valuationTitle: 'Build and sell: wealth at Year 5 by sale margin and cost overrun' },
});
