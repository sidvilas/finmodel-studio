import { Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type { DatasetDef, DatasetRow, ModelState, ScenarioKey } from '../types/models';
import { ENGINE_MAP, defaultModelState, effectiveParams } from '../engines';
import { fmtVal } from '../utils/format';
import { NumInput } from './NumInput';
import { fullForm } from '../utils/glossary';

export function DatasetEditor({ def, rows, onChange }: { def: DatasetDef; rows: DatasetRow[]; onChange: (rows: DatasetRow[]) => void }) {
  const max = def.maxRows ?? 40;
  const blank = (): DatasetRow => Object.fromEntries(def.cols.map((c) => [c.key, c.text ? '' : 0]));
  return (
    <div className="mb-5">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-sm font-semibold text-navy-900">{def.label}</div>
        <button className="btn-ghost !px-2 !py-1 text-xs" disabled={rows.length >= max} onClick={() => onChange([...rows, blank()])}><Plus size={14} /> Add row</button>
      </div>
      <div className="scroll-thin overflow-x-auto rounded-lg border border-slate-200">
        <table className="min-w-full text-sm">
          <thead><tr>{def.cols.map((c) => <th key={c.key} className="th whitespace-nowrap text-left">{c.label}</th>)}<th className="th w-8" /></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={def.cols.length + 1} className="px-3 py-3 text-center text-xs text-slate-500">No rows. Add one, or upload a sheet with this table.</td></tr>}
            {rows.map((r, i) => (
              <tr key={i} className={i % 2 ? 'bg-white' : 'bg-slate-50/60'}>
                {def.cols.map((c) => (
                  <td key={c.key} className="px-2 py-1">
                    {c.text ? (
                      <input value={String(r[c.key] ?? '')} onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, [c.key]: e.target.value } : x)))} className="input-cell w-full min-w-[110px] rounded-md border border-slate-300 bg-amber-50/60 px-2 py-1.5 text-sm outline-none focus:border-navy-700" />
                    ) : (
                      <NumInput value={Number(r[c.key]) || 0} fmt={c.fmt} width="w-24" onChange={(v) => onChange(rows.map((x, j) => (j === i ? { ...x, [c.key]: v } : x)))} />
                    )}
                  </td>
                ))}
                <td className="px-1"><button aria-label="Remove row" className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" onClick={() => onChange(rows.filter((_x, j) => j !== i))}><Trash2 size={14} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AssumptionDrawer({ model, scenario, open, onClose, onChange }: { model: ModelState; scenario: ScenarioKey; open: boolean; onClose: () => void; onChange: (m: ModelState) => void }) {
  const e = ENGINE_MAP[model.model];
  const live = effectiveParams(model, scenario);
  const groups = Array.from(new Set(e.fields.map((f) => f.group)));
  return (
    <>
      <div className={`fixed inset-0 z-40 bg-slate-900/40 transition ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`} onClick={onClose} />
      <aside className={`fixed right-0 top-0 z-50 flex h-full w-full max-w-xl flex-col bg-white shadow-2xl transition-transform ${open ? 'translate-x-0' : 'translate-x-full'}`} aria-hidden={!open}>
        <div className="flex items-center justify-between border-b border-slate-200 bg-navy-900 px-5 py-4 text-white">
          <div>
            <div className="text-xs uppercase tracking-wider text-gold-400">Assumptions and drivers</div>
            <div className="text-base font-semibold">{e.label}</div>
          </div>
          <div className="flex items-center gap-2">
            <button className="btn !bg-white/10 !px-3 !py-1.5 text-xs text-white hover:!bg-white/20" onClick={() => onChange(defaultModelState(model.model))}><RotateCcw size={14} /> Reset</button>
            <button aria-label="Close" className="rounded p-1.5 hover:bg-white/10" onClick={onClose}><X size={20} /></button>
          </div>
        </div>
        <div className="scroll-thin flex-1 overflow-y-auto px-5 py-4">
          <p className="mb-4 text-xs text-slate-500">Blue cells are inputs on the <b>Base</b> case. The grey value shows what the selected scenario actually uses. Everything recalculates as you type.</p>
          {e.datasets.map((d) => (
            <DatasetEditor key={d.key} def={d} rows={model.datasets[d.key] ?? []} onChange={(rows) => onChange({ ...model, datasets: { ...model.datasets, [d.key]: rows } })} />
          ))}
          {groups.map((g) => (
            <section key={g} className="mb-5">
              <div className="mb-1 border-b border-gold-500 pb-1 text-xs font-bold uppercase tracking-wider text-navy-900">{g}</div>
              {e.fields.filter((f) => f.group === g).map((f) => {
                const base = model.params[f.key] ?? f.def;
                const lv = live[f.key];
                const differs = Math.abs(lv - base) > 1e-12;
                return (
                  <div key={f.key} className="flex items-center justify-between gap-3 border-b border-slate-100 py-1.5">
                    <label className="text-sm text-slate-700">{fullForm(f.label)}</label>
                    <div className="flex shrink-0 items-center gap-2">
                      {differs && <span className="text-[11px] tabular-nums text-slate-400" title="Value used in the selected scenario">{fmtVal(lv, f.fmt)}</span>}
                      <NumInput value={base} fmt={f.fmt} onChange={(v) => onChange({ ...model, params: { ...model.params, [f.key]: v } })} />
                    </div>
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      </aside>
    </>
  );
}
