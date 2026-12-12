import fs from 'fs';
import { ENGINES, defaultProject, runModel } from '../src/engines';
import { workbookBuffer } from '../src/exporters/excelGenerator';
(async () => {
  const sc = (process.argv[2] || 'bear') as 'bear'|'bull';
  const project = defaultProject(ENGINES.map((e) => e.id)); project.scenario = sc;
  const results = project.models.map((m) => runModel(m, sc, project.currency));
  fs.writeFileSync('out/bundle_cached.xlsx', Buffer.from(await workbookBuffer(project, results, { cacheResults: true })));
  fs.writeFileSync('out/bundle_nocache.xlsx', Buffer.from(await workbookBuffer(project, results, { cacheResults: false })));
})();
