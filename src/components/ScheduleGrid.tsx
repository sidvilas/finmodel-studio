import type { Schedule } from '../types/models';
import { fmtVal } from '../utils/format';

const hasFormula = (f: unknown, c: number, from?: number): boolean => {
  if (typeof f === 'function') return (f as (c: number) => string | null)(c) !== null;
  return typeof f === 'string' && c >= (from ?? 0);
};

export function ScheduleGrid({ sch }: { sch: Schedule }) {
  return (
    <div className="card overflow-hidden">
      <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-navy-900">{sch.title}</div>
      <div className="scroll-thin max-h-[480px] overflow-auto">
        <table className="min-w-full border-separate border-spacing-0 text-sm tabular-nums">
          <thead>
            <tr>
              <th className="th sticky left-0 top-0 z-20 min-w-[260px] text-left">Line item</th>
              {sch.columns.map((c, i) => <th key={i} className="th sticky top-0 z-10 min-w-[84px] text-right">{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {sch.rows.map((r, ri) => (
              <tr key={r.id} className={ri % 2 ? 'bg-white' : 'bg-slate-50/60'}>
                <td className={`sticky left-0 z-10 border-b border-slate-100 px-3 py-1.5 ${ri % 2 ? 'bg-white' : 'bg-slate-50'} ${r.bold ? 'font-semibold text-navy-900' : 'text-slate-700'}`} style={{ paddingLeft: r.indent ? 28 : 12 }}>{r.label}</td>
                {sch.columns.map((_c, c) => {
                  const v = r.values[c];
                  const calc = hasFormula(r.f, c, r.fFrom);
                  const neg = Number.isFinite(v) && v < 0 && r.fmt === 'cur';
                  return (
                    <td key={c} className={`border-b border-slate-100 px-3 py-1.5 text-right ${calc ? 'formula-cell' : 'input-cell'} ${r.bold ? 'font-semibold' : ''} ${neg ? 'text-red-700' : ''}`}>
                      {fmtVal(v, r.fmt)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="border-t border-slate-100 px-4 py-1.5 text-[11px] text-slate-500"><span className="input-cell font-semibold">Blue</span> = input or history, <span className="font-semibold">black</span> = calculated. Edit drivers and input tables in the Assumptions panel.</div>
    </div>
  );
}
