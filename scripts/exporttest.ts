import fs from 'fs';
import { ENGINES, defaultProject, runModel } from '../src/engines';
import { workbookBuffer } from '../src/exporters/excelGenerator';
(async () => {
  const project = defaultProject(ENGINES.map((e) => e.id));
  const results = project.models.map((m) => runModel(m, project.scenario, project.currency));
  for (const cache of [true, false]) {
    const buf = await workbookBuffer(project, results, { cacheResults: cache });
    fs.writeFileSync(`out/bundle_${cache ? 'cached' : 'nocache'}.xlsx`, Buffer.from(buf));
    console.log('written', cache, buf.byteLength);
  }
  // no-formula KV / KPI report
  for (const r of results) {
    const nf = r.valuation.filter((k) => !k.f).length;
    const nk = r.kpis.filter((k) => !k.f).length;
    console.log(r.modelId.padEnd(15), 'KV', r.valuation.length, 'noF', nf, '| KPI noF', nk, '| sens f', !!r.sens?.f);
  }
})().catch((e) => { console.error(e); process.exit(1); });
