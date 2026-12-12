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
process.exit(fail ? 1 : 0);
