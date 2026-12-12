import type { DatasetDef, EngineDef, FieldDef, Row } from '../types/models';
import { KP, K, R, getRows, normCdf, normPdf, num } from './common';
import { sensGrid, around } from './common';
import { fmtVal } from '../utils/format';

const fields: FieldDef[] = [
  { key: 'spot', label: 'Spot price', group: 'Contract', fmt: 'price', def: 100, entity: 'spot', sc: { bear: -0.1, bull: 0.1, mode: 'mul' } },
  { key: 'strike', label: 'Strike', group: 'Contract', fmt: 'price', def: 105, entity: 'strike' },
  { key: 'T', label: 'Time to expiry (years)', group: 'Contract', fmt: 'num2', def: 1, entity: 'maturity' },
  { key: 'r', label: 'Risk-free rate', group: 'Market', fmt: 'pct', def: 0.045, entity: 'riskFree' },
  { key: 'q', label: 'Dividend yield', group: 'Market', fmt: 'pct', def: 0.015 },
  { key: 'vol', label: 'Volatility', group: 'Market', fmt: 'pct', def: 0.28, entity: 'vol', sc: { bear: 0.05, bull: -0.03, mode: 'add' } },
  { key: 'steps', label: 'Binomial steps (2 to 12 shown in sheet)', group: 'Binomial', fmt: 'int', def: 8 },
  { key: 'american', label: 'Binomial exercise (1 = American, 0 = European)', group: 'Binomial', fmt: 'int', def: 1 },
];

const datasets: DatasetDef[] = [
  {
    key: 'chain',
    label: 'Option chain strikes (volatility per strike)',
    maxRows: 11,
    cols: [
      { key: 'strike', label: 'Strike', fmt: 'price' },
      { key: 'vol', label: 'Implied vol', fmt: 'pct' },
    ],
    rows: [
      { strike: 80, vol: 0.34 }, { strike: 85, vol: 0.32 }, { strike: 90, vol: 0.305 }, { strike: 95, vol: 0.29 }, { strike: 100, vol: 0.28 },
      { strike: 105, vol: 0.275 }, { strike: 110, vol: 0.28 }, { strike: 115, vol: 0.29 }, { strike: 120, vol: 0.305 },
    ],
  },
];

interface Bsm { d1: number; d2: number; call: number; put: number; dC: number; dP: number; gamma: number; thetaC: number; thetaP: number; vega: number; rhoC: number; rhoP: number }
export function bsm(S: number, K_: number, T: number, r: number, q: number, v: number): Bsm {
  const sq = Math.sqrt(T);
  const d1 = (Math.log(S / K_) + (r - q + (v * v) / 2) * T) / (v * sq);
  const d2 = d1 - v * sq;
  const eq = Math.exp(-q * T), er = Math.exp(-r * T);
  const call = S * eq * normCdf(d1) - K_ * er * normCdf(d2);
  const put = K_ * er * normCdf(-d2) - S * eq * normCdf(-d1);
  const pdf = normPdf(d1);
  return {
    d1, d2, call, put,
    dC: eq * normCdf(d1), dP: eq * (normCdf(d1) - 1),
    gamma: (eq * pdf) / (S * v * sq),
    thetaC: (-(S * eq * pdf * v) / (2 * sq) - r * K_ * er * normCdf(d2) + q * S * eq * normCdf(d1)) / 365,
    thetaP: (-(S * eq * pdf * v) / (2 * sq) + r * K_ * er * normCdf(-d2) - q * S * eq * normCdf(-d1)) / 365,
    vega: (S * eq * pdf * sq) / 100,
    rhoC: (K_ * T * er * normCdf(d2)) / 100,
    rhoP: (-K_ * T * er * normCdf(-d2)) / 100,
  };
}
/** CRR binomial price (and full node arrays for the first `show` steps). */
export function crr(S: number, K_: number, T: number, r: number, q: number, v: number, N: number, american: boolean, isCall: boolean) {
  const dt = T / N;
  const u = Math.exp(v * Math.sqrt(dt));
  const d = 1 / u;
  const pr = (Math.exp((r - q) * dt) - d) / (u - d);
  const disc = Math.exp(-r * dt);
  const val: number[][] = Array.from({ length: N + 1 }, () => new Array(N + 1).fill(0));
  const stock: number[][] = Array.from({ length: N + 1 }, () => new Array(N + 1).fill(0));
  const pay = (s: number) => (isCall ? Math.max(s - K_, 0) : Math.max(K_ - s, 0));
  for (let i = 0; i <= N; i++) for (let j = 0; j <= i; j++) stock[i][j] = S * Math.pow(u, j) * Math.pow(d, i - j);
  for (let j = 0; j <= N; j++) val[N][j] = pay(stock[N][j]);
  for (let i = N - 1; i >= 0; i--)
    for (let j = 0; j <= i; j++) {
      const cont = disc * (pr * val[i + 1][j + 1] + (1 - pr) * val[i + 1][j]);
      val[i][j] = Math.max(american ? pay(stock[i][j]) : 0, cont);
    }
  return { price: val[0][0], val, stock, u, d, pr, disc };
}

const D1 = (S: string, Kx: string, v: string) => `((LN(${S}/${Kx})+({p.r}-{p.q}+${v}^2/2)*{p.T})/(${v}*SQRT({p.T})))`;
const callF = (S: string, Kx: string, v: string) => `${S}*EXP(-{p.q}*{p.T})*NORMSDIST(${D1(S, Kx, v)})-${Kx}*EXP(-{p.r}*{p.T})*NORMSDIST(${D1(S, Kx, v)}-${v}*SQRT({p.T}))`;
const putF = (S: string, Kx: string, v: string) => `${Kx}*EXP(-{p.r}*{p.T})*NORMSDIST(-(${D1(S, Kx, v)}-${v}*SQRT({p.T})))-${S}*EXP(-{p.q}*{p.T})*NORMSDIST(-${D1(S, Kx, v)})`;

export const options: EngineDef = {
  id: 'options',
  label: 'Option Pricing & Derivatives',
  short: 'Options',
  description: 'Black-Scholes-Merton call and put with full Greeks, Cox-Ross-Rubinstein binomial tree and payoff diagram.',
  keywords: [[/option|black[- ]scholes|bsm|greeks|delta|gamma|vega|theta|binomial|call price|put price|derivative|warrant|esop|strike|volatility/g, 3]],
  unit: '',
  fields,
  datasets,
  build(p, d, ctx) {
    const B = bsm(p.spot, p.strike, p.T, p.r, p.q, p.vol);
    const N = Math.min(12, Math.max(2, Math.round(p.steps)));
    const am = p.american >= 0.5;
    const bc = crr(p.spot, p.strike, p.T, p.r, p.q, p.vol, N, am, true);
    const bp = crr(p.spot, p.strike, p.T, p.r, p.q, p.vol, N, am, false);
    const refC = crr(p.spot, p.strike, p.T, p.r, p.q, p.vol, 200, false, true).price;
    const refP = crr(p.spot, p.strike, p.T, p.r, p.q, p.vol, 200, false, false).price;
    const parity = B.call - B.put - (p.spot * Math.exp(-p.q * p.T) - p.strike * Math.exp(-p.r * p.T));
    // payoff grid
    const spots = Array.from({ length: 21 }, (_, k) => p.strike * (0.6 + 0.04 * k));
    const pcols = spots.map((s) => s.toFixed(0));
    const callPay = spots.map((s) => Math.max(s - p.strike, 0));
    const putPay = spots.map((s) => Math.max(p.strike - s, 0));
    const callVal = spots.map((s) => bsm(s, p.strike, p.T, p.r, p.q, p.vol).call);
    const putVal = spots.map((s) => bsm(s, p.strike, p.T, p.r, p.q, p.vol).put);
    const strad = spots.map((_s, i) => callPay[i] + putPay[i] - B.call - B.put);
    // chain
    const chain = getRows(d, 'chain');
    const ccols = chain.map((r) => String(num(r, 'strike')));
    const cK = chain.map((r) => num(r, 'strike'));
    const cV = chain.map((r) => num(r, 'vol'));
    const cB = cK.map((k, i) => bsm(p.spot, k, p.T, p.r, p.q, cV[i]));
    // tree rows
    const dtF = `{p.T}/${N}`;
    const treeCols = Array.from({ length: N + 1 }, (_, i) => `t${i}`);
    const stockRows: Row[] = [];
    const callRows: Row[] = [];
    const putRows: Row[] = [];
    for (let j = N; j >= 0; j--) {
      stockRows.push(R(`s${j}`, `Stock price: ${j} up-moves`, treeCols.map((_c, i) => (j <= i ? bc.stock[i][j] : 0)), 'price', {
        f: (c) => (j <= c ? `{p.spot}*{kv.u}^${j}*{kv.dn}^${c - j}` : null),
      }));
    }
    for (let j = N; j >= 0; j--) {
      callRows.push(R(`vc${j}`, `Call value: ${j} up-moves`, treeCols.map((_c, i) => (j <= i ? bc.val[i][j] : 0)), 'price', {
        f: (c) =>
          j > c ? null : c === N ? `MAX({s${j}}-{p.strike},0)` : `MAX({p.american}*MAX({s${j}}-{p.strike},0),{kv.disc}*({kv.pu}*{vc${j + 1}[+1]}+(1-{kv.pu})*{vc${j}[+1]}))`,
      }));
    }
    for (let j = N; j >= 0; j--) {
      putRows.push(R(`vp${j}`, `Put value: ${j} up-moves`, treeCols.map((_c, i) => (j <= i ? bp.val[i][j] : 0)), 'price', {
        f: (c) =>
          j > c ? null : c === N ? `MAX({p.strike}-{s${j}},0)` : `MAX({p.american}*MAX({p.strike}-{s${j}},0),{kv.disc}*({kv.pu}*{vp${j + 1}[+1]}+(1-{kv.pu})*{vp${j}[+1]}))`,
      }));
    }
    const schedules = [
      {
        id: 'payoff',
        title: 'Payoff Diagram (spot at expiry)',
        columns: pcols,
        rows: [
          R('spot', 'Spot at expiry', spots, 'price', { f: (c) => `{p.strike}*${(0.6 + 0.04 * c).toFixed(2)}` }),
          R('cpay', 'Call payoff', callPay, 'price', { f: 'MAX({spot}-{p.strike},0)' }),
          R('cbs', 'Call value today (BSM) at this spot', callVal, 'price', { f: callF('{spot}', '{p.strike}', '{p.vol}') }),
          R('ppay', 'Put payoff', putPay, 'price', { f: 'MAX({p.strike}-{spot},0)' }),
          R('pbs', 'Put value today (BSM) at this spot', putVal, 'price', { f: putF('{spot}', '{p.strike}', '{p.vol}') }),
          R('strad', 'Long straddle net P&L at expiry', strad, 'price', { f: '{cpay}+{ppay}-{kv.call}-{kv.put}' }),
        ],
      },
      {
        id: 'chain',
        title: 'Option Chain (BSM at each strike and volatility)',
        columns: ccols,
        rows: [
          R('ck', 'Strike', cK, 'price'),
          R('cv', 'Implied volatility', cV, 'pct'),
          R('cc', 'Call price', cB.map((b) => b.call), 'price', { f: callF('{p.spot}', '{ck}', '{cv}') }),
          R('cp', 'Put price', cB.map((b) => b.put), 'price', { f: putF('{p.spot}', '{ck}', '{cv}') }),
          R('cd', 'Call delta', cB.map((b) => b.dC), 'num2', { f: `EXP(-{p.q}*{p.T})*NORMSDIST(${D1('{p.spot}', '{ck}', '{cv}')})` }),
        ],
      },
      { id: 'stree', title: `Binomial Tree: Stock Prices (N = ${N})`, columns: treeCols, rows: stockRows },
      { id: 'ctree', title: `Binomial Tree: ${am ? 'American' : 'European'} Call Values`, columns: treeCols, rows: callRows },
      { id: 'ptree', title: `Binomial Tree: ${am ? 'American' : 'European'} Put Values`, columns: treeCols, rows: putRows },
    ];
    const valuation = [
      K('d1', 'd1', B.d1, 'num2', D1('{p.spot}', '{p.strike}', '{p.vol}'), 'Black-Scholes-Merton'),
      K('d2', 'd2', B.d2, 'num2', '{kv.d1}-{p.vol}*SQRT({p.T})', 'Black-Scholes-Merton'),
      K('call', 'Call price', B.call, 'price', '{p.spot}*EXP(-{p.q}*{p.T})*NORMSDIST({kv.d1})-{p.strike}*EXP(-{p.r}*{p.T})*NORMSDIST({kv.d2})', 'Black-Scholes-Merton'),
      K('put', 'Put price', B.put, 'price', '{p.strike}*EXP(-{p.r}*{p.T})*NORMSDIST(-{kv.d2})-{p.spot}*EXP(-{p.q}*{p.T})*NORMSDIST(-{kv.d1})', 'Black-Scholes-Merton'),
      K('parity', 'Put-call parity check (should be 0)', parity, 'num2', '{kv.call}-{kv.put}-({p.spot}*EXP(-{p.q}*{p.T})-{p.strike}*EXP(-{p.r}*{p.T}))', 'Black-Scholes-Merton'),
      K('dC', 'Delta (call)', B.dC, 'num2', 'EXP(-{p.q}*{p.T})*NORMSDIST({kv.d1})', 'Greeks'),
      K('dP', 'Delta (put)', B.dP, 'num2', 'EXP(-{p.q}*{p.T})*(NORMSDIST({kv.d1})-1)', 'Greeks'),
      K('gamma', 'Gamma', B.gamma, 'num2', 'EXP(-{p.q}*{p.T})*NORMDIST({kv.d1},0,1,FALSE)/({p.spot}*{p.vol}*SQRT({p.T}))', 'Greeks'),
      K('thetaC', 'Theta per day (call)', B.thetaC, 'num2', '(-{p.spot}*EXP(-{p.q}*{p.T})*NORMDIST({kv.d1},0,1,FALSE)*{p.vol}/(2*SQRT({p.T}))-{p.r}*{p.strike}*EXP(-{p.r}*{p.T})*NORMSDIST({kv.d2})+{p.q}*{p.spot}*EXP(-{p.q}*{p.T})*NORMSDIST({kv.d1}))/365', 'Greeks'),
      K('thetaP', 'Theta per day (put)', B.thetaP, 'num2', '(-{p.spot}*EXP(-{p.q}*{p.T})*NORMDIST({kv.d1},0,1,FALSE)*{p.vol}/(2*SQRT({p.T}))+{p.r}*{p.strike}*EXP(-{p.r}*{p.T})*NORMSDIST(-{kv.d2})-{p.q}*{p.spot}*EXP(-{p.q}*{p.T})*NORMSDIST(-{kv.d1}))/365', 'Greeks'),
      K('vega', 'Vega per 1% vol', B.vega, 'num2', '{p.spot}*EXP(-{p.q}*{p.T})*NORMDIST({kv.d1},0,1,FALSE)*SQRT({p.T})/100', 'Greeks'),
      K('rhoC', 'Rho per 1% rate (call)', B.rhoC, 'num2', '{p.strike}*{p.T}*EXP(-{p.r}*{p.T})*NORMSDIST({kv.d2})/100', 'Greeks'),
      K('rhoP', 'Rho per 1% rate (put)', B.rhoP, 'num2', '-{p.strike}*{p.T}*EXP(-{p.r}*{p.T})*NORMSDIST(-{kv.d2})/100', 'Greeks'),
      K('dt', 'Binomial time step (years)', p.T / N, 'num2', dtF, 'Binomial (CRR)'),
      K('u', 'Up factor u', bc.u, 'num2', `EXP({p.vol}*SQRT(${dtF}))`, 'Binomial (CRR)'),
      K('dn', 'Down factor d = 1/u', bc.d, 'num2', '1/{kv.u}', 'Binomial (CRR)'),
      K('pu', 'Risk-neutral up probability', bc.pr, 'num2', `(EXP(({p.r}-{p.q})*${dtF})-{kv.dn})/({kv.u}-{kv.dn})`, 'Binomial (CRR)'),
      K('disc', 'One-step discount factor', bc.disc, 'num2', `EXP(-{p.r}*${dtF})`, 'Binomial (CRR)'),
      K('bCall', `Binomial call (${N} steps, ${am ? 'American' : 'European'})`, bc.price, 'price', '{vc0@0}', 'Binomial (CRR)'),
      K('bPut', `Binomial put (${N} steps, ${am ? 'American' : 'European'})`, bp.price, 'price', '{vp0@0}', 'Binomial (CRR)'),
      K('refC', 'Reference: European call, 200-step binomial', refC, 'price', undefined, 'Binomial (CRR)'),
      K('refP', 'Reference: European put, 200-step binomial', refP, 'price', undefined, 'Binomial (CRR)'),
      K('be', 'Call breakeven at expiry (strike + premium)', p.strike + B.call, 'price', '{p.strike}+{kv.call}', 'Payoff'),
    ];
    const sens = ctx.noSens
      ? undefined
      : sensGrid({
          title: 'Call price: spot vs volatility',
          rowLabel: 'Spot',
          colLabel: 'Volatility',
          rowVals: around(p.spot, p.spot * 0.05),
          colVals: around(p.vol, 0.04),
          rowFmt: 'price',
          colFmt: 'pct',
          fmt: 'price',
          f: callF('{r}', '{p.strike}', '{c}'),
          eval: (r, c) => bsm(r, p.strike, p.T, p.r, p.q, c).call,
        });
    const f2 = (v: number) => fmtVal(v, 'price');
    const idx5 = [4, 8, 12, 16, 20].map((k) => Math.min(k, 20));
    return {
      kpis: [
        KP('Call price (BSM)', B.call, 'price', '{kv.call}'),
        KP('Put price (BSM)', B.put, 'price', '{kv.put}'),
        KP('Call delta', B.dC, 'num2', '{kv.dC}'),
        KP('Gamma', B.gamma, 'num2', '{kv.gamma}'),
        KP('Vega (per 1% vol)', B.vega, 'num2', '{kv.vega}'),
        KP('Theta per day (call)', B.thetaC, 'num2', '{kv.thetaC}'),
      ],
      schedules,
      valuation,
      sens,
      charts: [
        {
          id: 'proj', title: 'Payoff diagram: value at expiry vs value today', kind: 'line', categories: pcols, fmt: 'price',
          series: [
            { name: 'Call payoff', values: callPay },
            { name: 'Call value today', values: callVal },
            { name: 'Put payoff', values: putPay },
            { name: 'Put value today', values: putVal },
          ],
        },
        {
          id: 'chain', title: 'Option chain: call and put by strike', kind: 'bar', categories: ccols, fmt: 'price',
          series: [{ name: 'Call', values: cB.map((b) => b.call) }, { name: 'Put', values: cB.map((b) => b.put) }],
        },
        {
          id: 'strad', title: 'Long straddle P&L at expiry', kind: 'area', categories: pcols, fmt: 'price', series: [{ name: 'Straddle P&L', values: strad }],
        },
      ],
      commentary: {
        headline: `A ${p.strike.toFixed(0)} strike call is worth ${f2(B.call)} and the put ${f2(B.put)} at ${(p.vol * 100).toFixed(0)}% volatility`,
        situation: `Spot is ${f2(p.spot)} against a ${f2(p.strike)} strike with ${p.T.toFixed(2)} years to expiry, a ${(p.r * 100).toFixed(1)}% risk-free rate and ${(p.vol * 100).toFixed(0)}% volatility.`,
        complication: `Time decay costs ${f2(Math.abs(B.thetaC))} per day on the call, while a 1-point move in volatility changes value by ${f2(B.vega)}.`,
        resolution: `Black-Scholes-Merton gives ${f2(B.call)} / ${f2(B.put)}; the ${N}-step ${am ? 'American' : 'European'} binomial tree gives ${f2(bc.price)} / ${f2(bp.price)}; put-call parity holds to ${Math.abs(parity).toExponential(1)}.`,
        recommendations: [
          { title: 'Hedge with delta', detail: `Hold ${(B.dC * 100).toFixed(0)} units of the underlying per 100 calls written.` },
          { title: 'Manage gamma near expiry', detail: `Gamma of ${B.gamma.toFixed(4)} means delta shifts quickly as spot moves.` },
          { title: 'Use the vol surface for pricing', detail: 'Price each strike at its own implied volatility using the chain schedule.' },
        ],
        risks: [
          { risk: 'Volatility misestimation', mitigant: 'Calibrate to the traded surface rather than historical vol.' },
          { risk: 'Early exercise (American style)', mitigant: 'Use the binomial value, not BSM, where dividends are material.' },
          { risk: 'Model risk (constant volatility)', mitigant: 'Stress price across the vol range shown in the sensitivity grid.' },
        ],
      },
      deck: {
        projTitle: 'Payoff profile across spot prices',
        projTable: {
          columns: idx5.map((k) => pcols[k]),
          rows: [
            { label: 'Call payoff', values: idx5.map((k) => callPay[k]), fmt: 'price' },
            { label: 'Call value today', values: idx5.map((k) => callVal[k]), fmt: 'price', bold: true },
            { label: 'Put payoff', values: idx5.map((k) => putPay[k]), fmt: 'price' },
            { label: 'Put value today', values: idx5.map((k) => putVal[k]), fmt: 'price', bold: true },
          ],
        },
        cashTitle: 'Greeks: risk sensitivities',
        coverage: [
          { label: 'Delta (call)', value: B.dC, fmt: 'num2' },
          { label: 'Gamma', value: B.gamma, fmt: 'num2' },
          { label: 'Vega (per 1%)', value: B.vega, fmt: 'num2' },
          { label: 'Theta per day (call)', value: B.thetaC, fmt: 'num2' },
        ],
        valuationTitle: 'Option values: BSM and binomial',
      },
    };
  },
};
