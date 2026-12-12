import type { EngineDef, FieldDef } from '../types/models';
import { KP, K, R, around, sensGrid } from './common';
import { money, pc } from '../utils/format';

const fields: FieldDef[] = [
  { key: 'acqPrice', label: 'Acquirer share price', group: 'Acquirer', fmt: 'price', def: 66, entity: 'acquirerPrice' },
  { key: 'acqShares', label: 'Acquirer diluted shares (m)', group: 'Acquirer', fmt: 'num', def: 200 },
  { key: 'acqNI', label: 'Acquirer LTM net income', group: 'Acquirer', fmt: 'cur', def: 600, entity: 'acquirerNI' },
  { key: 'acqGrowth', label: 'Acquirer net income growth', group: 'Acquirer', fmt: 'pct', def: 0.06, entity: 'growth', sc: { bear: -0.02, bull: 0.01, mode: 'add' } },
  { key: 'tgtPrice', label: 'Target unaffected share price', group: 'Target', fmt: 'price', def: 24, entity: 'sharePrice' },
  { key: 'tgtShares', label: 'Target diluted shares (m)', group: 'Target', fmt: 'num', def: 100, entity: 'shares' },
  { key: 'tgtNI', label: 'Target LTM net income', group: 'Target', fmt: 'cur', def: 150 },
  { key: 'tgtGrowth', label: 'Target net income growth', group: 'Target', fmt: 'pct', def: 0.05, sc: { bear: -0.02, bull: 0.01, mode: 'add' } },
  { key: 'tgtBook', label: 'Target net identifiable assets (fair value)', group: 'Target', fmt: 'cur', def: 1500 },
  { key: 'premium', label: 'Offer premium', group: 'Deal', fmt: 'pct', def: 0.25, entity: 'premium' },
  { key: 'stockPct', label: 'Consideration in acquirer stock', group: 'Deal', fmt: 'pct', def: 0.5, entity: 'stockPct' },
  { key: 'cashPct', label: 'Consideration from cash on hand', group: 'Deal', fmt: 'pct', def: 0.2, entity: 'cashPct' },
  { key: 'costDebt', label: 'Interest rate on new debt', group: 'Financing', fmt: 'pct', def: 0.065, entity: 'interestRate' },
  { key: 'cashYield', label: 'Foregone yield on cash used', group: 'Financing', fmt: 'pct', def: 0.03 },
  { key: 'taxRate', label: 'Tax rate', group: 'Financing', fmt: 'pct', def: 0.25, entity: 'taxRate' },
  { key: 'allocPct', label: 'Excess price allocated to amortisable intangibles', group: 'Purchase accounting', fmt: 'pct', def: 0.3 },
  { key: 'life', label: 'Intangible useful life (years)', group: 'Purchase accounting', fmt: 'int', def: 10 },
  { key: 'syn', label: 'Run-rate pre-tax synergies', group: 'Synergies', fmt: 'cur', def: 40, entity: 'synergies', sc: { bear: -0.4, bull: 0.25, mode: 'mul' } },
  { key: 'phase1', label: 'Synergy phasing Y1', group: 'Synergies', fmt: 'pct', def: 0.25 },
  { key: 'phase2', label: 'Synergy phasing Y2', group: 'Synergies', fmt: 'pct', def: 0.5 },
  { key: 'phase3', label: 'Synergy phasing Y3', group: 'Synergies', fmt: 'pct', def: 0.75 },
  { key: 'phase4', label: 'Synergy phasing Y4', group: 'Synergies', fmt: 'pct', def: 1 },
  { key: 'phase5', label: 'Synergy phasing Y5', group: 'Synergies', fmt: 'pct', def: 1 },
  { key: 'integ1', label: 'Integration costs Y1 (pre-tax)', group: 'Synergies', fmt: 'cur', def: 30 },
  { key: 'integ2', label: 'Integration costs Y2 (pre-tax)', group: 'Synergies', fmt: 'cur', def: 10 },
];

export const accretion: EngineDef = {
  id: 'accretion',
  label: 'M&A Accretion / Dilution',
  short: 'Accretion / Dilution',
  description: 'Cash / stock / debt consideration, purchase accounting, phased synergies and pro forma EPS impact.',
  keywords: [[/accretion|dilution|accretive|dilutive|merger model|m&a model|acquisition of|acquire|takeover|pro forma eps/g, 3]],
  unit: 'm',
  fields,
  datasets: [],
  build(p, _d, ctx) {
    const n = 5;
    const cols = ['Y1', 'Y2', 'Y3', 'Y4', 'Y5'];
    const stockPct = Math.max(0, Math.min(1, p.stockPct));
    const cashPct = Math.max(0, Math.min(1 - stockPct, p.cashPct));
    const debtPct = 1 - stockPct - cashPct;
    const PP = p.tgtPrice * (1 + p.premium) * p.tgtShares;
    const stockIssued = PP * stockPct;
    const cashUsed = PP * cashPct;
    const newDebt = PP * debtPct;
    const newShares = stockIssued / p.acqPrice;
    const pfShares = p.acqShares + newShares;
    const ownership = newShares / pfShares;
    const excess = PP - p.tgtBook;
    const intang = excess * p.allocPct;
    const goodwill = excess - intang;
    const amort = intang / p.life;
    const finCostAT = (newDebt * p.costDebt + cashUsed * p.cashYield) * (1 - p.taxRate);
    const amortAT = amort * (1 - p.taxRate);
    const z = () => new Array(n).fill(0);
    const aNI = z(), tNI = z(), phase = z(), syn = z(), integ = z(), synAT = z(), pfNI = z(), aEPS = z(), pfEPS = z(), acc = z(), accPct = z(), be = z();
    const phases = [p.phase1, p.phase2, p.phase3, p.phase4, p.phase5];
    const integs = [p.integ1, p.integ2, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      aNI[i] = p.acqNI * Math.pow(1 + p.acqGrowth, i + 1);
      tNI[i] = p.tgtNI * Math.pow(1 + p.tgtGrowth, i + 1);
      phase[i] = phases[i];
      syn[i] = p.syn * phase[i];
      integ[i] = integs[i];
      synAT[i] = (syn[i] - integ[i]) * (1 - p.taxRate);
      pfNI[i] = aNI[i] + tNI[i] + synAT[i] - finCostAT - amortAT;
      aEPS[i] = aNI[i] / p.acqShares;
      pfEPS[i] = pfNI[i] / pfShares;
      acc[i] = pfEPS[i] - aEPS[i];
      accPct[i] = acc[i] / aEPS[i];
      const noSyn = pfNI[i] - syn[i] * (1 - p.taxRate);
      be[i] = Math.max(0, (aEPS[i] * pfShares - noSyn) / (1 - p.taxRate));
    }
    const accOf = (over: Record<string, number>) => accretion.build({ ...p, ...over }, _d, { ...ctx, noSens: true }).valuation.find((k) => k.id === 'acc3')!.value;
    const sens = ctx.noSens
      ? undefined
      : sensGrid({
          title: 'Year-3 EPS accretion: % stock consideration vs offer premium',
          rowLabel: '% stock',
          colLabel: 'Offer premium',
          rowVals: [0, 0.25, 0.5, 0.75, 1],
          colVals: around(p.premium, 0.1),
          rowFmt: 'pct',
          colFmt: 'pct',
          fmt: 'pct',
          baseRow: 2,
          eval: (r, c) => accOf({ stockPct: r, cashPct: Math.min(p.cashPct, 1 - r), premium: c }),
        });
    const schedules = [
      {
        id: 'ad',
        title: 'Pro Forma EPS Accretion / Dilution',
        columns: cols,
        rows: [
          R('aNI', 'Acquirer standalone net income', aNI, 'cur', { f: (c) => `{p.acqNI}*(1+{p.acqGrowth})^${c + 1}` }),
          R('tNI', 'Target standalone net income', tNI, 'cur', { f: (c) => `{p.tgtNI}*(1+{p.tgtGrowth})^${c + 1}` }),
          R('phase', 'Synergy phasing', phase, 'pct', { f: (c) => `{p.phase${c + 1}}` }),
          R('syn', 'Pre-tax synergies realised', syn, 'cur', { f: '{p.syn}*{phase}' }),
          R('integ', 'Integration costs (pre-tax)', integ, 'cur', { f: (c) => (c === 0 ? '{p.integ1}' : c === 1 ? '{p.integ2}' : null) }),
          R('synAT', 'After-tax net synergies', synAT, 'cur', { f: '({syn}-{integ})*(1-{p.taxRate})' }),
          R('fin', 'After-tax financing cost (new debt + foregone interest)', new Array(n).fill(finCostAT), 'cur', { f: '({kv.newDebt}*{p.costDebt}+{kv.cashUsed}*{p.cashYield})*(1-{p.taxRate})' }),
          R('amort', 'After-tax intangible amortisation', new Array(n).fill(amortAT), 'cur', { f: '{kv.amort}*(1-{p.taxRate})' }),
          R('pfNI', 'Pro forma net income', pfNI, 'cur', { bold: true, f: '{aNI}+{tNI}+{synAT}-{fin}-{amort}' }),
          R('aEPS', 'Acquirer standalone EPS', aEPS, 'price', { f: '{aNI}/{p.acqShares}' }),
          R('pfEPS', 'Pro forma EPS', pfEPS, 'price', { bold: true, f: '{pfNI}/{kv.pfShares}' }),
          R('acc', 'EPS accretion / (dilution)', acc, 'price', { f: '{pfEPS}-{aEPS}' }),
          R('accPct', 'EPS accretion / (dilution) %', accPct, 'pct', { bold: true, f: '{acc}/{aEPS}' }),
          R('be', 'Breakeven pre-tax synergies', be, 'cur', { f: 'MAX(0,({aEPS}*{kv.pfShares}-({pfNI}-{syn}*(1-{p.taxRate})))/(1-{p.taxRate}))' }),
        ],
      },
    ];
    const valuation = [
      K('stockPct', 'Stock consideration %', stockPct, 'pct', 'MAX(0,MIN(1,{p.stockPct}))', 'Consideration'),
      K('cashPctEff', 'Cash consideration %', cashPct, 'pct', 'MAX(0,MIN(1-{kv.stockPct},{p.cashPct}))', 'Consideration'),
      K('debtPct', 'New debt consideration %', debtPct, 'pct', '1-{kv.stockPct}-{kv.cashPctEff}', 'Consideration'),
      K('pp', 'Equity purchase price', PP, 'cur', '{p.tgtPrice}*(1+{p.premium})*{p.tgtShares}', 'Consideration'),
      K('stockIssued', 'Stock issued', stockIssued, 'cur', '{kv.pp}*{kv.stockPct}', 'Consideration'),
      K('cashUsed', 'Cash used', cashUsed, 'cur', '{kv.pp}*{kv.cashPctEff}', 'Consideration'),
      K('newDebt', 'New debt raised', newDebt, 'cur', '{kv.pp}*{kv.debtPct}', 'Consideration'),
      K('newShares', 'New acquirer shares issued (m)', newShares, 'num', '{kv.stockIssued}/{p.acqPrice}', 'Consideration'),
      K('pfShares', 'Pro forma shares (m)', pfShares, 'num', '{p.acqShares}+{kv.newShares}', 'Consideration'),
      K('own', 'Target holders ownership of combined company', ownership, 'pct', '{kv.newShares}/{kv.pfShares}', 'Consideration'),
      K('excess', 'Purchase price in excess of net identifiable assets', excess, 'cur', '{kv.pp}-{p.tgtBook}', 'Purchase accounting'),
      K('intang', 'Amortisable intangibles', intang, 'cur', '{kv.excess}*{p.allocPct}', 'Purchase accounting'),
      K('gw', 'Goodwill created', goodwill, 'cur', '{kv.excess}-{kv.intang}', 'Purchase accounting'),
      K('amort', 'Annual intangible amortisation (pre-tax)', amort, 'cur', '{kv.intang}/{p.life}', 'Purchase accounting'),
      K('acc1', 'Year-1 EPS accretion', accPct[0], 'pct', '{accPct@0}', 'Accretion'),
      K('acc3', 'Year-3 EPS accretion', accPct[2], 'pct', '{accPct@2}', 'Accretion'),
      K('acc5', 'Year-5 EPS accretion', accPct[4], 'pct', '{accPct@4}', 'Accretion'),
      K('be1', 'Year-1 breakeven pre-tax synergies', be[0], 'cur', '{be@0}', 'Accretion'),
    ];
    const cur = ctx.currency;
    const sign = (v: number) => (v >= 0 ? 'accretive' : 'dilutive');
    return {
      kpis: [
        KP('Year-1 EPS accretion', accPct[0], 'pct', '{kv.acc1}', sign(accPct[0])),
        KP('Year-3 EPS accretion', accPct[2], 'pct', '{kv.acc3}', sign(accPct[2])),
        KP('Equity purchase price', PP, 'cur', '{kv.pp}', `${pc(p.premium, 0)} premium`),
        KP('Goodwill created', goodwill, 'cur', '{kv.gw}'),
        KP('Breakeven synergies (Y1)', be[0], 'cur', '{kv.be1}', 'pre-tax'),
        KP('Target holders ownership', ownership, 'pct', '{kv.own}'),
      ],
      schedules,
      valuation,
      sens,
      charts: [
        {
          id: 'proj', title: 'Standalone vs pro forma EPS and accretion', kind: 'combo', categories: cols, fmt: 'price', secondaryFmt: 'pct',
          series: [
            { name: 'Standalone EPS', values: aEPS, type: 'bar' },
            { name: 'Pro forma EPS', values: pfEPS, type: 'bar' },
            { name: 'Accretion %', values: accPct, type: 'line', secondary: true },
          ],
        },
        { id: 'mix', title: 'Consideration mix', kind: 'bar', categories: ['Stock', 'Cash', 'New debt'], fmt: 'cur', series: [{ name: 'Amount', values: [stockIssued, cashUsed, newDebt] }] },
        { id: 'syn', title: 'Synergies vs breakeven', kind: 'bar', categories: cols, fmt: 'cur', series: [{ name: 'Realised synergies', values: syn }, { name: 'Breakeven synergies', values: be }] },
      ],
      commentary: {
        headline: `The deal is ${sign(accPct[0])} by ${pc(Math.abs(accPct[0]))} in Year 1 and ${pc(Math.abs(accPct[2]))} ${sign(accPct[2])} in Year 3`,
        situation: `The acquirer offers ${money(PP, cur)} for the target (${pc(p.premium, 0)} premium), paid ${pc(stockPct, 0)} in stock, ${pc(cashPct, 0)} from cash and ${pc(debtPct, 0)} from new debt.`,
        complication: `Issuing ${newShares.toFixed(1)}m shares gives target holders ${pc(ownership)} of the combined company, and ${money(amortAT + finCostAT, cur)} of after-tax financing and amortisation cost must be covered by earnings and synergies.`,
        resolution: `Phased synergies of up to ${money(p.syn, cur)} take EPS impact to ${pc(accPct[4])} by Year 5; Year-1 breakeven needs ${money(be[0], cur)} of pre-tax synergies.`,
        recommendations: [
          { title: 'Rebalance the consideration mix', detail: 'Use the stock vs premium grid to find the mix that clears Year-1 breakeven.' },
          { title: 'Front-load synergy delivery', detail: `Each ${money(10, cur)} of early pre-tax synergies adds about ${cur} ${((10 * (1 - p.taxRate)) / pfShares).toFixed(3)} to pro forma EPS.` },
          { title: 'Fund with debt where capacity allows', detail: `Debt costs ${pc(p.costDebt * (1 - p.taxRate))} after tax, below the acquirer's earnings yield.` },
        ],
        risks: [
          { risk: 'Synergy shortfall', mitigant: 'Track the synergy bridge monthly and gate integration spend to delivery.' },
          { risk: 'Acquirer share price falls before closing', mitigant: 'Use a collar or fixed-value exchange ratio.' },
          { risk: 'Integration costs overrun', mitigant: 'Appoint an integration office with a contingency of 20%.' },
        ],
      },
      deck: {
        projTitle: 'Pro forma earnings and EPS accretion',
        projTable: {
          columns: cols,
          rows: [
            { label: 'Pro forma net income', values: pfNI, fmt: 'cur', bold: true },
            { label: 'Standalone EPS', values: aEPS, fmt: 'price' },
            { label: 'Pro forma EPS', values: pfEPS, fmt: 'price' },
            { label: 'Accretion / (dilution) %', values: accPct, fmt: 'pct', bold: true },
          ],
        },
        cashTitle: 'Financing mix and purchase accounting',
        coverage: [
          { label: 'Stock issued', value: stockIssued, fmt: 'cur' },
          { label: 'New debt raised', value: newDebt, fmt: 'cur' },
          { label: 'Goodwill created', value: goodwill, fmt: 'cur' },
          { label: 'Annual intangible amortisation', value: amort, fmt: 'cur' },
        ],
        valuationTitle: 'Accretion sensitivity and breakeven synergies',
      },
    };
  },
};
