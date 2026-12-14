import type { EngineDef, FieldDef } from '../types/models';
import { K, KP, R, around, sensGrid } from './common';
import { money, mx, pc } from '../utils/format';

const fields: FieldDef[] = [
  { key: 'founders', label: 'Founder shares (m)', group: 'Starting position', fmt: 'num2', def: 10 },
  { key: 'pool0', label: 'Existing option pool (m shares)', group: 'Starting position', fmt: 'num2', def: 1 },
  { key: 'raise1', label: 'Seed: amount raised', group: 'Seed', fmt: 'cur', def: 2, entity: 'seedRaise' },
  { key: 'pre1', label: 'Seed: pre-money valuation', group: 'Seed', fmt: 'cur', def: 8 },
  { key: 'tgt1', label: 'Seed: option pool target after the round', group: 'Seed', fmt: 'pct', def: 0.1 },
  { key: 'raise2', label: 'Series A: amount raised', group: 'Series A', fmt: 'cur', def: 10 },
  { key: 'pre2', label: 'Series A: pre-money valuation', group: 'Series A', fmt: 'cur', def: 40, sc: { bear: -0.25, bull: 0.2, mode: 'mul' } },
  { key: 'tgt2', label: 'Series A: option pool target after the round', group: 'Series A', fmt: 'pct', def: 0.1 },
  { key: 'raise3', label: 'Series B: amount raised', group: 'Series B', fmt: 'cur', def: 30 },
  { key: 'pre3', label: 'Series B: pre-money valuation', group: 'Series B', fmt: 'cur', def: 150, sc: { bear: -0.3, bull: 0.2, mode: 'mul' } },
  { key: 'tgt3', label: 'Series B: option pool target after the round', group: 'Series B', fmt: 'pct', def: 0.08 },
  { key: 'prefMult', label: 'Liquidation preference (x amount invested)', group: 'Exit terms', fmt: 'x', def: 1 },
  { key: 'partic', label: 'Participating preferred (1 = yes, 0 = no)', group: 'Exit terms', fmt: 'int', def: 0 },
  { key: 'senior', label: 'Later series paid first (1 = yes, 0 = all equal)', group: 'Exit terms', fmt: 'int', def: 1 },
  { key: 'exitValue', label: 'Exit equity value to shareholders (after debt and fees)', group: 'Exit terms', fmt: 'cur', def: 400, entity: 'exitValue', sc: { bear: -0.5, bull: 0.5, mode: 'mul' } },
];

interface Ser { name: string; inv: number; sh: number }
/** Payout for each holder: common (founders and pool) and each preferred series. Conversion is decided by repeated testing, lowest preference per share first. */
export function waterfall(exit: number, ser: Ser[], common: number, prefMult: number, partic: boolean, senior: boolean): { pay: number[]; common: number; conv: boolean[] } {
  const claim = ser.map((s) => s.inv * prefMult);
  const payoff = (conv: boolean[]) => {
    let left = exit;
    const pay = ser.map(() => 0);
    const live = ser.map((_, i) => i).filter((i) => !conv[i]);
    if (senior) {
      for (const i of [...live].reverse()) { const x = Math.min(left, claim[i]); pay[i] += x; left -= x; }
    } else {
      const tot = live.reduce((s, i) => s + claim[i], 0);
      const x = Math.min(left, tot);
      for (const i of live) pay[i] += tot > 0 ? (x * claim[i]) / tot : 0;
      left -= x;
    }
    const sharing = common + ser.reduce((s, x, i) => s + (conv[i] || partic ? x.sh : 0), 0);
    const per = sharing > 0 ? left / sharing : 0;
    ser.forEach((x, i) => { if (conv[i] || partic) pay[i] += per * x.sh; });
    return { pay, common: per * common };
  };
  const conv = ser.map(() => false);
  if (!partic) {
    const order = ser.map((_, i) => i).sort((a, b) => claim[a] / ser[a].sh - claim[b] / ser[b].sh);
    for (let pass = 0; pass < 6; pass++) {
      let changed = false;
      for (const i of order) {
        if (conv[i]) continue;
        const now = payoff(conv).pay[i];
        const alt = payoff(conv.map((c, j) => (j === i ? true : c))).pay[i];
        if (alt > now + 1e-12) { conv[i] = true; changed = true; }
      }
      if (!changed) break;
    }
  }
  const r = payoff(conv);
  return { ...r, conv };
}

export const capTable: EngineDef = {
  id: 'capTable',
  label: 'Funding Rounds, Cap Table and Exit Waterfall',
  short: 'Cap Table',
  description: 'Seed, Series A and B pricing, option pool top-ups, dilution, ownership, liquidation preferences and who gets what at exit.',
  keywords: [[/cap table|capitali[sz]ation table|series a|series b|seed round|dilution|funding round|venture|liquidation preference|waterfall|term sheet/g, 3]],
  unit: 'm',
  fields,
  datasets: [],
  build(p, _d, ctx) {
    const cols = ['Seed', 'Series A', 'Series B'];
    const raise = [p.raise1, p.raise2, p.raise3], pre = [p.pre1, p.pre2, p.pre3], tgt = [p.tgt1, p.tgt2, p.tgt3];
    const s0 = [0, 0, 0], poolB = [0, 0, 0], kk = [0, 0, 0], top = [0, 0, 0], price = [0, 0, 0], newSh = [0, 0, 0], post = [0, 0, 0], postMoney = [0, 0, 0], poolPost = [0, 0, 0];
    const own = [0, 0, 0], poolPct = [0, 0, 0], foundPct = [0, 0, 0], stepUp = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      s0[i] = i === 0 ? p.founders + p.pool0 : post[i - 1];
      poolB[i] = i === 0 ? p.pool0 : poolPost[i - 1];
      kk[i] = Math.min(0.9, tgt[i] * (1 + raise[i] / pre[i]));
      top[i] = Math.max(0, (kk[i] * s0[i] - poolB[i]) / (1 - kk[i]));
      price[i] = pre[i] / (s0[i] + top[i]);
      newSh[i] = raise[i] / price[i];
      post[i] = s0[i] + top[i] + newSh[i];
      postMoney[i] = pre[i] + raise[i];
      poolPost[i] = poolB[i] + top[i];
      own[i] = newSh[i] / post[i]; poolPct[i] = poolPost[i] / post[i]; foundPct[i] = p.founders / post[i];
      stepUp[i] = i === 0 ? 0 : price[i] / price[i - 1];
    }
    // ownership table after each round
    const seedSh = [newSh[0], newSh[0], newSh[0]], aSh = [0, newSh[1], newSh[1]], bSh = [0, 0, newSh[2]];
    const fdTot = [0, 1, 2].map((i) => p.founders + poolPost[i] + seedSh[i] + aSh[i] + bSh[i]);
    const ser: Ser[] = [{ name: 'Seed', inv: raise[0], sh: newSh[0] }, { name: 'Series A', inv: raise[1], sh: newSh[1] }, { name: 'Series B', inv: raise[2], sh: newSh[2] }];
    const common = p.founders + poolPost[2];
    const wf = waterfall(p.exitValue, ser, common, p.prefMult, p.partic >= 0.5, p.senior >= 0.5);
    const fPay = wf.common * (p.founders / common), poolPay = wf.common * (poolPost[2] / common);
    const holders = ['Founders', 'Option pool', 'Seed', 'Series A', 'Series B'];
    const sh = [p.founders, poolPost[2], newSh[0], newSh[1], newSh[2]];
    const inv = [0, 0, raise[0], raise[1], raise[2]];
    const pay = [fPay, poolPay, wf.pay[0], wf.pay[1], wf.pay[2]];
    const claim = [0, 0, raise[0] * p.prefMult, raise[1] * p.prefMult, raise[2] * p.prefMult];
    const convRow = [0, 0, ...wf.conv.map((c) => (c ? 1 : 0))];
    const totalPay = pay.reduce((s, x) => s + x, 0);
    const moic = inv.map((v, i) => (v > 0 ? pay[i] / v : 0));
    const ownPct = sh.map((x) => x / fdTot[2]);
    const share = pay.map((x) => (totalPay ? x / totalPay : 0));
    const run = (over: Record<string, number>) => capTable.build({ ...p, ...over }, _d, { ...ctx, noSens: true });
    const fOf = (over: Record<string, number>) => run(over).valuation.find((k) => k.id === 'fPay')!.value;
    const sens = ctx.noSens ? undefined : sensGrid({
      title: 'Founders proceeds: exit equity value vs liquidation preference multiple', rowLabel: 'Exit equity value', colLabel: 'Liquidation preference', rowVals: [0.25, 0.5, 1, 1.5, 2].map((m) => p.exitValue * m), colVals: [1, 1.5, 2, 2.5, 3],
      rowFmt: 'cur', colFmt: 'x', fmt: 'cur', baseRow: 2, baseCol: 0, eval: (r, c) => fOf({ exitValue: r, prefMult: c }),
    });
    const prevOr = (c: number, a: string, b: string) => (c === 0 ? a : b);
    const schedules = [
      { id: 'rounds', title: 'Funding Rounds and Pricing', columns: cols, rows: [
        R('raise', 'Amount raised', raise, 'cur', { f: (c) => `{p.raise${c + 1}}` }),
        R('pre', 'Pre-money valuation', pre, 'cur', { f: (c) => `{p.pre${c + 1}}` }),
        R('tgt', 'Option pool target after the round', tgt, 'pct', { f: (c) => `{p.tgt${c + 1}}` }),
        R('s0', 'Fully diluted shares before the round (m)', s0, 'num2', { f: (c) => prevOr(c, '{p.founders}+{p.pool0}', '{post[-1]}') }),
        R('poolB', 'Option pool before the round (m)', poolB, 'num2', { f: (c) => prevOr(c, '{p.pool0}', '{poolPost[-1]}') }),
        R('kk', 'Pool target applied to the post-money share count', kk, 'pct', { f: 'MIN(0.9,{tgt}*(1+{raise}/{pre}))' }),
        R('top', 'New option pool shares added (m, inside the pre-money)', top, 'num2', { f: 'MAX(0,({kk}*{s0}-{poolB})/(1-{kk}))' }),
        R('price', 'Price per share', price, 'price', { bold: true, f: '{pre}/({s0}+{top})' }),
        R('step', 'Price step-up on the previous round', stepUp, 'x', { f: (c) => (c === 0 ? null : '{price}/{price[-1]}') }),
        R('newSh', 'New investor shares (m)', newSh, 'num2', { f: '{raise}/{price}' }),
        R('post', 'Fully diluted shares after the round (m)', post, 'num2', { bold: true, f: '{s0}+{top}+{newSh}' }),
        R('postMoney', 'Post-money valuation', postMoney, 'cur', { bold: true, f: '{pre}+{raise}' }),
        R('poolPost', 'Option pool after the round (m)', poolPost, 'num2', { f: '{poolB}+{top}' }),
        R('own', 'New investors ownership', own, 'pct', { f: '{newSh}/{post}' }),
        R('foundPct', 'Founders ownership', foundPct, 'pct', { bold: true, f: '{p.founders}/{post}' }),
        R('poolPct', 'Option pool share', poolPct, 'pct', { f: '{poolPost}/{post}' }),
      ] },
      { id: 'cap', title: 'Capitalisation Table by Round (millions of shares)', columns: cols, rows: [
        R('f', 'Founders', [p.founders, p.founders, p.founders], 'num2', { f: '{p.founders}' }),
        R('pl', 'Option pool', poolPost, 'num2', { f: '{poolPost}' }),
        R('sd', 'Seed investors', seedSh, 'num2', { f: (c) => prevOr(c, '{newSh}', '{sd[-1]}') }),
        R('sa', 'Series A investors', aSh, 'num2', { f: (c) => (c === 0 ? null : c === 1 ? '{newSh}' : '{sa[-1]}') }),
        R('sb', 'Series B investors', bSh, 'num2', { f: (c) => (c === 2 ? '{newSh}' : null) }),
        R('tot', 'Total fully diluted shares', fdTot, 'num2', { bold: true, f: '{f}+{pl}+{sd}+{sa}+{sb}' }),
        R('chk', 'Difference to share count in the round table', fdTot.map((v, i) => v - post[i]), 'num2', { f: '{tot}-{post}' }),
        R('pf', 'Founders %', [0, 1, 2].map((i) => p.founders / fdTot[i]), 'pct', { f: '{f}/{tot}' }),
        R('pp', 'Option pool %', [0, 1, 2].map((i) => poolPost[i] / fdTot[i]), 'pct', { f: '{pl}/{tot}' }),
        R('ps', 'Seed %', [0, 1, 2].map((i) => seedSh[i] / fdTot[i]), 'pct', { f: '{sd}/{tot}' }),
        R('pa', 'Series A %', [0, 1, 2].map((i) => aSh[i] / fdTot[i]), 'pct', { f: '{sa}/{tot}' }),
        R('pb', 'Series B %', [0, 1, 2].map((i) => bSh[i] / fdTot[i]), 'pct', { f: '{sb}/{tot}' }),
      ] },
      { id: 'wf', title: 'Exit Waterfall (conversion decided in code, shown as values)', columns: holders, rows: [
        R('sh', 'Shares held (m)', sh, 'num2'),
        R('own', 'Fully diluted ownership', ownPct, 'pct', { f: '{sh}/SUM({sh:*})' }),
        R('inv', 'Amount invested', inv, 'cur'),
        R('claim', 'Liquidation preference claim', claim, 'cur', { f: (c) => (c >= 2 ? '{inv}*{p.prefMult}' : null) }),
        R('conv', 'Converts to common (1 = yes)', convRow, 'int'),
        R('pay', 'Proceeds at exit', pay, 'cur', { bold: true }),
        R('share', 'Share of proceeds', share, 'pct', { f: '{pay}/SUM({pay:*})' }),
        R('moic', 'Multiple of money invested', moic, 'x', { f: (c) => (c >= 2 ? '{pay}/{inv}' : null) }),
      ] },
    ];
    const valuation = [
      K('post1', 'Post-money valuation after Seed', postMoney[0], 'cur', '{postMoney@0}', 'Rounds'),
      K('post2', 'Post-money valuation after Series A', postMoney[1], 'cur', '{postMoney@1}', 'Rounds'),
      K('post3', 'Post-money valuation after Series B', postMoney[2], 'cur', '{postMoney@2}', 'Rounds'),
      K('foundersPost', 'Founders ownership after Series B', foundPct[2], 'pct', '{foundPct@2}', 'Ownership'),
      K('poolPostPct', 'Option pool share after Series B', poolPct[2], 'pct', '{poolPct@2}', 'Ownership'),
      K('invPost', 'All investors ownership after Series B', 1 - foundPct[2] - poolPct[2], 'pct', '1-{kv.foundersPost}-{kv.poolPostPct}', 'Ownership'),
      K('exit', 'Exit equity value', p.exitValue, 'cur', '{p.exitValue}', 'Exit'),
      K('fPay', 'Founders proceeds', fPay, 'cur', '{pay@0}', 'Exit'),
      K('poolPay', 'Option pool proceeds', poolPay, 'cur', '{pay@1}', 'Exit'),
      K('aPay', 'Series A proceeds', wf.pay[1], 'cur', '{pay@3}', 'Exit'),
      K('bPay', 'Series B proceeds', wf.pay[2], 'cur', '{pay@4}', 'Exit'),
      K('moicA', 'Series A multiple of money', moic[3], 'x', '{moic@3}', 'Exit'),
      K('moicB', 'Series B multiple of money', moic[4], 'x', '{moic@4}', 'Exit'),
      K('chk', 'Proceeds paid less exit value (must be zero)', Math.round((totalPay - p.exitValue) * 1e6) / 1e6, 'cur', 'ROUND(SUM({pay:*})-{p.exitValue},6)', 'Integrity'),
    ];
    const cur = ctx.currency;
    return {
      kpis: [
        KP('Post-money valuation after Series B', postMoney[2], 'cur', '{kv.post3}'),
        KP('Founders ownership after Series B', foundPct[2], 'pct', '{kv.foundersPost}', `started at ${pc(p.founders / (p.founders + p.pool0))}`),
        KP('Option pool share after Series B', poolPct[2], 'pct', '{kv.poolPostPct}'),
        KP('Founders proceeds at exit', fPay, 'cur', '{kv.fPay}', `of ${money(p.exitValue, cur)} equity value`),
        KP('Series A multiple of money', moic[3], 'x', '{kv.moicA}'),
        KP('Series B multiple of money', moic[4], 'x', '{kv.moicB}'),
      ],
      schedules, valuation, sens,
      charts: [
        { id: 'own', title: 'Ownership after each round', kind: 'stacked', categories: cols, fmt: 'pct', series: [
          { name: 'Founders', values: [0, 1, 2].map((i) => p.founders / fdTot[i]) }, { name: 'Option pool', values: [0, 1, 2].map((i) => poolPost[i] / fdTot[i]) },
          { name: 'Seed', values: [0, 1, 2].map((i) => seedSh[i] / fdTot[i]) }, { name: 'Series A', values: [0, 1, 2].map((i) => aSh[i] / fdTot[i]) }, { name: 'Series B', values: [0, 1, 2].map((i) => bSh[i] / fdTot[i]) } ] },
        { id: 'val', title: 'Pre-money and post-money valuation', kind: 'bar', categories: cols, fmt: 'cur', series: [{ name: 'Pre-money', values: pre }, { name: 'Post-money', values: postMoney }] },
        { id: 'pay', title: 'Who receives what at exit', kind: 'bar', categories: holders, fmt: 'cur', series: [{ name: 'Proceeds', values: pay }, { name: 'Amount invested', values: inv }] },
      ],
      commentary: {
        headline: `Founders keep ${pc(foundPct[2])} after Series B and receive ${money(fPay, cur)} at a ${money(p.exitValue, cur)} exit`,
        situation: `Three rounds raise ${money(raise[0] + raise[1] + raise[2], cur)} at a Series B post-money of ${money(postMoney[2], cur)}. Option pool top-ups are priced into each pre-money.`,
        complication: `Founders start at ${pc(p.founders / (p.founders + p.pool0))} and fall to ${pc(foundPct[2])}. Preferences of ${mx(p.prefMult)} ${p.partic >= 0.5 ? 'with participation' : 'without participation'} decide how a lower exit is shared.`,
        resolution: `At the base exit, Series A returns ${mx(moic[3])} and Series B ${mx(moic[4])}. The grid shows how founders proceeds change with exit value and preference terms.`,
        recommendations: [
          { title: 'Negotiate the pool inside the pre-money carefully', detail: 'A larger pool target lowers the effective price paid to existing holders.' },
          { title: 'Ask for 1x non-participating preferences', detail: 'Higher or participating preferences move value away from founders in mid-range exits.' },
          { title: 'Model the downside exit', detail: 'Use the Bear case to see how much of a low exit goes to preferences before common holders.' },
        ],
        risks: [
          { risk: 'Later rounds priced below earlier ones', mitigant: 'This model has no anti-dilution adjustment: check the term sheet and add it to your review.' },
          { risk: 'Options are not all granted or exercised', mitigant: 'The pool is treated as fully granted and exercised at no cost.' },
          { risk: 'Convertible notes and safes are missing', mitigant: 'Add them as an extra round by hand and re-run before relying on the result.' },
        ],
      },
      deck: {
        projTitle: 'Round pricing and ownership',
        projTable: { columns: cols, rows: [
          { label: 'Price per share', values: price, fmt: 'price', bold: true }, { label: 'Post-money valuation', values: postMoney, fmt: 'cur' },
          { label: 'Founders ownership', values: foundPct, fmt: 'pct', bold: true }, { label: 'Option pool share', values: poolPct, fmt: 'pct' } ] },
        cashTitle: 'Exit proceeds by holder',
        coverage: [ { label: 'Founders proceeds', value: fPay, fmt: 'cur' }, { label: 'Series A proceeds', value: wf.pay[1], fmt: 'cur' }, { label: 'Series B proceeds', value: wf.pay[2], fmt: 'cur' }, { label: 'Series B multiple of money', value: moic[4], fmt: 'x' } ],
        valuationTitle: 'Founders proceeds by exit value and preference terms',
      },
    };
  },
};
