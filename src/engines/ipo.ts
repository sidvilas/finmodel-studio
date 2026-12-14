import type { EngineDef, FieldDef } from '../types/models';
import { KP, K, R, around, sensGrid } from './common';
import { money, mx, pc } from '../utils/format';

const fields: FieldDef[] = [
  { key: 'ebitda', label: 'Forward (NTM) EBITDA', group: 'Valuation', fmt: 'cur', def: 120, entity: 'ebitda' },
  { key: 'basis', label: 'Valuation basis: 0 = peer EBITDA multiple, 1 = peer revenue multiple (use 1 for loss-making companies)', group: 'Valuation', fmt: 'int', def: 0 },
  { key: 'revenue', label: 'Forward (NTM) revenue, used when the basis is 1', group: 'Valuation', fmt: 'cur', def: 1000, entity: 'revenue' },
  { key: 'revMultiple', label: 'Peer EV / revenue multiple, used when the basis is 1', group: 'Valuation', fmt: 'x', def: 6, sc: { bear: -1, bull: 0.75, mode: 'add' } },
  { key: 'peerMultiple', label: 'Peer EV / EBITDA multiple', group: 'Valuation', fmt: 'x', def: 12, entity: 'peerMultiple', sc: { bear: -2, bull: 1.5, mode: 'add' } },
  { key: 'discount', label: 'IPO discount', group: 'Valuation', fmt: 'pct', def: 0.15, entity: 'ipoDiscount', sc: { bear: 0.05, bull: -0.03, mode: 'add' } },
  { key: 'netDebt', label: 'Pre-IPO net debt', group: 'Capital structure', fmt: 'cur', def: 150, entity: 'netDebt' },
  { key: 'preShares', label: 'Pre-IPO shares (m)', group: 'Capital structure', fmt: 'num', def: 100, entity: 'shares' },
  { key: 'primaryRaise', label: 'Primary raise (gross, base deal)', group: 'Offering', fmt: 'cur', def: 300 },
  { key: 'secondaryShares', label: 'Secondary shares sold by existing holders (m)', group: 'Offering', fmt: 'num', def: 15 },
  { key: 'greenshoe', label: 'Greenshoe (% of base deal)', group: 'Offering', fmt: 'pct', def: 0.15 },
  { key: 'feePct', label: 'Underwriting gross spread', group: 'Offering', fmt: 'pct', def: 0.05 },
  { key: 'otherCosts', label: 'Other offering expenses', group: 'Offering', fmt: 'cur', def: 6 },
  { key: 'range', label: 'Price range (± around mid)', group: 'Offering', fmt: 'pct', def: 0.1 },
  { key: 'pop', label: 'Assumed first-day price change', group: 'Offering', fmt: 'pct', def: 0.12 },
];

export const ipo: EngineDef = {
  id: 'ipo',
  label: 'IPO Valuation & Pricing',
  short: 'IPO',
  description: 'Peer-multiple valuation, IPO discount, primary vs secondary dilution, underwriting fees and net proceeds.',
  keywords: [[/\bipo\b|initial public offering|listing|go public|flotation|public offering|bookbuild|pricing range/g, 3.5]],
  unit: 'm',
  fields,
  datasets: [],
  build(p, _d, ctx) {
    const rb = p.basis === 1;
    const base = rb ? p.revenue : p.ebitda;
    const mult = rb ? p.revMultiple : p.peerMultiple;
    const mname = rb ? 'revenue' : 'EBITDA';
    const fairEV = base * mult;
    const fairEq = fairEV - p.netDebt;
    const offerEq = fairEq * (1 - p.discount);
    const priceMid = offerEq / p.preShares;
    const px = [priceMid * (1 - p.range), priceMid, priceMid * (1 + p.range)];
    const cols = ['Low', 'Mid', 'High'];
    const A: Record<string, number[]> = {};
    for (const k of ['price', 'primGross', 'secGross', 'shoeGross', 'totPrimary', 'dealSize', 'newShares', 'secShares', 'fees', 'netProceeds', 'sellerProceeds', 'postShares', 'mcap', 'pfNetDebt', 'ev', 'evEbitda', 'dilution', 'float', 'day1']) A[k] = [0, 0, 0];
    px.forEach((price, i) => {
      A.price[i] = price;
      A.primGross[i] = p.primaryRaise;
      A.secShares[i] = p.secondaryShares;
      A.secGross[i] = p.secondaryShares * price;
      A.shoeGross[i] = p.greenshoe * (A.primGross[i] + A.secGross[i]);
      A.totPrimary[i] = A.primGross[i] + A.shoeGross[i];
      A.dealSize[i] = A.totPrimary[i] + A.secGross[i];
      A.newShares[i] = A.totPrimary[i] / price;
      A.fees[i] = p.feePct * A.dealSize[i];
      A.netProceeds[i] = A.totPrimary[i] - p.feePct * A.totPrimary[i] - p.otherCosts;
      A.sellerProceeds[i] = A.secGross[i] * (1 - p.feePct);
      A.postShares[i] = p.preShares + A.newShares[i];
      A.mcap[i] = price * A.postShares[i];
      A.pfNetDebt[i] = p.netDebt - A.netProceeds[i];
      A.ev[i] = A.mcap[i] + A.pfNetDebt[i];
      A.evEbitda[i] = A.ev[i] / base;
      A.dilution[i] = A.newShares[i] / A.postShares[i];
      A.float[i] = (A.newShares[i] + A.secShares[i]) / A.postShares[i];
      A.day1[i] = A.mcap[i] * (1 + p.pop);
    });
    const colF = (lo: string, mid: string, hi: string) => (c: number) => (c === 0 ? lo : c === 1 ? mid : hi);
    const schedules = [
      {
        id: 'ipo',
        title: 'IPO Pricing and Proceeds (price range)',
        columns: cols,
        rows: [
          R('price', 'Offer price per share', A.price, 'price', { bold: true, f: colF('{kv.priceMid}*(1-{p.range})', '{kv.priceMid}', '{kv.priceMid}*(1+{p.range})') }),
          R('primGross', 'Primary proceeds (base deal, gross)', A.primGross, 'cur', { f: '{p.primaryRaise}' }),
          R('secShares', 'Secondary shares sold (m)', A.secShares, 'num', { f: '{p.secondaryShares}' }),
          R('secGross', 'Secondary proceeds (gross)', A.secGross, 'cur', { f: '{secShares}*{price}' }),
          R('shoeGross', 'Greenshoe (primary, gross)', A.shoeGross, 'cur', { f: '{p.greenshoe}*({primGross}+{secGross})' }),
          R('totPrimary', 'Total primary proceeds (gross)', A.totPrimary, 'cur', { f: '{primGross}+{shoeGross}' }),
          R('dealSize', 'Total deal size', A.dealSize, 'cur', { bold: true, f: '{totPrimary}+{secGross}' }),
          R('newShares', 'New primary shares issued (m)', A.newShares, 'num', { f: '{totPrimary}/{price}' }),
          R('fees', 'Underwriting fees (total)', A.fees, 'cur', { f: '{p.feePct}*{dealSize}' }),
          R('netProceeds', 'Net primary proceeds to company', A.netProceeds, 'cur', { bold: true, f: '{totPrimary}*(1-{p.feePct})-{p.otherCosts}' }),
          R('sellerProceeds', 'Net secondary proceeds to sellers', A.sellerProceeds, 'cur', { f: '{secGross}*(1-{p.feePct})' }),
          R('postShares', 'Post-money shares (m)', A.postShares, 'num', { f: '{p.preShares}+{newShares}' }),
          R('mcap', 'Post-money market capitalisation', A.mcap, 'cur', { bold: true, f: '{price}*{postShares}' }),
          R('pfNetDebt', 'Pro forma net debt', A.pfNetDebt, 'cur', { f: '{p.netDebt}-{netProceeds}' }),
          R('ev', 'Post-IPO enterprise value', A.ev, 'cur', { f: '{mcap}+{pfNetDebt}' }),
          R('evEbitda', `Post-IPO EV / forward ${mname}`, A.evEbitda, 'x', { f: rb ? '{ev}/{p.revenue}' : '{ev}/{p.ebitda}' }),
          R('dilution', 'Dilution to existing holders (primary)', A.dilution, 'pct', { f: '{newShares}/{postShares}' }),
          R('float', 'Free float', A.float, 'pct', { f: '({newShares}+{secShares})/{postShares}' }),
          R('day1', 'Market cap after assumed first-day move', A.day1, 'cur', { f: '{mcap}*(1+{p.pop})' }),
        ],
      },
    ];
    const valuation = [
      K('fairEV', 'Fair enterprise value at peer multiple', fairEV, 'cur', 'IF({p.basis}=1,{p.revenue}*{p.revMultiple},{p.ebitda}*{p.peerMultiple})', 'Valuation'),
      K('fairEq', 'Fair equity value (pre-money, before discount)', fairEq, 'cur', '{kv.fairEV}-{p.netDebt}', 'Valuation'),
      K('offerEq', 'Pre-money equity value at IPO discount', offerEq, 'cur', '{kv.fairEq}*(1-{p.discount})', 'Valuation'),
      K('priceMid', 'Mid-point offer price', priceMid, 'price', '{kv.offerEq}/{p.preShares}', 'Valuation'),
      K('discAmt', 'Value left on the table to investors (discount)', fairEq - offerEq, 'cur', '{kv.fairEq}-{kv.offerEq}', 'Valuation'),
    ];
    const priceOf = (over: Record<string, number>) => ((base * (over.m ?? mult) - p.netDebt) * (1 - (over.discount ?? p.discount))) / p.preShares;
    const sens = ctx.noSens
      ? undefined
      : sensGrid({
          title: 'Mid-point offer price: IPO discount vs peer multiple',
          rowLabel: 'IPO discount',
          colLabel: rb ? 'Peer EV / revenue' : 'Peer EV / EBITDA',
          rowVals: around(p.discount, 0.05),
          colVals: around(mult, rb ? 1 : 1),
          rowFmt: 'pct',
          colFmt: 'x',
          fmt: 'price',
          f: '((IF({p.basis}=1,{p.revenue},{p.ebitda})*{c}-{p.netDebt})*(1-{r}))/{p.preShares}',
          eval: (r, c) => priceOf({ discount: r, m: c }),
        });
    const football = [
      { label: 'Peer multiple ±1.0x (fair EV)', low: base * (mult - 1), high: base * (mult + 1), mid: fairEV },
      { label: 'Offer price range (post-money EV)', low: A.ev[0], high: A.ev[2], mid: A.ev[1] },
      { label: 'Assumed first-day trading (EV)', low: A.day1[0] + A.pfNetDebt[0], high: A.day1[2] + A.pfNetDebt[2], mid: A.day1[1] + A.pfNetDebt[1] },
    ];
    const cur = ctx.currency;
    return {
      kpis: [
        KP('Mid-point offer price', priceMid, 'price', '{kv.priceMid}', cur),
        KP('Post-money market cap', A.mcap[1], 'cur', '{mcap@1}'),
        KP('Net primary proceeds', A.netProceeds[1], 'cur', '{netProceeds@1}'),
        KP('Dilution to existing holders', A.dilution[1], 'pct', '{dilution@1}'),
        KP('Free float', A.float[1], 'pct', '{float@1}'),
        KP(`Post-IPO EV / ${mname}`, A.evEbitda[1], 'x', '{evEbitda@1}'),
      ],
      schedules,
      valuation,
      sens,
      football,
      charts: [
        {
          id: 'proj', title: 'Deal size and net proceeds by price point', kind: 'combo', categories: cols, fmt: 'cur', secondaryFmt: 'price',
          series: [
            { name: 'Deal size', values: A.dealSize, type: 'bar' },
            { name: 'Net primary proceeds', values: A.netProceeds, type: 'bar' },
            { name: 'Offer price', values: A.price, type: 'line', secondary: true },
          ],
        },
        { id: 'own', title: 'Dilution and free float', kind: 'bar', categories: cols, fmt: 'pct', series: [{ name: 'Dilution', values: A.dilution }, { name: 'Free float', values: A.float }] },
        {
          id: 'bridge', title: 'Fair equity value to IPO pricing', kind: 'waterfall', fmt: 'cur',
          categories: ['Fair EV (total)', 'Net debt', 'IPO discount', 'Pre-money equity (total)'],
          series: [{ name: 'Value', values: [fairEV, -p.netDebt, -(fairEq - offerEq), 0] }],
        },
      ],
      commentary: {
        headline: `A ${cur} ${priceMid.toFixed(2)} mid-point price values the company at ${money(A.mcap[1], cur)} post-money and raises ${money(A.netProceeds[1], cur)} net`,
        situation: `Peers trade at ${mx(mult)} forward ${mname}, which on ${money(base, cur)} of ${mname} implies ${money(fairEV, cur)} EV and ${money(fairEq, cur)} of pre-money equity.`,
        complication: `A ${pc(p.discount, 0)} IPO discount, ${pc(p.feePct, 1)} underwriting spread and ${pc(A.dilution[1])} primary dilution reduce what existing holders keep.`,
        resolution: `Pricing at ${cur} ${priceMid.toFixed(2)} lifts proceeds to ${money(A.netProceeds[1], cur)} net, takes free float to ${pc(A.float[1])} and leaves the company at ${mx(A.evEbitda[1])} post-IPO EV / ${mname}.`,
        recommendations: [
          { title: 'Price to leave room for the aftermarket', detail: `The ${pc(p.discount, 0)} discount leaves ${money(fairEq - offerEq, cur)} for new investors.` },
          { title: 'Balance primary and secondary', detail: `Primary ${money(A.totPrimary[1], cur)} funds growth; secondary of ${money(A.secGross[1], cur)} provides liquidity.` },
          { title: 'Use the range to test demand', detail: `Book-build across ${cur} ${px[0].toFixed(2)} to ${px[2].toFixed(2)} and narrow with demand.` },
        ],
        risks: [
          { risk: 'Weak market window', mitigant: 'Prepare a delayed-launch option and a cornerstone investor tranche.' },
          { risk: 'Peer multiple compression', mitigant: 'Show a bear-case multiple 2 turns lower in the equity story.' },
          { risk: 'Overhang from lock-up expiry', mitigant: 'Stagger lock-up releases over 6 to 12 months.' },
        ],
      },
      deck: {
        projTitle: 'Price range, proceeds and ownership',
        projTable: {
          columns: cols,
          rows: [
            { label: 'Offer price', values: A.price, fmt: 'price', bold: true },
            { label: 'Total deal size', values: A.dealSize, fmt: 'cur' },
            { label: 'Net primary proceeds', values: A.netProceeds, fmt: 'cur' },
            { label: 'Post-money market cap', values: A.mcap, fmt: 'cur' },
            { label: 'Free float', values: A.float, fmt: 'pct' },
          ],
        },
        cashTitle: 'Use of proceeds and capital structure',
        coverage: [
          { label: 'Net primary proceeds', value: A.netProceeds[1], fmt: 'cur' },
          { label: 'Pro forma net debt', value: A.pfNetDebt[1], fmt: 'cur' },
          { label: 'Dilution (primary)', value: A.dilution[1], fmt: 'pct' },
          { label: 'Underwriting fees', value: A.fees[1], fmt: 'cur' },
        ],
        valuationTitle: 'IPO valuation range',
      },
    };
  },
};
