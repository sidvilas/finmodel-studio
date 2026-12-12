import type { Sens } from '../types/models';
import { fmtVal } from '../utils/format';
import { heat } from '../utils/heat';

export function SensitivityHeatmap({ s }: { s: Sens }) {
  const flat = s.values.flat().filter(Number.isFinite);
  const mn = Math.min(...flat), mx = Math.max(...flat);
  return (
    <div className="card overflow-x-auto p-4">
      <div className="mb-1 text-sm font-semibold text-navy-900">{s.title}</div>
      <div className="mb-3 text-xs text-slate-500">{s.rowLabel} down, {s.colLabel} across. Outlined cell is the base case.</div>
      <table className="w-full min-w-[420px] border-separate border-spacing-1 text-center text-sm">
        <thead>
          <tr>
            <th className="rounded bg-slate-600 px-2 py-2 text-[11px] font-semibold text-white">{s.rowLabel} / {s.colLabel}</th>
            {s.colVals.map((c, j) => <th key={j} className="rounded bg-navy-900 px-2 py-2 text-xs font-semibold text-white">{fmtVal(c, s.colFmt)}</th>)}
          </tr>
        </thead>
        <tbody>
          {s.rowVals.map((rv, i) => (
            <tr key={i}>
              <th className="rounded bg-navy-900 px-2 py-2 text-xs font-semibold text-white">{fmtVal(rv, s.rowFmt)}</th>
              {s.colVals.map((_c, j) => {
                const v = s.values[i][j];
                const base = i === s.baseRow && j === s.baseCol;
                return (
                  <td key={j} style={{ background: heat(v, mn, mx) }} className={`rounded px-2 py-2.5 tabular-nums ${base ? 'font-bold text-navy-900 ring-2 ring-navy-900' : 'text-slate-700'}`}>
                    {Number.isFinite(v) ? fmtVal(v, s.fmt) : 'n.m.'}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
