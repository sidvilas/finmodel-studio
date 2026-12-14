import { CASES, buildCase } from '../src/utils/cases';
import { runModel } from '../src/engines';
import { healthChecks, worst } from '../src/utils/health';
let bad = 0;
const reported: Record<string, number> = { 'paytm-ipo': 139379, 'zomato-ipo': 59623, 'swiggy-ipo': 87299, 'oyo-prism-ipo': 22957 };
for (const c of CASES) {
  const p = buildCase(c);
  const res = p.models.map((m) => runModel(m, 'base', p.currency));
  const h = healthChecks(p, res);
  const lvl = worst(h);
  if (lvl === 'fail') { bad++; console.log('FAIL', c.id, h.filter((x) => x.level === 'fail').map((x) => x.msg)); }
  const r = res[0];
  if (c.id in reported) {
    const mcapCr = r.kpis.find((k) => k.label.startsWith('Post-money market cap'))!.value / 10;
    const price = r.kpis.find((k) => k.label.startsWith('Mid-point'))!.value;
    const dev = (mcapCr / reported[c.id] - 1) * 100;
    console.log(c.id.padEnd(15), 'price', price.toFixed(2), 'mcap cr', Math.round(mcapCr), 'reported', reported[c.id], 'diff %', dev.toFixed(2), '| EV/rev', r.kpis[5].value.toFixed(1), '| level', lvl);
    if (Math.abs(dev) > 1) { bad++; console.log('  mcap differs by more than 1%'); }
  } else console.log(c.id.padEnd(22), 'level', lvl, r.kpis.map((k) => k.value.toFixed(2)).join(' '));
}
if (bad) { console.log('FAILED', bad); process.exit(1); } else console.log('cases ok');
