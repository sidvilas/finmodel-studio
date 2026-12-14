import { useState } from 'react';
import type { ModelResult, Schedule } from '../types/models';
import { explain } from '../utils/trace';
import { fullForm } from '../utils/glossary';
import { fmtVal } from '../utils/format';
import { unitWord } from './UnitNote';

const hasFormula = (f: unknown, c: number, from?: number): boolean => {
  if (typeof f === 'function') return (f as (c: number) => string | null)(c) !== null;
  return typeof f === 'string' && c >= (from ?? 0);
};

const tplAt = (f: unknown, c: number, from?: number): string | null => (typeof f === 'function' ? (f as (c: number) => string | null)(c) : typeof f === 'string' && c >= (from ?? 0) ? f : null);

export function ScheduleGrid({ sch, result }: { sch: Schedule; result: ModelResult }) {
  const [pick, setPick] = useState<{ ri: number; c: number } | null>(null);
  const sel = pick ? (() => { const row = sch.rows[pick.ri]; const t = row ? tplAt(row.f, pick.c, row.fFrom) : null; return row && t ? { row, ...explain(t, result, sch.id), col: sch.columns[pick.c] } : null; })() : null;
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-navy-900"><span>{sch.title}</span><span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-medium text-sky-800">{result.currency} {unitWord(result.unit)}</span></div>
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
                <td className={`sticky left-0 z-10 border-b border-slate-100 px-3 py-1.5 ${ri % 2 ? 'bg-white' : 'bg-slate-50'} ${r.bold ? 'font-semibold text-navy-900' : 'text-slate-700'}`} style={{ paddingLeft: r.indent ? 28 : 12 }}>{fullForm(r.label)}</td>
                {sch.columns.map((_c, c) => {
                  const v = r.values[c];
                  const calc = hasFormula(r.f, c, r.fFrom);
                  const neg = Number.isFinite(v) && v < 0 && r.fmt === 'cur';
                  return (
                    <td key={c} onClick={calc ? () => setPick({ ri, c }) : undefined} className={`border-b border-slate-100 px-3 py-1.5 text-right ${calc ? 'formula-cell cursor-pointer hover:bg-gold-500/10' : 'input-cell'} ${pick && pick.ri === ri && pick.c === c ? 'ring-2 ring-inset ring-gold-500' : ''} ${r.bold ? 'font-semibold' : ''} ${neg ? 'text-red-700' : ''}`}>
                      {fmtVal(v, r.fmt)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sel && (
        <div className="border-t border-gold-500 bg-gold-500/5 px-4 py-2 text-xs text-slate-700">
          <div className="font-semibold text-navy-900">{fullForm(sel.row.label)}, {sel.col}</div>
          <div className="mt-0.5">Formula: {sel.words}</div>
          {sel.inputs.length > 0 && <div className="text-slate-500">Assumptions used: {sel.inputs.join('; ')}</div>}
          {sel.links.length > 0 && <div className="text-slate-500">Other lines used: {sel.links.join('; ')}</div>}
        </div>
      )}
      <div className="border-t border-slate-100 px-4 py-1.5 text-[11px] text-slate-500">Click any black figure to see the formula behind it. <span className="input-cell font-semibold">Blue</span> = input or history, <span className="font-semibold">black</span> = calculated. Edit drivers and input tables in the Assumptions panel.</div>
    </div>
  );
}
