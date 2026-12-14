import { ENGINES, defaultModelState, runModel } from '../src/engines';
import type { ScenarioKey } from '../src/types/models';

let fail = 0;
const bad = (msg: string) => { fail++; console.log('  FAIL', msg); };
for (const e of ENGINES) {
  for (const sc of ['bear', 'base', 'bull'] as ScenarioKey[]) {
    const t0 = Date.now();
    let r;
    try { r = runModel(defaultModelState(e.id), sc, 'USD'); } catch (err) { bad(`${e.id}/${sc} threw ${(err as Error).stack}`); continue; }
    const ms = Date.now() - t0;
    const nan: string[] = [];
    for (const s of r.schedules) for (const row of s.rows) {
      if (row.values.length !== s.columns.length) bad(`${e.id}: row ${row.id} has ${row.values.length} values for ${s.columns.length} cols`);
      row.values.forEach((v, i) => { if (!Number.isFinite(v) && !(e.id === 'tradingComps' || e.id === 'precedents')) nan.push(`${row.id}[${i}]`); });
    }
    for (const k of r.valuation) if (!Number.isFinite(k.value)) nan.push(`kv.${k.id}`);
    for (const k of r.kpis) if (!Number.isFinite(k.value)) nan.push(`kpi.${k.label}`);
    if (r.sens) r.sens.values.forEach((row, i) => row.forEach((v, j) => { if (!Number.isFinite(v)) nan.push(`sens[${i}][${j}]`); }));
    if (nan.length) bad(`${e.id}/${sc} non-finite: ${nan.slice(0, 8).join(', ')}`);
    if (r.kpis.length !== 6) bad(`${e.id} has ${r.kpis.length} KPIs`);
    if (sc === 'base') console.log(`${e.id.padEnd(14)} ${ms}ms  ` + r.kpis.map((k) => `${k.label}=${Number(k.value).toFixed(3)}`).join(' | '));
  }
}
const ts = runModel(defaultModelState('threeStatement'), 'base', 'USD');
const chk = ts.schedules[1].rows.find((r) => r.id === 'chk')!;
if (chk.values.some((v) => Math.abs(v) > 0.001)) bad('balance sheet does not balance');
console.log(fail ? `\n${fail} FAILURES` : '\nALL ENGINE CHECKS PASSED');

// ---- new-model independent checks ----
import { waterfall } from '../src/engines/capTable';
{
  const ser = [{ name: 'S', inv: 2, sh: 2 }, { name: 'A', inv: 10, sh: 3 }, { name: 'B', inv: 30, sh: 4 }];
  let bad2 = 0;
  for (const exit of [0, 5, 20, 31, 45, 60, 120, 400, 5000]) for (const partic of [false, true]) for (const senior of [false, true]) for (const pm of [1, 2]) {
    const w = waterfall(exit, ser, 11, pm, partic, senior);
    const tot = w.pay.reduce((s, x) => s + x, 0) + w.common;
    if (Math.abs(tot - exit) > 1e-6 || w.pay.some((x) => x < -1e-9) || w.common < -1e-9) { bad2++; console.log('  waterfall FAIL', exit, partic, senior, pm, tot); }
  }
  // known case: exit below Series B preference, senior: B takes everything
  const low = waterfall(20, ser, 11, 1, false, true);
  if (Math.abs(low.pay[2] - 20) > 1e-9 || low.common > 1e-9) { bad2++; console.log('  waterfall senior low-exit FAIL'); }
  // very high exit: everyone converts, proceeds proportional to shares
  const hi = waterfall(5000, ser, 11, 1, false, true);
  if (!hi.conv.every(Boolean) || Math.abs(hi.pay[2] - (5000 * 4) / 20) > 1e-6) { bad2++; console.log('  waterfall high-exit FAIL'); }
  console.log(bad2 ? `waterfall: ${bad2} FAILURES` : 'waterfall: conservation, seniority and conversion checks passed');
  if (bad2) process.exit(1);
}
for (const id of ['mna', 'capTable', 'credit', 'bank', 'insurance', 'oilGas', 'utility', 'retail', 'hospital', 'telecom', 'manufacturing', 'airline', 'pharma', 'fmcg', 'renewables', 'allocator', 'conglomerate', 'buyLease', 'debtEquity', 'expandHold'] as const) {
  for (const sc of ['bear', 'base', 'bull'] as ScenarioKey[]) {
    const r = runModel(defaultModelState(id), sc, 'USD');
    const g = r.valuation.filter((k) => k.group === 'Integrity');
    for (const k of g) if (Math.abs(k.value) > 1e-6) { console.log(`  FAIL ${id}/${sc} integrity ${k.label} = ${k.value}`); process.exit(1); }
  }
}
console.log('new models: integrity checks zero in all scenarios');

process.exit(fail ? 1 : 0);
