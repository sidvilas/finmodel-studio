import type { DatasetDef, EngineDef, FieldDef, Row } from '../types/models';
import { KP, K, R, around, getRows, num, sensGrid } from './common';
import { money, pc } from '../utils/format';

const fields: FieldDef[] = [
  { key: 'fxShock', label: 'FX shock vs reporting currency', group: 'Consolidation', fmt: 'pct', def: 0, sc: { bear: -0.08, bull: 0.04, mode: 'add' } },
  { key: 'revShock', label: 'Revenue shock (all entities)', group: 'Consolidation', fmt: 'pct', def: 0, sc: { bear: -0.07, bull: 0.06, mode: 'add' } },
  { key: 'upMargin', label: 'Unrealised profit in interco inventory (% of interco sales)', group: 'Eliminations', fmt: 'pct', def: 0.08 },
  { key: 'elimTax', label: 'Tax rate on eliminations', group: 'Eliminations', fmt: 'pct', def: 0.25, entity: 'taxRate' },
];

const datasets: DatasetDef[] = [
  {
    key: 'entities',
    label: 'Regional entities (max 4, local currency)',
    maxRows: 4,
    cols: [
      { key: 'name', label: 'Entity', fmt: 'num', text: true },
      { key: 'ccy', label: 'Local ccy', fmt: 'num', text: true },
      { key: 'fx', label: 'FX to reporting ccy', fmt: 'num2' },
      { key: 'fxPrior', label: 'Prior / budget FX', fmt: 'num2' },
      { key: 'revenue', label: 'Revenue', fmt: 'cur' },
      { key: 'cogs', label: 'COGS', fmt: 'cur' },
      { key: 'opex', label: 'Opex', fmt: 'cur' },
      { key: 'da', label: 'D&A', fmt: 'cur' },
      { key: 'interest', label: 'Interest', fmt: 'cur' },
      { key: 'taxRate', label: 'Tax rate', fmt: 'pct' },
      { key: 'icSales', label: 'Interco sales to group', fmt: 'cur' },
    ],
    rows: [
      { name: 'UAE HoldCo', ccy: 'AED', fx: 1, fxPrior: 1, revenue: 420, cogs: 250, opex: 80, da: 18, interest: 12, taxRate: 0.09, icSales: 40 },
      { name: 'India Ops', ccy: 'INR', fx: 0.044, fxPrior: 0.046, revenue: 5200, cogs: 3300, opex: 900, da: 220, interest: 90, taxRate: 0.25, icSales: 600 },
      { name: 'UK Sales', ccy: 'GBP', fx: 4.65, fxPrior: 4.55, revenue: 58, cogs: 36, opex: 12, da: 2, interest: 1, taxRate: 0.25, icSales: 5 },
      { name: 'EU Distribution', ccy: 'EUR', fx: 4.0, fxPrior: 3.95, revenue: 66, cogs: 42, opex: 13, da: 2.5, interest: 1.5, taxRate: 0.21, icSales: 8 },
    ],
  },
];

export const consolidation: EngineDef = {
  id: 'consolidation',
  label: 'Multi-Entity Consolidation',
  short: 'Consolidation',
  description: 'Up to four regional entities with FX translation and intercompany eliminations into group accounts.',
  keywords: [[/consolidat|multi[- ]entity|subsidiar|intercompany|inter-company|eliminat|fx translation|group accounts|regional entit/g, 3]],
  unit: 'm',
  fields,
  datasets,
  build(p, d, ctx) {
    const ents = getRows(d, 'entities').slice(0, 4);
    const N = Math.max(1, ents.length);
    const AGG = N, ELIM = N + 1, CON = N + 2;
    const names = ents.map((e) => String(e.name));
    const cols = [...names, 'Aggregate', 'Eliminations', 'Consolidated'];
    const T = N + 3;
    const z = () => new Array(T).fill(0);
    const A: Record<string, number[]> = {};
    for (const k of ['rev_in', 'cogs_in', 'opex_in', 'da_in', 'int_in', 'taxr', 'ic_in', 'fx0', 'fxp', 'fx', 'rev', 'cogs', 'gp', 'opex', 'ebitda', 'margin', 'da', 'ebit', 'int', 'ebt', 'tax', 'ni', 'ic']) A[k] = z();
    ents.forEach((e, i) => {
      A.rev_in[i] = num(e, 'revenue'); A.cogs_in[i] = num(e, 'cogs'); A.opex_in[i] = num(e, 'opex');
      A.da_in[i] = num(e, 'da'); A.int_in[i] = num(e, 'interest'); A.taxr[i] = num(e, 'taxRate');
      A.ic_in[i] = num(e, 'icSales'); A.fx0[i] = num(e, 'fx'); A.fxp[i] = num(e, 'fxPrior');
      A.fx[i] = A.fx0[i] * (1 + p.fxShock * (A.fx0[i] === 1 ? 0 : 1));
      A.rev[i] = A.rev_in[i] * (1 + p.revShock) * A.fx[i];
      A.cogs[i] = A.cogs_in[i] * (1 + p.revShock) * A.fx[i];
      A.opex[i] = A.opex_in[i] * A.fx[i];
      A.da[i] = A.da_in[i] * A.fx[i];
      A.int[i] = A.int_in[i] * A.fx[i];
      A.ic[i] = A.ic_in[i] * (1 + p.revShock) * A.fx[i];
    });
    const sumE = (a: number[]) => a.slice(0, N).reduce((s, x) => s + x, 0);
    for (const k of ['rev', 'cogs', 'opex', 'da', 'int', 'ic']) {
      A[k][AGG] = sumE(A[k]);
      A[k][ELIM] = 0;
    }
    A.rev[ELIM] = -A.ic[AGG];
    A.cogs[ELIM] = -A.ic[AGG] + A.ic[AGG] * p.upMargin;
    const derive = (i: number) => {
      A.gp[i] = A.rev[i] - A.cogs[i];
      A.ebitda[i] = A.gp[i] - A.opex[i];
      A.margin[i] = A.rev[i] ? A.ebitda[i] / A.rev[i] : 0;
      A.ebit[i] = A.ebitda[i] - A.da[i];
      A.ebt[i] = A.ebit[i] - A.int[i];
    };
    for (let i = 0; i < T; i++) {
      if (i === CON) {
        for (const k of ['rev', 'cogs', 'opex', 'da', 'int', 'ic']) A[k][CON] = A[k][AGG] + A[k][ELIM];
      }
      derive(i);
      if (i < N) A.tax[i] = Math.max(0, A.ebt[i]) * A.taxr[i];
      else if (i === AGG) A.tax[i] = sumE(A.tax);
      else if (i === ELIM) A.tax[i] = A.ebt[i] * p.elimTax;
      else A.tax[i] = A.tax[AGG] + A.tax[ELIM];
      A.ni[i] = A.ebt[i] - A.tax[i];
    }
    const fxEffect = ents.reduce((s, _e, i) => s + (A.ni[i] / (A.fx[i] || 1)) * (A.fx[i] - A.fxp[i]), 0);
    const nr = `0..${N - 1}`;
    // formula helpers
    const ent = (base: string, aggF?: string, elimF?: string): ((c: number) => string | null) => (c) => {
      if (c < N) return base;
      if (c === AGG) return aggF ?? 'SUM({ID:' + nr + '})';
      if (c === ELIM) return elimF ?? '0';
      return '{ID[-2]}+{ID[-1]}';
    };
    const withId = (id: string, f: (c: number) => string | null) => (c: number) => (f(c) ?? '').replace(/ID/g, id) || null;
    const inputRow = (id: string, label: string, fmt: Row['fmt']) => R(id, label, A[id], fmt);
    const entRow = (id: string, label: string, fmt: Row['fmt'], base: string, elim?: string, opts: Partial<Row> = {}) =>
      R(id, label, A[id], fmt, { ...opts, f: withId(id, ent(base, undefined, elim)) });
    const uni = (id: string, label: string, fmt: Row['fmt'], f: string, opts: Partial<Row> = {}) => R(id, label, A[id], fmt, { ...opts, f });

    const schedules = [
      {
        id: 'inputs',
        title: 'Local-Currency Inputs',
        columns: cols,
        rows: [
          inputRow('rev_in', 'Revenue (local)', 'cur'),
          inputRow('cogs_in', 'COGS (local)', 'cur'),
          inputRow('opex_in', 'Opex (local)', 'cur'),
          inputRow('da_in', 'D&A (local)', 'cur'),
          inputRow('int_in', 'Interest (local)', 'cur'),
          inputRow('taxr', 'Tax rate', 'pct'),
          inputRow('ic_in', 'Intercompany sales (local)', 'cur'),
          inputRow('fx0', 'FX rate to reporting currency', 'num2'),
          inputRow('fxp', 'Prior / budget FX rate', 'num2'),
          R('fx', 'FX rate applied (incl. shock)', A.fx, 'num2', { f: (c) => (c < N ? '{fx0}*(1+{p.fxShock}*IF({fx0}=1,0,1))' : null) }),
        ],
      },
      {
        id: 'cons',
        title: 'Translated Income Statement and Consolidation (reporting currency)',
        columns: cols,
        rows: [
          entRow('rev', 'Revenue', 'cur', '{rev_in}*(1+{p.revShock})*{fx}', '-SUM({ic:' + nr + '})', { bold: true }),
          entRow('cogs', 'COGS', 'cur', '{cogs_in}*(1+{p.revShock})*{fx}', '-SUM({ic:' + nr + '})+SUM({ic:' + nr + '})*{p.upMargin}'),
          uni('gp', 'Gross profit', 'cur', '{rev}-{cogs}', { bold: true }),
          entRow('opex', 'Operating expenses', 'cur', '{opex_in}*{fx}'),
          uni('ebitda', 'EBITDA', 'cur', '{gp}-{opex}', { bold: true }),
          uni('margin', 'EBITDA margin', 'pct', 'IF({rev}=0,0,{ebitda}/{rev})', { indent: true }),
          entRow('da', 'D&A', 'cur', '{da_in}*{fx}'),
          uni('ebit', 'EBIT', 'cur', '{ebitda}-{da}', { bold: true }),
          entRow('int', 'Interest', 'cur', '{int_in}*{fx}'),
          uni('ebt', 'Profit before tax', 'cur', '{ebit}-{int}'),
          R('tax', 'Income tax', A.tax, 'cur', {
            f: (c) => (c < N ? 'MAX(0,{ebt})*{taxr}' : c === AGG ? 'SUM({tax:' + nr + '})' : c === ELIM ? '{ebt}*{p.elimTax}' : '{tax[-2]}+{tax[-1]}'),
          }),
          uni('ni', 'Net income', 'cur', '{ebt}-{tax}', { bold: true }),
          entRow('ic', 'Memo: intercompany sales', 'cur', '{ic_in}*(1+{p.revShock})*{fx}', '0'),
        ],
      },
    ];
    const cn = CON;
    const valuation = [
      K('rev', 'Consolidated revenue', A.rev[cn], 'cur', '{rev@' + cn + '}', 'Group'),
      K('ebitda', 'Consolidated EBITDA', A.ebitda[cn], 'cur', '{ebitda@' + cn + '}', 'Group'),
      K('margin', 'Consolidated EBITDA margin', A.margin[cn], 'pct', '{ebitda@' + cn + '}/{rev@' + cn + '}', 'Group'),
      K('ni', 'Consolidated net income', A.ni[cn], 'cur', '{ni@' + cn + '}', 'Group'),
      K('icElim', 'Intercompany revenue eliminated', -A.rev[ELIM], 'cur', '-{rev@' + ELIM + '}', 'Eliminations'),
      K('upElim', 'Unrealised profit eliminated (pre-tax)', -A.ebt[ELIM], 'cur', '-{ebt@' + ELIM + '}', 'Eliminations'),
      K('fxEff', 'FX translation effect on net income vs prior rates', fxEffect, 'cur', 'SUMPRODUCT({ni:' + nr + '}/{fx:' + nr + '}*({fx:' + nr + '}-{fxp:' + nr + '}))', 'FX'),
    ];
    const sens = ctx.noSens
      ? undefined
      : sensGrid({
          title: 'Consolidated net income: FX shock vs revenue shock',
          rowLabel: 'FX shock',
          colLabel: 'Revenue shock',
          rowVals: around(p.fxShock, 0.05),
          colVals: around(p.revShock, 0.05),
          rowFmt: 'pct',
          colFmt: 'pct',
          fmt: 'cur',
          eval: (r, c) => consolidation.build({ ...p, fxShock: r, revShock: c }, d, { ...ctx, noSens: true }).valuation.find((k) => k.id === 'ni')!.value,
        });
    const cur = ctx.currency;
    const ecat = [...names, 'Group'];
    const idx = [...Array(N).keys(), CON];
    return {
      kpis: [
        KP('Consolidated revenue', A.rev[cn], 'cur', '{kv.rev}'),
        KP('Consolidated EBITDA', A.ebitda[cn], 'cur', '{kv.ebitda}', `margin ${pc(A.margin[cn])}`),
        KP('EBITDA margin', A.margin[cn], 'pct', '{kv.margin}'),
        KP('Net income', A.ni[cn], 'cur', '{kv.ni}'),
        KP('Interco eliminated', -A.rev[ELIM], 'cur', '{kv.icElim}', 'revenue'),
        KP('FX translation effect', fxEffect, 'cur', '{kv.fxEff}', 'on net income'),
      ],
      schedules,
      valuation,
      sens,
      charts: [
        {
          id: 'ent', title: 'Revenue and EBITDA by entity', kind: 'combo', categories: ecat, fmt: 'cur', secondaryFmt: 'pct',
          series: [
            { name: 'Revenue', values: idx.map((i) => A.rev[i]), type: 'bar' },
            { name: 'EBITDA', values: idx.map((i) => A.ebitda[i]), type: 'bar' },
            { name: 'EBITDA margin', values: idx.map((i) => A.margin[i]), type: 'line', secondary: true },
          ],
        },
        { id: 'ni', title: 'Net income by entity', kind: 'bar', categories: ecat, fmt: 'cur', series: [{ name: 'Net income', values: idx.map((i) => A.ni[i]) }] },
        {
          id: 'bridge', title: 'Aggregate to consolidated revenue', kind: 'bar', categories: ['Aggregate', 'Eliminations', 'Consolidated'], fmt: 'cur',
          series: [{ name: 'Revenue', values: [A.rev[AGG], A.rev[ELIM], A.rev[CON]] }],
        },
      ],
      commentary: {
        headline: `${N} entities consolidate to ${money(A.rev[cn], cur)} of group revenue and ${money(A.ni[cn], cur)} of net income`,
        situation: `${N} regional entities report in local currency and translate into ${cur} at the stated rates, giving aggregate revenue of ${money(A.rev[AGG], cur)}.`,
        complication: `Intercompany trading of ${money(A.ic[AGG], cur)} inflates the aggregate and leaves unrealised profit in inventory, while FX moves shift reported earnings by ${money(fxEffect, cur)}.`,
        resolution: `After eliminations the group reports ${money(A.rev[cn], cur)} revenue, ${money(A.ebitda[cn], cur)} EBITDA (${pc(A.margin[cn])}) and ${money(A.ni[cn], cur)} net income.`,
        recommendations: [
          { title: 'Settle intercompany balances monthly', detail: 'Shortens the close and keeps eliminations clean.' },
          { title: 'Hedge the largest net-income exposures', detail: `FX translation moves reported net income by ${money(fxEffect, cur)} versus prior rates.` },
          { title: 'Review transfer pricing', detail: `${money(A.ic[AGG], cur)} of interco sales carries tax and margin implications.` },
        ],
        risks: [
          { risk: 'Currency depreciation in the largest entity', mitigant: 'Natural hedges through local-currency funding and forward cover.' },
          { risk: 'Unmatched intercompany balances', mitigant: 'Automated interco reconciliation before each close.' },
          { risk: 'Tax leakage on eliminations', mitigant: 'Group tax review of cross-border flows.' },
        ],
      },
      deck: {
        projTitle: 'Entity contribution and consolidation bridge',
        projTable: {
          columns: cols,
          rows: [
            { label: 'Revenue', values: A.rev.slice(0, T), fmt: 'cur', bold: true },
            { label: 'EBITDA', values: A.ebitda.slice(0, T), fmt: 'cur' },
            { label: 'EBITDA margin', values: A.margin.slice(0, T), fmt: 'pct' },
            { label: 'Net income', values: A.ni.slice(0, T), fmt: 'cur' },
          ],
        },
        cashTitle: 'Eliminations and FX effects',
        coverage: [
          { label: 'Interco revenue eliminated', value: -A.rev[ELIM], fmt: 'cur' },
          { label: 'Unrealised profit eliminated', value: -A.ebt[ELIM], fmt: 'cur' },
          { label: 'FX effect on net income', value: fxEffect, fmt: 'cur' },
          { label: 'Group EBITDA margin', value: A.margin[cn], fmt: 'pct' },
        ],
        valuationTitle: 'Group earnings summary',
      },
    };
  },
};
