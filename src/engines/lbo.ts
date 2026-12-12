import type { EngineDef, FieldDef } from '../types/models';
import { KP, K, R, around, fromCol, irr, sensGrid, yearCols } from './common';
import { money, mx, pc } from '../utils/format';

const fields: FieldDef[] = [
  { key: 'revenue0', label: 'LTM revenue', group: 'Operating', fmt: 'cur', def: 600, entity: 'revenue' },
  { key: 'growth', label: 'Revenue growth (p.a.)', group: 'Operating', fmt: 'pct', def: 0.07, entity: 'growth', sc: { bear: -0.04, bull: 0.02, mode: 'add' } },
  { key: 'ebitdaMargin', label: 'LTM EBITDA margin', group: 'Operating', fmt: 'pct', def: 0.25, entity: 'ebitdaMargin', sc: { bear: -0.02, bull: 0.01, mode: 'add' } },
  { key: 'marginExp', label: 'Annual margin expansion', group: 'Operating', fmt: 'pct', def: 0.0025, sc: { bear: -0.0025, bull: 0.0025, mode: 'add' } },
  { key: 'daPct', label: 'D&A (% revenue)', group: 'Operating', fmt: 'pct', def: 0.04, entity: 'daPct' },
  { key: 'capexPct', label: 'Capex (% revenue)', group: 'Operating', fmt: 'pct', def: 0.04, entity: 'capexPct' },
  { key: 'nwcPct', label: 'NWC (% incremental revenue)', group: 'Operating', fmt: 'pct', def: 0.08, entity: 'nwcPct' },
  { key: 'taxRate', label: 'Tax rate', group: 'Operating', fmt: 'pct', def: 0.25, entity: 'taxRate' },
  { key: 'entryMultiple', label: 'Entry EV / EBITDA', group: 'Transaction', fmt: 'x', def: 10, entity: 'entryMultiple' },
  { key: 'exitMultiple', label: 'Exit EV / EBITDA', group: 'Transaction', fmt: 'x', def: 10.5, entity: 'exitMultiple', sc: { bear: -1.5, bull: 1, mode: 'add' } },
  { key: 'exitYear', label: 'Exit year (3 to 5)', group: 'Transaction', fmt: 'int', def: 5, entity: 'holdYears' },
  { key: 'feesPct', label: 'Transaction fees (% EV)', group: 'Transaction', fmt: 'pct', def: 0.03 },
  { key: 'minCash', label: 'Minimum cash funded at close', group: 'Transaction', fmt: 'cur', def: 20 },
  { key: 'rollover', label: 'Management rollover (% of equity)', group: 'Transaction', fmt: 'pct', def: 0.05 },
  { key: 'debtPct', label: 'Total debt (% of entry EV)', group: 'Financing', fmt: 'pct', def: 0.6, entity: 'debtPct' },
  { key: 'mezzShare', label: 'Mezzanine share of total debt', group: 'Financing', fmt: 'pct', def: 0.3 },
  { key: 'seniorRate', label: 'Senior interest rate', group: 'Financing', fmt: 'pct', def: 0.075, entity: 'interestRate', sc: { bear: 0.01, bull: -0.005, mode: 'add' } },
  { key: 'mezzRate', label: 'Mezzanine cash interest', group: 'Financing', fmt: 'pct', def: 0.11 },
  { key: 'mezzPik', label: 'Mezzanine PIK interest', group: 'Financing', fmt: 'pct', def: 0.02 },
  { key: 'amort', label: 'Senior mandatory amortisation (% original)', group: 'Financing', fmt: 'pct', def: 0.05 },
  { key: 'sweep', label: 'Cash sweep (% of excess cash)', group: 'Financing', fmt: 'pct', def: 1 },
];

export const lbo: EngineDef = {
  id: 'lbo',
  label: 'Leveraged Buyout (LBO)',
  short: 'LBO',
  description: 'Sources and uses, senior and mezzanine tranches, mandatory amortisation plus cash sweep, sponsor IRR and MOIC.',
  keywords: [[/lbo|leveraged buy ?out|buyout|sponsor returns?|private equity|sponsor irr|moic/g, 3.5]],
  unit: 'm',
  fields,
  datasets: [],
  build(p, _d, ctx) {
    const n = 5;
    const ey = Math.min(5, Math.max(1, Math.round(p.exitYear)));
    const cols = yearCols(n);
    const z = () => new Array(n + 1).fill(0);
    const t = z(), rev = z(), mar = z(), ebitda = z(), da = z(), ebit = z(), iS = z(), iM = z(), pik = z(), ebt = z(), tax = z(), ni = z();
    const capex = z(), dnwc = z(), fcf = z(), mand = z(), avail = z(), sweep = z(), sen = z(), mez = z(), cash = z(), cf = z(), lev = z(), nd = z();
    const ebitda0 = p.revenue0 * p.ebitdaMargin;
    const EV = ebitda0 * p.entryMultiple;
    const fees = EV * p.feesPct;
    const uses = EV + fees + p.minCash;
    const seniorInit = p.debtPct * EV * (1 - p.mezzShare);
    const mezzInit = p.debtPct * EV * p.mezzShare;
    const equity = uses - seniorInit - mezzInit;
    const sponsorEq = equity * (1 - p.rollover);
    const mgmtEq = equity * p.rollover;
    rev[0] = p.revenue0; sen[0] = seniorInit; mez[0] = mezzInit; cash[0] = p.minCash;
    for (let i = 0; i <= n; i++) {
      t[i] = i;
      mar[i] = p.ebitdaMargin + p.marginExp * i;
      if (i > 0) rev[i] = rev[i - 1] * (1 + p.growth);
      ebitda[i] = rev[i] * mar[i];
      da[i] = rev[i] * p.daPct;
      ebit[i] = ebitda[i] - da[i];
      if (i > 0) {
        iS[i] = sen[i - 1] * p.seniorRate;
        iM[i] = mez[i - 1] * p.mezzRate;
        pik[i] = mez[i - 1] * p.mezzPik;
        ebt[i] = ebit[i] - iS[i] - iM[i] - pik[i];
        tax[i] = Math.max(0, ebt[i]) * p.taxRate;
        ni[i] = ebt[i] - tax[i];
        capex[i] = rev[i] * p.capexPct;
        dnwc[i] = p.nwcPct * (rev[i] - rev[i - 1]);
        fcf[i] = ni[i] + da[i] + pik[i] - capex[i] - dnwc[i];
        mand[i] = Math.min(sen[i - 1], seniorInit * p.amort);
        avail[i] = Math.max(0, cash[i - 1] + fcf[i] - mand[i] - p.minCash);
        sweep[i] = Math.min(sen[i - 1] - mand[i], p.sweep * avail[i]);
        sen[i] = sen[i - 1] - mand[i] - sweep[i];
        mez[i] = mez[i - 1] + pik[i];
        cash[i] = cash[i - 1] + fcf[i] - mand[i] - sweep[i];
      }
      nd[i] = sen[i] + mez[i] - cash[i];
      lev[i] = nd[i] / ebitda[i];
    }
    const evExit = ebitda[ey] * p.exitMultiple;
    const ndExit = nd[ey];
    const exitEq = evExit - ndExit;
    const proceeds = exitEq * (1 - p.rollover);
    for (let i = 0; i <= n; i++) cf[i] = i === 0 ? -sponsorEq : i === ey ? proceeds : 0;
    const moic = proceeds / sponsorEq;
    const sponsorIrr = irr(cf);
    const ebitdaGrowthV = (ebitda[ey] - ebitda0) * p.entryMultiple;
    const multExpV = (p.exitMultiple - p.entryMultiple) * ebitda[ey];
    const ndEntry = seniorInit + mezzInit - p.minCash;
    const deleverV = ndEntry - ndExit;
    const gain = exitEq - equity;
    const entryLev = (seniorInit + mezzInit) / ebitda0;

    const run = (over: Record<string, number>) => lbo.build({ ...p, ...over }, _d, { ...ctx, noSens: true });
    const irrOf = (over: Record<string, number>) => run(over).valuation.find((k) => k.id === 'irr')!.value;
    const sens = ctx.noSens
      ? undefined
      : sensGrid({
          title: 'Sponsor IRR: entry multiple vs exit multiple',
          rowLabel: 'Entry EV / EBITDA',
          colLabel: 'Exit EV / EBITDA',
          rowVals: around(p.entryMultiple, 1),
          colVals: around(p.exitMultiple, 1),
          rowFmt: 'x',
          colFmt: 'x',
          fmt: 'pct',
          eval: (r, c) => irrOf({ entryMultiple: r, exitMultiple: c }),
        });
    let football: { label: string; low: number; high: number; mid?: number }[] | undefined;
    if (!ctx.noSens) {
      const solve = (target: number) => {
        let lo = 2, hi = 30;
        for (let k = 0; k < 40; k++) {
          const mid = (lo + hi) / 2;
          const r = irrOf({ entryMultiple: mid });
          if (!Number.isFinite(r) || r > target) lo = mid;
          else hi = mid;
        }
        return ((lo + hi) / 2) * ebitda0;
      };
      football = [
        { label: 'LBO ability to pay (25% to 20% IRR)', low: solve(0.25), high: solve(0.2), mid: solve(0.225) },
        { label: 'Exit multiple ±1.0x at entry price', low: EV, high: EV, mid: EV },
      ];
      // second bar shows how entry EV changes when targeting base IRR with exit ±1x
      const lowX = (() => { let lo = 2, hi = 30; for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; const r = irrOf({ entryMultiple: mid, exitMultiple: p.exitMultiple - 1 }); if (!Number.isFinite(r) || r > sponsorIrr) lo = mid; else hi = mid; } return ((lo + hi) / 2) * ebitda0; })();
      const highX = (() => { let lo = 2, hi = 30; for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; const r = irrOf({ entryMultiple: mid, exitMultiple: p.exitMultiple + 1 }); if (!Number.isFinite(r) || r > sponsorIrr) lo = mid; else hi = mid; } return ((lo + hi) / 2) * ebitda0; })();
      football[1] = { label: 'Entry EV holding base IRR (exit ±1.0x)', low: lowX, high: highX, mid: EV };
    }

    const w1 = (f: string) => fromCol(1, f);
    const schedules = [
      {
        id: 'ops',
        title: 'Operating Model',
        columns: cols,
        rows: [
          R('t', 'Year index', t, 'int'),
          R('rev', 'Revenue', rev, 'cur', { bold: true, f: w1('{rev[-1]}*(1+{p.growth})') }),
          R('mar', 'EBITDA margin', mar, 'pct', { f: '{p.ebitdaMargin}+{p.marginExp}*{t}' }),
          R('ebitda', 'EBITDA', ebitda, 'cur', { bold: true, f: '{rev}*{mar}' }),
          R('da', 'D&A', da, 'cur', { f: '{rev}*{p.daPct}' }),
          R('ebit', 'EBIT', ebit, 'cur', { f: '{ebitda}-{da}' }),
          R('iS', 'Senior interest', iS, 'cur', { f: w1('{sen[-1]}*{p.seniorRate}') }),
          R('iM', 'Mezzanine cash interest', iM, 'cur', { f: w1('{mez[-1]}*{p.mezzRate}') }),
          R('pik', 'Mezzanine PIK interest', pik, 'cur', { f: w1('{mez[-1]}*{p.mezzPik}') }),
          R('ebt', 'Profit before tax', ebt, 'cur', { f: w1('{ebit}-{iS}-{iM}-{pik}') }),
          R('tax', 'Tax', tax, 'cur', { f: w1('MAX(0,{ebt})*{p.taxRate}') }),
          R('ni', 'Net income', ni, 'cur', { bold: true, f: w1('{ebt}-{tax}') }),
          R('capex', 'Capex', capex, 'cur', { f: w1('{rev}*{p.capexPct}') }),
          R('dnwc', 'Increase in NWC', dnwc, 'cur', { f: w1('{p.nwcPct}*({rev}-{rev[-1]})') }),
          R('fcf', 'Free cash flow before debt repayment', fcf, 'cur', { bold: true, f: w1('{ni}+{da}+{pik}-{capex}-{dnwc}') }),
        ],
      },
      {
        id: 'debt',
        title: 'Debt Schedule, Amortisation and Cash Sweep',
        columns: cols,
        rows: [
          R('mand', 'Senior mandatory amortisation', mand, 'cur', { f: w1('MIN({sen[-1]},{kv.senior}*{p.amort})') }),
          R('avail', 'Cash available for sweep', avail, 'cur', { f: w1('MAX(0,{cash[-1]}+{fcf}-{mand}-{p.minCash})') }),
          R('sweep', 'Senior cash sweep', sweep, 'cur', { f: w1('MIN({sen[-1]}-{mand},{p.sweep}*{avail})') }),
          R('sen', 'Senior debt balance', sen, 'cur', { bold: true, f: (c) => (c === 0 ? '{kv.senior}' : '{sen[-1]}-{mand}-{sweep}') }),
          R('mez', 'Mezzanine balance (incl. PIK)', mez, 'cur', { bold: true, f: (c) => (c === 0 ? '{kv.mezz}' : '{mez[-1]}+{pik}') }),
          R('cash', 'Cash', cash, 'cur', { f: (c) => (c === 0 ? '{p.minCash}' : '{cash[-1]}+{fcf}-{mand}-{sweep}') }),
          R('nd', 'Net debt', nd, 'cur', { f: '{sen}+{mez}-{cash}' }),
          R('lev', 'Net debt / EBITDA', lev, 'x', { f: '{nd}/{ebitda}' }),
        ],
      },
      {
        id: 'ret',
        title: 'Sponsor Cash Flows',
        columns: cols,
        rows: [R('cf', 'Sponsor cash flow', cf, 'cur', { bold: true, f: 'IF({t}=0,-{kv.sponsorEq},IF({t}={p.exitYear},{kv.proceeds},0))' })],
      },
    ];
    const valuation = [
      K('ebitda0', 'LTM EBITDA at entry', ebitda0, 'cur', '{ebitda@first}', 'Sources & Uses'),
      K('ev', 'Entry enterprise value', EV, 'cur', '{kv.ebitda0}*{p.entryMultiple}', 'Sources & Uses'),
      K('fees', 'Transaction fees', fees, 'cur', '{kv.ev}*{p.feesPct}', 'Sources & Uses'),
      K('cashFund', 'Cash funded to balance sheet', p.minCash, 'cur', '{p.minCash}', 'Sources & Uses'),
      K('uses', 'Total uses', uses, 'cur', '{kv.ev}+{kv.fees}+{kv.cashFund}', 'Sources & Uses'),
      K('senior', 'Senior debt', seniorInit, 'cur', '{p.debtPct}*{kv.ev}*(1-{p.mezzShare})', 'Sources & Uses'),
      K('mezz', 'Mezzanine debt', mezzInit, 'cur', '{p.debtPct}*{kv.ev}*{p.mezzShare}', 'Sources & Uses'),
      K('equity', 'Total equity (sponsor + management)', equity, 'cur', '{kv.uses}-{kv.senior}-{kv.mezz}', 'Sources & Uses'),
      K('sponsorEq', 'Sponsor equity cheque', sponsorEq, 'cur', '{kv.equity}*(1-{p.rollover})', 'Sources & Uses'),
      K('mgmtEq', 'Management rollover', mgmtEq, 'cur', '{kv.equity}*{p.rollover}', 'Sources & Uses'),
      K('entryLev', 'Total debt / LTM EBITDA at entry', entryLev, 'x', '({kv.senior}+{kv.mezz})/{kv.ebitda0}', 'Sources & Uses'),
      K('evExit', 'Exit enterprise value', evExit, 'cur', '{p.exitMultiple}*INDEX({ebitda:*},{p.exitYear}+1)', 'Exit'),
      K('ndExit', 'Net debt at exit', ndExit, 'cur', 'INDEX({nd:*},{p.exitYear}+1)', 'Exit'),
      K('exitEq', 'Exit equity value (100%)', exitEq, 'cur', '{kv.evExit}-{kv.ndExit}', 'Exit'),
      K('proceeds', 'Sponsor exit proceeds', proceeds, 'cur', '{kv.exitEq}*(1-{p.rollover})', 'Exit'),
      K('moic', 'Sponsor MOIC', moic, 'x', '{kv.proceeds}/{kv.sponsorEq}', 'Returns'),
      K('irr', 'Sponsor IRR', sponsorIrr, 'pct', 'IRR({cf:*})', 'Returns'),
      K('vcEbitda', 'Value creation: EBITDA growth', ebitdaGrowthV, 'cur', '(INDEX({ebitda:*},{p.exitYear}+1)-{kv.ebitda0})*{p.entryMultiple}', 'Value bridge'),
      K('vcMult', 'Value creation: multiple expansion', multExpV, 'cur', '({p.exitMultiple}-{p.entryMultiple})*INDEX({ebitda:*},{p.exitYear}+1)', 'Value bridge'),
      K('vcDebt', 'Value creation: net debt reduction', deleverV, 'cur', '({kv.senior}+{kv.mezz}-{p.minCash})-{kv.ndExit}', 'Value bridge'),
      K('vcFees', 'Value leakage: transaction fees', -fees, 'cur', '-{kv.fees}', 'Value bridge'),
      K('vcTotal', 'Total equity value created', gain, 'cur', '{kv.vcEbitda}+{kv.vcMult}+{kv.vcDebt}+{kv.vcFees}', 'Value bridge'),
    ];
    const cur = ctx.currency;
    return {
      kpis: [
        KP('Sponsor IRR', sponsorIrr, 'pct', '{kv.irr}', `exit Y${ey}`),
        KP('Sponsor MOIC', moic, 'x', '{kv.moic}'),
        KP('Entry EV', EV, 'cur', '{kv.ev}', `${mx(p.entryMultiple)} EBITDA`),
        KP('Sponsor equity', sponsorEq, 'cur', '{kv.sponsorEq}'),
        KP('Entry leverage', entryLev, 'x', '{kv.entryLev}', 'debt / EBITDA'),
        KP('Net leverage at exit', lev[ey], 'x', undefined, `Y${ey}`),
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
          id: 'debt', title: 'Debt paydown and leverage', kind: 'combo', categories: cols, fmt: 'cur', secondaryFmt: 'x',
          series: [
            { name: 'Senior', values: sen, type: 'bar' },
            { name: 'Mezzanine', values: mez, type: 'bar' },
            { name: 'Net debt / EBITDA', values: lev, type: 'line', secondary: true },
          ],
        },
        {
          id: 'bridge', title: 'Equity value creation bridge', kind: 'waterfall', fmt: 'cur',
          categories: ['Equity invested (total)', 'EBITDA growth', 'Multiple expansion', 'Debt reduction', 'Fees', 'Exit equity (total)'],
          series: [{ name: 'Value', values: [equity, ebitdaGrowthV, multExpV, deleverV, -fees, 0] }],
        },
      ],
      commentary: {
        headline: `${pc(sponsorIrr)} IRR and ${mx(moic)} MOIC on a ${money(sponsorEq, cur)} sponsor cheque at ${mx(p.entryMultiple)} entry`,
        situation: `A sponsor acquires a business with ${money(ebitda0, cur)} LTM EBITDA for ${money(EV, cur)} EV, funded with ${money(seniorInit + mezzInit, cur)} of debt (${mx(entryLev)}) and ${money(equity, cur)} of equity.`,
        complication: `Returns depend on holding margins while the senior tranche amortises: net leverage must fall from ${mx(entryLev)} to ${mx(lev[ey])} by exit and the ${pc(p.mezzRate + p.mezzPik)} mezzanine cost compounds in the meantime.`,
        resolution: `EBITDA grows to ${money(ebitda[ey], cur)}; a ${mx(p.exitMultiple)} exit returns ${money(proceeds, cur)} to the sponsor. EBITDA growth contributes ${money(ebitdaGrowthV, cur)}, multiple change ${money(multExpV, cur)} and deleveraging ${money(deleverV, cur)}.`,
        recommendations: [
          { title: 'Underwrite to operations, not multiple', detail: `${pc(ebitdaGrowthV / (gain + fees || 1), 0)} of value creation comes from EBITDA growth.` },
          { title: 'Hold leverage headroom', detail: `Net leverage falls to ${mx(lev[ey])}; keep covenant headroom above 25%.` },
          { title: 'Set a price discipline', detail: 'Use the entry vs exit heatmap to cap the bid at the multiple that still clears the hurdle.' },
        ],
        risks: [
          { risk: 'Exit multiple contraction', mitigant: 'Underwrite flat multiples and test a one-turn compression.' },
          { risk: 'Growth or margin shortfall', mitigant: 'Build a 100-day plan with named owners for margin levers.' },
          { risk: 'Interest-rate increase on floating senior debt', mitigant: 'Hedge 50-75% of senior debt for the first three years.' },
        ],
      },
      deck: {
        projTitle: 'Operating trajectory and debt paydown',
        projTable: {
          columns: cols,
          rows: [
            { label: 'Revenue', values: rev, fmt: 'cur', bold: true },
            { label: 'EBITDA', values: ebitda, fmt: 'cur' },
            { label: 'Free cash flow', values: fcf, fmt: 'cur' },
            { label: 'Net debt / EBITDA', values: lev, fmt: 'x' },
          ],
        },
        cashTitle: 'Capital structure and deleveraging',
        coverage: [
          { label: 'Entry leverage', value: entryLev, fmt: 'x' },
          { label: 'Net leverage at exit', value: lev[ey], fmt: 'x' },
          { label: 'Sponsor equity', value: sponsorEq, fmt: 'cur' },
          { label: 'Senior repaid by exit', value: seniorInit - sen[ey], fmt: 'cur' },
        ],
        valuationTitle: 'Sponsor returns and ability to pay',
      },
    };
  },
};
