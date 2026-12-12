import ExcelJS from 'exceljs';
(async () => {
  const a = new ExcelJS.Workbook(); await a.xlsx.readFile('out/bundle_cached.xlsx');
  const b = new ExcelJS.Workbook(); await b.xlsx.readFile('out/lo/bundle_nocache.xlsx');
  let total = 0, bad = 0, err = 0; const byModelBad: Record<string, number> = {}; const samples: string[] = [];
  a.eachSheet((wsA) => {
    const wsB = b.getWorksheet(wsA.name)!;
    // find model by nearest preceding bar on col A (best-effort label)
    let model = '';
    wsA.eachRow((row, rn) => {
      const c1 = row.getCell(1).value; if (typeof c1 === 'string' && row.getCell(1).fill && (row.getCell(1).fill as any).fgColor?.argb === 'FF334155') model = c1.split('  (')[0];
      row.eachCell((cell, cn) => {
        const v: any = cell.value;
        if (v && typeof v === 'object' && 'formula' in v) {
          total++;
          const exp = v.result; const got: any = wsB.getCell(rn, cn).value;
          const gv = got && typeof got === 'object' && 'result' in got ? got.result : got;
          if (typeof gv === 'string' && gv.startsWith('#') || (got && typeof got === 'object' && 'error' in got)) { err++; if (samples.length < 25) samples.push(`ERR ${wsA.name}!${cell.address} ${v.formula.slice(0,90)} -> ${JSON.stringify(got)}`); byModelBad[model] = (byModelBad[model]||0)+1; return; }
          if (typeof exp === 'number') {
            const g = typeof gv === 'number' ? gv : NaN;
            const tol = 1e-6 * Math.max(1, Math.abs(exp)) + 1e-6;
            if (!(Math.abs(g - exp) <= Math.max(tol, 0.002 * Math.abs(exp)))) { bad++; byModelBad[model] = (byModelBad[model]||0)+1; if (samples.length < 25) samples.push(`DIFF ${wsA.name}!${cell.address} exp ${exp} got ${gv} :: ${v.formula.slice(0,100)}`); }
          }
        }
      });
    });
  });
  console.log({ total, bad, err }); console.log(byModelBad); console.log(samples.join('\n'));
})();
