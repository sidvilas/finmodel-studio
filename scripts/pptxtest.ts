import fs from 'fs';
import { ENGINES, defaultProject, runModel } from '../src/engines';
import { deckBuffer } from '../src/exporters/pptxGenerator';
(async () => {
  const ids = (process.argv[2] ? process.argv[2].split(',') : ['dcf','lbo']) as any;
  const project = defaultProject(ids);
  const results = project.models.map((m) => runModel(m, project.scenario, project.currency));
  const buf = await deckBuffer(project, results);
  fs.writeFileSync('out/deck.pptx', Buffer.from(buf)); console.log('ok', buf.byteLength);
})().catch((e)=>{console.error(e);process.exit(1)});
