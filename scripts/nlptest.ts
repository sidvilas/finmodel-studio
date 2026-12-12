import { parsePrompt, buildProject } from '../src/utils/nlpEngine';
import { SAMPLES, parseSample } from '../src/utils/excelParser';
for (const s of SAMPLES) {
  const wb = parseSample(s);
  console.log('\n##', s.name, 'items:', wb.items.map(i=>i.key).join(','), 'datasets:', Object.keys(wb.datasets).join(','));
  console.log('wb entities', JSON.stringify(wb.entities));
  const n = parsePrompt(s.prompt, wb);
  console.log('models', n.models, 'ccy', n.currency, 'deck', n.wantsDeck, JSON.stringify(n.entities));
  const b = buildProject(n, wb);
  console.log(Object.entries(b.applied).map(([k,v])=>k+':'+v.length).join(' '));
}
const t = parsePrompt('Build a 5-year DCF and LBO for a company with revenue of $450m, 20% EBITDA margin, 8% growth, 60% debt at 7.5%, exit at 11x, WACC 10.5%, in INR crore');
console.log(JSON.stringify(t));
console.log(JSON.stringify(parsePrompt('Run all models for our group, bull case')));
