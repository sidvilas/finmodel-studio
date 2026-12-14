import { useState } from 'react';
import { CheckCircle2, ChevronDown, Info, XCircle, AlertTriangle } from 'lucide-react';
import type { Narrative } from '../utils/narrative';

export const Note = ({ text, title = 'How to read this' }: { text: string; title?: string }) => text ? (
  <div className="flex gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 text-[13px] leading-relaxed text-slate-600">
    <Info size={14} className="mt-0.5 shrink-0 text-gold-600" />
    <p><span className="font-semibold text-navy-900">{title}. </span>{text}</p>
  </div>
) : null;

const H = ({ n, children }: { n?: string; children: React.ReactNode }) => (
  <div className="mb-2 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-navy-900">{n && <span className="rounded bg-navy-900 px-1.5 py-0.5 text-[11px] text-white">{n}</span>}{children}</div>
);

export function AboutCard({ nar }: { nar: Narrative }) {
  return (
    <section className="card p-5">
      <H n="1">About this analysis</H>
      <div className="grid gap-5 md:grid-cols-3">
        <div><div className="mb-1 border-b border-gold-500 pb-1 text-xs font-bold uppercase tracking-wider text-navy-900">Why we are doing this</div>{nar.why.map((t) => <p key={t} className="mb-2 text-sm leading-relaxed text-slate-700">{t}</p>)}</div>
        <div><div className="mb-1 border-b border-gold-500 pb-1 text-xs font-bold uppercase tracking-wider text-navy-900">How it works</div>{nar.how.map((t) => <p key={t} className="mb-2 text-sm leading-relaxed text-slate-700">{t}</p>)}</div>
        <div>
          <div className="mb-1 border-b border-gold-500 pb-1 text-xs font-bold uppercase tracking-wider text-navy-900">What it assumes</div>
          <ul className="list-disc space-y-1 pl-4 text-sm leading-relaxed text-slate-700">{nar.assumes.map((t) => <li key={t}>{t}</li>)}</ul>
          <div className="mb-1 mt-3 border-b border-slate-300 pb-1 text-xs font-bold uppercase tracking-wider text-navy-900">What it does not do</div>
          <ul className="list-disc space-y-1 pl-4 text-sm leading-relaxed text-slate-700">{nar.doesNot.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      </div>
    </section>
  );
}

export function InputsCard({ nar }: { nar: Narrative }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="card overflow-hidden">
      <button className="flex w-full items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2 text-left" onClick={() => setOpen(!open)}>
        <span className="text-sm font-semibold text-navy-900">2. What you are assuming: every input, its source, and the bear and bull values</span>
        <ChevronDown size={16} className={`transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="bg-slate-50 text-left text-[11px] uppercase tracking-wider text-slate-500"><th className="px-4 py-1.5">Input</th><th className="px-2 py-1.5 text-right">Base</th><th className="px-2 py-1.5 text-right">Bear</th><th className="px-2 py-1.5 text-right">Bull</th><th className="px-4 py-1.5">Where it came from</th></tr></thead>
            <tbody>
              {nar.inputs.map((g) => (
                <>
                  <tr key={g.group}><td colSpan={5} className="border-y border-slate-200 bg-slate-100/70 px-4 py-1 text-xs font-bold uppercase tracking-wider text-navy-900">{g.group}</td></tr>
                  {g.rows.map((x) => (
                    <tr key={g.group + x.label} className="border-b border-slate-100">
                      <td className="px-4 py-1.5 text-slate-700">{x.label}</td>
                      <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-navy-900">{x.value}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-red-700">{x.bear ?? <span className="text-slate-300">same</span>}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-emerald-700">{x.bull ?? <span className="text-slate-300">same</span>}</td>
                      <td className="px-4 py-1.5 text-xs text-slate-500">{x.source}</td>
                    </tr>
                  ))}
                </>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Note title="Why this table matters" text="Every result on this page follows from these inputs. Anything marked 'Shipped default' is a typical placeholder, not your data. Replace those before relying on the answer." />
    </section>
  );
}

export function ValueGroups({ nar }: { nar: Narrative }) {
  return (
    <section className="card overflow-hidden">
      <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-navy-900">Results in detail, with what each one means</div>
      {nar.kvGroups.map((g) => (
        <div key={g.group}>
          <div className="border-b border-slate-200 bg-slate-100/70 px-4 py-1 text-xs font-bold uppercase tracking-wider text-navy-900">{g.group}</div>
          <p className="px-4 py-1.5 text-[13px] text-slate-500">{g.note}</p>
          {g.items.map((x) => (
            <div key={x.label} className="grid grid-cols-12 gap-3 border-t border-slate-100 px-4 py-1.5 text-sm">
              <span className="col-span-5 text-slate-700">{x.label}</span>
              <span className="col-span-2 text-right font-semibold tabular-nums text-navy-900">{x.value}</span>
              <span className="col-span-5 text-xs leading-snug text-slate-500">{x.meaning}</span>
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}

export function ScenarioCard({ nar }: { nar: Narrative }) {
  return (
    <section className="card overflow-hidden">
      <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-navy-900">Bear, base and bull: how much the answer depends on the assumptions</div>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-[11px] uppercase tracking-wider text-slate-500">{nar.scenario.head.map((h, i) => <th key={h} className={`px-4 py-1.5 ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
        <tbody>{nar.scenario.rows.map((r) => <tr key={r[0]} className="border-t border-slate-100">{r.map((c, i) => <td key={i} className={`px-4 py-1.5 ${i ? 'text-right tabular-nums font-semibold text-navy-900' : 'text-slate-700'}`}>{c}</td>)}</tr>)}</tbody>
      </table>
      <Note text={nar.scenario.note} title="Reading the scenarios" />
    </section>
  );
}

export function DecisionCard({ nar }: { nar: Narrative }) {
  const ico = { pass: <CheckCircle2 size={18} className="text-emerald-600" />, watch: <AlertTriangle size={18} className="text-amber-600" />, fail: <XCircle size={18} className="text-red-600" /> };
  return (
    <section className="card overflow-hidden">
      <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-navy-900">Decision test: is this safe to act on?</div>
      {nar.decision.map((d) => (
        <div key={d.test} className="flex gap-3 border-b border-slate-100 px-4 py-2.5 last:border-0">
          <span className="mt-0.5">{ico[d.level]}</span>
          <div className="text-sm"><div className="font-semibold text-navy-900">{d.test}</div><div className="text-slate-700">{d.result}</div><div className="text-xs text-slate-500">{d.why}</div></div>
        </div>
      ))}
      <div className="border-t border-slate-200 px-4 py-3 text-sm">
        <div className="mb-1 font-semibold text-navy-900">Next steps before committing money</div>
        <ol className="list-decimal space-y-1 pl-5 text-slate-700">{nar.next.map((n) => <li key={n}>{n}</li>)}</ol>
      </div>
      <Note title="What this test is" text="A set of fixed checks on the model's own results. It does not know your risk appetite or hurdle rate, so a pass means the numbers hold together, not that the decision is right." />
    </section>
  );
}
