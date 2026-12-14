import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, BookMarked, BookOpen, CheckCircle2, ClipboardList, Coins, FileUp, Gavel, Info, KeyRound, Save, ShieldCheck, Sparkles, Trash2, X, XCircle } from 'lucide-react';
import type { CurrencyCode, Framework, LlmSettings, ModelResult, PolicyNote, ProjectState, RuleRow } from '../types/models';
import { ENGINE_MAP, defaultModelState } from '../engines';
import { AiGuide } from './AiGuide';
import { UnitBanner } from './UnitNote';
import { fullForm } from '../utils/glossary';
import { fmtVal } from '../utils/format';
import { NumInput } from './NumInput';
import { APP_VERSION, COMMON_ASSUMES, ENGINE_LIBRARY_VERSION, FRAMEWORKS, FRAMEWORK_DIFFS, FX_NOTE, GLOBAL_LIMITS, MODEL_NOTES, RULES_LIBRARY, CURRENCIES, DEFAULT_FX_ASOF, fingerprint } from '../utils/meta';
import { convertProject, fxTable, rateBetween } from '../utils/currency';
import { healthChecks, worst } from '../utils/health';
import { GLOSSARY } from '../utils/glossary';
import { scanDocument } from '../utils/docscan';
import { suggestPolicyNotes } from '../utils/ai';
import { readUploads } from '../utils/uploads';
import { llmEnabled } from '../utils/nlpEngine';
import { saveBlob } from '../utils/download';

type Tab = 'case' | 'assume' | 'currency' | 'rules' | 'checks' | 'limits' | 'glossary' | 'ai' | 'project';
const TABS: { id: Tab; label: string; icon: typeof Info }[] = [
  { id: 'case', label: 'Case notes', icon: BookMarked },
  { id: 'assume', label: 'Assumptions', icon: ClipboardList },
  { id: 'currency', label: 'Currency', icon: Coins },
  { id: 'rules', label: 'Accounting and rules', icon: Gavel },
  { id: 'checks', label: 'Checks', icon: ShieldCheck },
  { id: 'limits', label: 'What it assumes and does not do', icon: AlertTriangle },
  { id: 'glossary', label: 'Glossary', icon: BookOpen },
  { id: 'ai', label: 'AI: on and off', icon: Sparkles },
  { id: 'project', label: 'Project and cases', icon: Save },
];

export function ProjectHub(props: { project: ProjectState; setProject: (p: ProjectState) => void; results: ModelResult[]; llm: LlmSettings; openSettings: () => void; onClose: () => void; initialTab?: Tab; targetCurrency?: CurrencyCode }) {
  const [tab, setTab] = useState<Tab>(props.initialTab ?? 'assume');
  const { project, setProject, results } = props;
  const checks = useMemo(() => healthChecks(project, results), [project, results]);
  const w = worst(checks);
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-100">
      <div className="flex items-center justify-between border-b border-slate-200 bg-navy-900 px-4 py-3 text-white">
        <div>
          <div className="text-xs uppercase tracking-wider text-gold-400">Project hub</div>
          <div className="text-base font-semibold">{project.name}</div>
        </div>
        <button aria-label="Close project hub" className="rounded p-1.5 hover:bg-white/10" onClick={props.onClose}><X size={20} /></button>
      </div>
      <div className="scroll-thin flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3">
        {TABS.filter((t) => t.id !== 'case' || project.caseInfo).map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={`flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium ${tab === t.id ? 'border-gold-500 text-navy-900' : 'border-transparent text-slate-500 hover:text-navy-900'}`}>
            <t.icon size={15} /> {t.label}
            {t.id === 'checks' && <span className={`ml-1 inline-block h-2 w-2 rounded-full ${w === 'fail' ? 'bg-red-500' : w === 'warn' ? 'bg-amber-500' : 'bg-emerald-500'}`} />}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-4 py-5">
          {tab === 'case' && project.caseInfo && <CaseTab info={project.caseInfo} />}
          {tab === 'assume' && <><div className="mb-3"><UnitBanner currency={project.currency} unit={results[0]?.unit ?? 'm'} /></div><AssumptionRegister project={project} setProject={setProject} /></>}
          {tab === 'currency' && <CurrencyTab project={project} setProject={setProject} target={props.targetCurrency} />}
          {tab === 'rules' && <RulesTab project={project} setProject={setProject} llm={props.llm} openSettings={props.openSettings} />}
          {tab === 'checks' && <ChecksTab checks={checks} />}
          {tab === 'limits' && <LimitsTab project={project} />}
          {tab === 'glossary' && <GlossaryTab />}
          {tab === 'ai' && <AiTab llm={props.llm} openSettings={props.openSettings} project={project} />}
          {tab === 'project' && <ProjectTab project={project} setProject={setProject} />}
        </div>
      </div>
    </div>
  );
}

const H = ({ children }: { children: React.ReactNode }) => <h2 className="mb-2 mt-1 text-sm font-bold uppercase tracking-wider text-navy-900">{children}</h2>;
const P = ({ children }: { children: React.ReactNode }) => <p className="mb-3 text-sm leading-relaxed text-slate-600">{children}</p>;

/* ------------------------------- assumptions ------------------------------- */
function AssumptionRegister({ project, setProject }: { project: ProjectState; setProject: (p: ProjectState) => void }) {
  const [only, setOnly] = useState<'all' | 'changed'>('all');
  const set = (mi: number, key: string, v: number) => {
    const models = project.models.map((m, i) => (i === mi ? { ...m, params: { ...m.params, [key]: v } } : m));
    setProject({ ...project, models, sources: { ...(project.sources ?? {}), [`${project.models[mi].model}.${key}`]: 'Entered or edited by you' } });
  };
  const reset = (mi: number, key: string, def: number) => {
    const models = project.models.map((m, i) => (i === mi ? { ...m, params: { ...m.params, [key]: def } } : m));
    const src = { ...(project.sources ?? {}) }; delete src[`${project.models[mi].model}.${key}`];
    setProject({ ...project, models, sources: src });
  };
  return (
    <>
      <H>Every assumption in one place</H>
      <P>Each number the models use is listed here with where it came from. Change any blue figure and everything recalculates. Figures marked "Shipped default" are only examples: replace them with your own before you rely on a result. The Excel file carries the same list with the source in the last column.</P>
      <div className="mb-3 inline-flex overflow-hidden rounded-lg border border-slate-300 text-xs font-semibold">
        <button className={`px-3 py-1.5 ${only === 'all' ? 'bg-navy-900 text-white' : 'bg-white'}`} onClick={() => setOnly('all')}>All inputs</button>
        <button className={`px-3 py-1.5 ${only === 'changed' ? 'bg-navy-900 text-white' : 'bg-white'}`} onClick={() => setOnly('changed')}>Changed or read from files</button>
      </div>
      {project.models.map((m, mi) => {
        const e = ENGINE_MAP[m.model];
        const groups = Array.from(new Set(e.fields.map((f) => f.group)));
        return (
          <section key={m.model} className="card mb-4 overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-navy-900">{fullForm(e.label)}</div>
            {groups.map((g) => {
              const fs = e.fields.filter((f) => f.group === g && (only === 'all' || (project.sources ?? {})[`${m.model}.${f.key}`]));
              if (!fs.length) return null;
              return (
                <div key={g}>
                  <div className="bg-white px-4 pt-2 text-[11px] font-bold uppercase tracking-wider text-gold-600">{g}</div>
                  {fs.map((f) => {
                    const v = m.params[f.key] ?? f.def; const src = (project.sources ?? {})[`${m.model}.${f.key}`];
                    return (
                      <div key={f.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 px-4 py-1.5">
                        <div className="min-w-0 flex-1 basis-56 text-sm text-slate-700">{fullForm(f.label)}</div>
                        <NumInput value={v} fmt={f.fmt} onChange={(x) => set(mi, f.key, x)} />
                        <div className={`basis-48 text-xs ${src ? 'text-emerald-700' : 'text-slate-400'}`}>{src ?? 'Shipped default (example)'}</div>
                        {Math.abs(v - f.def) > 1e-12 && <button className="text-xs text-slate-400 underline hover:text-navy-900" onClick={() => reset(mi, f.key, f.def)}>reset</button>}
                      </div>
                    );
                  })}
                </div>
              );
            })}
            {e.datasets.some((d) => (m.datasets[d.key] ?? []).length > 0) && <div className="px-4 py-2 text-xs text-slate-500">Tables ({e.datasets.filter((d) => (m.datasets[d.key] ?? []).length).map((d) => d.label).join(', ')}) are edited in the Assumptions drawer on the model page.</div>}
          </section>
        );
      })}
    </>
  );
}

/* --------------------------------- currency -------------------------------- */
function CurrencyTab({ project, setProject, target }: { project: ProjectState; setProject: (p: ProjectState) => void; target?: CurrencyCode }) {
  const fx = fxTable(project);
  const [to, setTo] = useState<CurrencyCode>(target ?? project.currency);
  const k = rateBetween(project, project.currency, to);
  const setRate = (c: CurrencyCode, v: number) => setProject({ ...project, fx: { ...(project.fx ?? {}), [c]: v > 0 ? v : fx[c] }, fxAsOf: project.fxAsOf?.includes('edited') ? project.fxAsOf : `${new Date().toISOString().slice(0, 10)} (edited by you)` });
  return (
    <>
      <H>Currency</H>
      <P>The reporting currency is {project.currency}. Switching it in the header changes only the label. To restate the amounts, convert here. The conversion uses the rates below, which are indicative and not a live feed. Replace them with the rate your treasury or auditor uses, and record its date.</P>
      <div className="card mb-4 p-4">
        <div className="mb-2 text-xs text-slate-500">{FX_NOTE}</div>
        <div className="mb-2 text-xs font-semibold text-slate-600">Rates as of: {project.fxAsOf ?? DEFAULT_FX_ASOF}</div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {CURRENCIES.map((c) => (
            <label key={c} className="block text-xs text-slate-500">{c} per 1 USD
              <NumInput value={fx[c]} fmt="price" width="w-full" onChange={(v) => setRate(c, v)} />
            </label>
          ))}
        </div>
        <label className="mt-3 block text-xs text-slate-500">Rate date or source note
          <input className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" value={project.fxAsOf ?? ''} placeholder="e.g. Treasury rate, 31 Dec 2026" onChange={(e) => setProject({ ...project, fxAsOf: e.target.value })} />
        </label>
      </div>
      <div className="card p-4">
        <div className="mb-2 text-sm font-semibold text-navy-900">Convert all amounts</div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>From {project.currency} to</span>
          <select className="rounded border border-slate-300 px-2 py-1" value={to} onChange={(e) => setTo(e.target.value as CurrencyCode)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
          <span className="text-slate-500">at 1 {project.currency} = {k.toFixed(4)} {to}</span>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn-primary text-sm" disabled={to === project.currency} onClick={() => setProject(convertProject(project, to))}>Convert the amounts</button>
          <button className="btn-ghost text-sm" disabled={to === project.currency} onClick={() => setProject({ ...project, currency: to })}>Only change the label</button>
        </div>
        <p className="mt-3 text-xs text-slate-500">Converted: money inputs, prices and money columns in tables. Not converted: percentages, multiples, counts, and the consolidation model's tables, which carry their own entity currencies. Rates are applied once at a single rate, so averages and closing rates are not separated. Converting back and forth is not exact because of rounding in your inputs.</p>
      </div>
    </>
  );
}

/* --------------------------- accounting and rules -------------------------- */
function RulesTab({ project, setProject, llm, openSettings }: { project: ProjectState; setProject: (p: ProjectState) => void; llm: LlmSettings; openSettings: () => void }) {
  const fw = project.framework ?? 'IFRS';
  const b = project.bridge ?? { reportedEbitda: 0, leaseExpense: 0, leaseLiability: 0, devCosts: 0, netDebtExLeases: 0, enterpriseValue: 0 };
  const [typed, setTyped] = useState({ title: '', text: '' });
  const [docText, setDocText] = useState(''); const [docName, setDocName] = useState('');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const policies = project.policies ?? [];
  const addPolicies = (n: PolicyNote[]) => setProject({ ...project, policies: [...policies, ...n] });
  const toggle = (id: string) => setProject({ ...project, policies: policies.map((x) => (x.id === id ? { ...x, confirmed: !x.confirmed } : x)) });
  const drop = (id: string) => setProject({ ...project, policies: policies.filter((x) => x.id !== id) });
  const onFile = async (f: File | undefined) => {
    if (!f) return; setBusy(true); setMsg('');
    try { const r = await readUploads([f]); setDocText(r.docText); setDocName(f.name); setMsg(r.warnings.map((x) => x.msg).join(' ') || `Read ${r.docText.length.toLocaleString()} characters.`); }
    catch (e) { setMsg(e instanceof Error ? e.message : 'Could not read the file.'); } finally { setBusy(false); }
  };
  const scan = () => { const r = scanDocument(docText, docName || 'pasted text'); if (!r.notes.length) setMsg('No known topics were found in this text. Try the AI reader, or add a note by hand.'); else { addPolicies(r.notes); setMsg(`Found ${r.topics.length} topics: ${r.topics.map((t) => t.title).join(', ')}. Review the notes below and confirm the ones you want kept.`); } };
  const ai = async () => {
    setBusy(true); setMsg('');
    try { const r = await suggestPolicyNotes(docText, docName || 'pasted text', llm); setProject({ ...project, policies: [...policies, ...r.notes], aiUsed: true }); setMsg(`AI proposed ${r.notes.length} rules${r.dropped ? `; ${r.dropped} were dropped because their quoted line was not found in the text` : ''}${r.truncated ? '. Only the first part of a long document was read' : ''}. Nothing is applied until you confirm.`); }
    catch (e) { setMsg(`AI reading failed: ${e instanceof Error ? e.message : 'request failed'}. The keyword scan still works.`); } finally { setBusy(false); }
  };
  const setBridge = (k: keyof typeof b, v: number) => setProject({ ...project, bridge: { ...b, [k]: v } });
  const eI = fw === 'USGAAP' ? b.reportedEbitda + b.leaseExpense + b.devCosts : b.reportedEbitda;
  const eU = fw === 'USGAAP' ? b.reportedEbitda : b.reportedEbitda - b.leaseExpense - b.devCosts;
  const evI = b.enterpriseValue + b.leaseLiability, evU = b.enterpriseValue;
  const rules = project.rules ?? [];
  const addRule = (r: RuleRow) => { if (!rules.some((x) => x.id === r.id)) setProject({ ...project, rules: [...rules, r] }); };
  return (
    <>
      <H>Accounting framework</H>
      <P>Pick the framework your numbers are reported under. It drives the bridge below and the notes in the Excel file. It does not change the core calculations: these models do not produce full reports under two frameworks at once.</P>
      <div className="mb-4 flex flex-wrap gap-2">
        {FRAMEWORKS.map((f) => <button key={f.id} onClick={() => setProject({ ...project, framework: f.id as Framework })} className={`chip ${fw === f.id ? 'border-navy-900 bg-navy-900 text-white' : 'border-slate-300 bg-white'}`}>{f.short}</button>)}
      </div>
      <div className="card mb-5 overflow-hidden">
        <div className="scroll-thin overflow-x-auto"><table className="min-w-full text-xs"><thead><tr><th className="th text-left">Topic</th><th className="th text-left">IFRS</th><th className="th text-left">US GAAP</th><th className="th text-left">Ind AS</th><th className="th text-left">Effect on numbers</th></tr></thead>
          <tbody>{FRAMEWORK_DIFFS.map((d) => <tr key={d.topic} className="border-t border-slate-100 align-top"><td className="px-3 py-2 font-semibold">{d.topic}</td><td className="px-3 py-2">{d.ifrs}</td><td className="px-3 py-2">{d.usgaap}</td><td className="px-3 py-2">{d.indas}</td><td className="px-3 py-2">{d.effect}</td></tr>)}</tbody></table></div>
        <div className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-500">Plain summaries for orientation. Confirm against the standards for your facts.</div>
      </div>

      <H>Lease and development-cost bridge</H>
      <P>Enter your reported figures to see how enterprise value to EBITDA changes between bases. The same figures drive a live bridge on the Accounting and Rules sheet in Excel.</P>
      <div className="card mb-5 p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {([['reportedEbitda', 'Reported earnings before interest, tax, depreciation and amortisation (EBITDA)'], ['leaseExpense', 'Annual operating lease expense'], ['devCosts', 'Development costs capitalised in the year'], ['leaseLiability', 'Lease liabilities'], ['netDebtExLeases', 'Net debt excluding lease liabilities'], ['enterpriseValue', 'Enterprise value (leases excluded)']] as const).map(([k, l]) => (
            <label key={k} className="block text-xs text-slate-500">{l}<NumInput value={b[k]} fmt="cur" width="w-full" onChange={(v) => setBridge(k, v)} /></label>
          ))}
        </div>
        {b.reportedEbitda > 0 && (
          <div className="mt-4 grid grid-cols-3 gap-2 text-center text-sm">
            <div className="rounded-lg bg-slate-50 p-3"><div className="text-xs text-slate-500">IFRS and Ind AS basis</div><div className="font-bold text-navy-900">{fmtVal(eI, 'cur')} EBITDA</div><div className="text-xs">{eI ? (evI / eI).toFixed(2) : 'n.m.'}x enterprise value / EBITDA</div></div>
            <div className="rounded-lg bg-slate-50 p-3"><div className="text-xs text-slate-500">US GAAP basis</div><div className="font-bold text-navy-900">{fmtVal(eU, 'cur')} EBITDA</div><div className="text-xs">{eU ? (evU / eU).toFixed(2) : 'n.m.'}x enterprise value / EBITDA</div></div>
            <div className="rounded-lg bg-gold-500/10 p-3"><div className="text-xs text-slate-500">Difference</div><div className="font-bold text-navy-900">{fmtVal(eI - eU, 'cur')}</div><div className="text-xs">in EBITDA</div></div>
          </div>
        )}
      </div>

      <H>Tax and interest rules library</H>
      <P>Reference rules by country. "Checked" means it was read against a published source on the date shown. Others are general knowledge and need your confirmation. Adding a rule records it in the Excel file. It does not change any calculation: set the matching input yourself.</P>
      <div className="card mb-5 divide-y divide-slate-100">
        {RULES_LIBRARY.map((r) => (
          <div key={r.id} className="flex flex-wrap items-start gap-3 px-4 py-2.5 text-sm">
            <div className="min-w-0 flex-1 basis-64"><div className="font-semibold text-navy-900">{r.country}: {r.label}</div><div className="text-slate-600">{r.value}</div><div className="text-xs text-slate-400">{r.note}</div></div>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${r.verified ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{r.verified ? `Checked, ${r.asOf}` : 'Confirm before use'}</span>
            <button className="btn-ghost !px-2 !py-1 text-xs" disabled={rules.some((x) => x.id === r.id)} onClick={() => addRule({ id: r.id, label: `${r.country}: ${r.label}`, value: r.value, note: r.note, source: r.source, asOf: r.asOf })}>{rules.some((x) => x.id === r.id) ? 'Added' : 'Add to this case'}</button>
          </div>
        ))}
      </div>

      <H>Your own documents and rules</H>
      <P>Upload or paste an accounting policy, a standard, a tax memo or a term sheet. The free scan looks for known topics and shows the lines it found. The optional AI reader proposes rules with the exact quoted line, and drops any rule whose quote is not in your text. Nothing is applied to the numbers either way. Everything you keep is recorded in the Excel file.</P>
      <div className="card mb-4 p-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <button className="btn-ghost text-sm" onClick={() => fileRef.current?.click()} disabled={busy}><FileUp size={15} /> Upload PDF, Word, text or Excel</button>
          <input ref={fileRef} type="file" hidden accept=".pdf,.docx,.txt,.md,.csv,.xlsx,.html,.json" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
          {docName && <span className="text-xs text-slate-500">{docName}</span>}
        </div>
        <textarea className="h-28 w-full rounded-lg border border-slate-300 p-2 text-sm" placeholder="Or paste the text of the policy, standard or memo here" value={docText} onChange={(e) => setDocText(e.target.value)} />
        <div className="mt-2 flex flex-wrap gap-2">
          <button className="btn-primary text-sm" disabled={!docText.trim() || busy} onClick={scan}>Scan for topics (free)</button>
          <button className="btn-ghost text-sm" disabled={!docText.trim() || busy || !llmEnabled(llm)} onClick={ai}><Sparkles size={15} /> Read with AI (optional)</button>
          {!llmEnabled(llm) && <button className="text-xs text-navy-700 underline" onClick={openSettings}>Turn on AI with your own key</button>}
        </div>
        {msg && <div className="mt-2 rounded bg-slate-50 p-2 text-xs text-slate-600">{msg}</div>}
        <div className="mt-4 border-t border-slate-100 pt-3">
          <div className="mb-1 text-xs font-semibold text-slate-600">Add a note by hand</div>
          <input className="mb-2 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" placeholder="Title, e.g. Lease policy" value={typed.title} onChange={(e) => setTyped({ ...typed, title: e.target.value })} />
          <textarea className="h-16 w-full rounded-md border border-slate-300 p-2 text-sm" placeholder="What the rule says and what to check in the model" value={typed.text} onChange={(e) => setTyped({ ...typed, text: e.target.value })} />
          <button className="btn-ghost mt-2 text-sm" disabled={!typed.title.trim() || !typed.text.trim()} onClick={() => { addPolicies([{ id: `typed-${Date.now()}`, title: typed.title.trim(), text: typed.text.trim(), source: 'typed', topics: [], confirmed: true }]); setTyped({ title: '', text: '' }); }}>Add note</button>
        </div>
      </div>
      {policies.length > 0 && (
        <div className="card mb-4 divide-y divide-slate-100">
          {policies.map((n) => (
            <div key={n.id} className="px-4 py-2.5 text-sm">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1"><div className="font-semibold text-navy-900">{n.title} <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">{n.source === 'ai' ? 'AI-suggested' : n.source === 'uploaded' ? 'From scan' : n.source === 'typed' ? 'Typed' : 'Library'}</span></div>
                  <div className="text-slate-600">{n.text}</div>
                  {n.quote && <div className="mt-1 border-l-2 border-gold-500 pl-2 text-xs italic text-slate-500">“{n.quote}”{n.where ? ` (${n.where})` : ''}</div>}
                </div>
                <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={n.confirmed} onChange={() => toggle(n.id)} /> Keep</label>
                <button aria-label="Remove" className="text-slate-400 hover:text-red-600" onClick={() => drop(n.id)}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/* ----------------------------------- checks -------------------------------- */
function ChecksTab({ checks }: { checks: ReturnType<typeof healthChecks> }) {
  const order = { fail: 0, warn: 1, ok: 2 } as const;
  const sorted = [...checks].sort((a, b) => order[a.level] - order[b.level]);
  const n = (l: string) => checks.filter((c) => c.level === l).length;
  return (
    <>
      <H>Model checks</H>
      <P>These run on every change. Failures mean a result should not be used. Reviews mean it is worth a second look. The Excel file repeats these and adds live formula checks.</P>
      <div className="mb-3 flex gap-2 text-xs font-semibold"><span className="rounded-full bg-red-50 px-3 py-1 text-red-700">{n('fail')} failed</span><span className="rounded-full bg-amber-50 px-3 py-1 text-amber-700">{n('warn')} to review</span><span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-700">{n('ok')} passed</span></div>
      <div className="card divide-y divide-slate-100">
        {sorted.map((c, i) => (
          <div key={i} className="flex items-start gap-3 px-4 py-2 text-sm">
            {c.level === 'fail' ? <XCircle size={17} className="mt-0.5 shrink-0 text-red-600" /> : c.level === 'warn' ? <AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-600" /> : <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-600" />}
            <div><span className="font-semibold text-navy-900">{c.model}</span> <span className="text-xs text-slate-400">{c.area}</span><div className="text-slate-600">{c.msg}</div></div>
          </div>
        ))}
      </div>
    </>
  );
}

/* ----------------------------------- limits -------------------------------- */
function LimitsTab({ project }: { project: ProjectState }) {
  return (
    <>
      <H>What every model assumes</H>
      <ul className="card mb-5 list-disc space-y-1 p-4 pl-8 text-sm text-slate-700">{COMMON_ASSUMES.map((t) => <li key={t}>{t}</li>)}</ul>
      <H>What the tool does not do</H>
      <ul className="card mb-5 list-disc space-y-1 p-4 pl-8 text-sm text-slate-700">{GLOBAL_LIMITS.map((t) => <li key={t}>{t}</li>)}</ul>
      <H>Model by model</H>
      {project.models.map((m) => (
        <section key={m.model} className="card mb-3 p-4">
          <div className="mb-2 text-sm font-semibold text-navy-900">{fullForm(ENGINE_MAP[m.model].label)}</div>
          <div className="grid gap-4 md:grid-cols-2">
            <div><div className="mb-1 text-xs font-bold uppercase tracking-wider text-emerald-700">Assumes</div><ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">{MODEL_NOTES[m.model].assumes.map((t) => <li key={t}>{t}</li>)}</ul></div>
            <div><div className="mb-1 text-xs font-bold uppercase tracking-wider text-red-700">Does not do</div><ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">{MODEL_NOTES[m.model].doesNot.map((t) => <li key={t}>{t}</li>)}</ul></div>
          </div>
        </section>
      ))}
    </>
  );
}

/* --------------------------------- glossary -------------------------------- */
function GlossaryTab() {
  const [q, setQ] = useState('');
  const list = GLOSSARY.filter((t) => `${t.abbr} ${t.full} ${t.what}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.abbr.localeCompare(b.abbr));
  return (
    <>
      <H>Glossary</H>
      <input className="mb-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="Search a term" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="card divide-y divide-slate-100">{list.map((t) => <div key={t.abbr} className="px-4 py-2 text-sm"><span className="font-bold text-navy-900">{t.abbr}</span> <span className="text-slate-500">{t.full}</span><div className="text-slate-600">{t.what}</div></div>)}</div>
    </>
  );
}

/* ------------------------------------ AI ----------------------------------- */
function AiTab({ llm, openSettings, project }: { llm: LlmSettings; openSettings: () => void; project: ProjectState }) {
  const on = llmEnabled(llm);
  return (
    <>
      <H>Artificial intelligence (AI): optional</H>
      <div className={`mb-4 rounded-lg p-3 text-sm ${on ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900'}`}>{on ? `AI helper is ON (${llm.provider}). It only suggests. It never calculates.` : 'AI helper is OFF. Everything below that says "without AI" is what you are getting right now.'}</div>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="card p-4"><div className="mb-2 text-sm font-bold text-navy-900">Without AI (default, free)</div>
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
            <li>Reads Excel, CSV, PDF, Word, text and pasted tables with fixed pattern rules and a small built-in classifier.</li>
            <li>Lines the two methods read differently go to a review list. Nothing is silently guessed.</li>
            <li>Scans policy documents by keyword and shows the matching lines.</li>
            <li>Commentary comes from fixed templates filled with your numbers.</li>
            <li>The same inputs give the same results, every time.</li>
          </ul></section>
        <section className="card p-4"><div className="mb-2 text-sm font-bold text-navy-900">With AI (optional, your own key)</div>
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
            <li>Reads messy text and tables the rules cannot, and proposes values for you to confirm.</li>
            <li>Reads policy documents and proposes rules, each with the exact quoted line. Quotes not found in your text are discarded.</li>
            <li>Rewrites the executive commentary in smoother wording, using only numbers the model produced.</li>
            <li>It never calculates and never changes a number on its own. Anything it proposes is shown for your approval first.</li>
            <li>Its wording can differ each time you ask. The numbers cannot.</li>
          </ul></section>
      </div>
      <section className="card mt-4 p-4 text-sm text-slate-700">
        <AiGuide />
        <button className="btn-primary mt-3 text-sm" onClick={openSettings}><KeyRound size={15} /> Open AI settings</button>
        {project.aiUsed && <div className="mt-3 text-xs text-amber-700">AI was used in this project. The Excel Read Me says so and marks the items it suggested.</div>}
      </section>
    </>
  );
}

/* --------------------------------- project --------------------------------- */
function ProjectTab({ project, setProject }: { project: ProjectState; setProject: (p: ProjectState) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(''); const [err, setErr] = useState('');
  const cases = project.cases ?? [];
  const save = () => { if (cases.length >= 10) { setErr('Ten cases is the limit. Remove one first.'); return; } setProject({ ...project, cases: [...cases, { id: `c${Date.now()}`, name: name.trim() || `Case ${cases.length + 1}`, savedAt: new Date().toISOString(), scenario: project.scenario, currency: project.currency, models: JSON.parse(JSON.stringify(project.models)) }] }); setName(''); setErr(''); };
  const load = (id: string) => { const c = cases.find((x) => x.id === id); if (c) setProject({ ...project, models: JSON.parse(JSON.stringify(c.models)), scenario: c.scenario, currency: c.currency }); };
  const exportJson = () => saveBlob(new Blob([JSON.stringify({ app: 'financial-model-studio', version: APP_VERSION, project }, null, 2)], { type: 'application/json' }), `${project.name.replace(/[^A-Za-z0-9 _.-]/g, '')}.fms.json`);
  const importJson = async (f: File | undefined) => {
    if (!f) return;
    try { const j = JSON.parse(await f.text()) as { app?: string; project?: ProjectState }; if (j.app !== 'financial-model-studio' || !j.project?.models?.length) throw new Error('This is not a project file saved by this tool.'); const ok = j.project.models.every((m) => ENGINE_MAP[m.model]); if (!ok) throw new Error('The file lists a model this version does not have.'); setProject({ ...j.project, models: j.project.models.map((m) => ({ ...defaultModelState(m.model), ...m, params: { ...defaultModelState(m.model).params, ...m.params } })) }); setErr(''); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not read the project file.'); }
  };
  return (
    <>
      <H>Run fingerprint</H>
      <div className="card mb-5 p-4 text-sm"><div className="font-mono text-base font-bold text-navy-900">{fingerprint(project)}</div><P>A code built from every input, the scenario, currency, rates and the software version ({APP_VERSION}, library {ENGINE_LIBRARY_VERSION}). It is printed in the Excel Read Me and the deck. The same code always means the same numbers.</P></div>
      <H>Save and open</H>
      <div className="card mb-5 flex flex-wrap items-center gap-2 p-4">
        <button className="btn-primary text-sm" onClick={exportJson}><Save size={15} /> Save project file</button>
        <button className="btn-ghost text-sm" onClick={() => fileRef.current?.click()}><FileUp size={15} /> Open a project file</button>
        <input ref={fileRef} type="file" hidden accept=".json" onChange={(e) => { void importJson(e.target.files?.[0]); e.target.value = ''; }} />
        <span className="text-xs text-slate-500">The file stays on your computer. Nothing is stored online.</span>
      </div>
      <H>Saved cases (up to 10)</H>
      <div className="card p-4">
        <div className="mb-3 flex gap-2"><input className="flex-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm" placeholder="Name this case, e.g. Higher exit multiple" value={name} onChange={(e) => setName(e.target.value)} /><button className="btn-ghost text-sm" onClick={save}>Save current inputs</button></div>
        {err && <div className="mb-2 text-xs text-red-600">{err}</div>}
        {cases.length === 0 ? <div className="text-xs text-slate-500">No saved cases. Save the current inputs to compare or return to them later. Cases live in this browser tab until you save a project file.</div> :
          <div className="divide-y divide-slate-100">{cases.map((c) => <div key={c.id} className="flex items-center gap-3 py-2 text-sm"><div className="flex-1"><div className="font-semibold">{c.name}</div><div className="text-xs text-slate-400">{new Date(c.savedAt).toLocaleString()} | {c.scenario} | {c.currency}</div></div><button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => load(c.id)}>Load</button><button aria-label="Delete case" className="text-slate-400 hover:text-red-600" onClick={() => setProject({ ...project, cases: cases.filter((x) => x.id !== c.id) })}><Trash2 size={14} /></button></div>)}</div>}
      </div>
    </>
  );
}

/* ---------------------------------- case ---------------------------------- */

function CaseTab({ info }: { info: NonNullable<ProjectState['caseInfo']> }) {
  return (
    <>
      <H>{info.title}</H>
      <P>{info.story}</P>
      <section className="card mb-4 overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-navy-900">Facts and where they come from</div>
        <table className="w-full text-sm"><tbody>
          {info.facts.map((f) => (
            <tr key={f.label} className="border-b border-slate-100 align-top last:border-0"><td className="w-44 px-4 py-2 font-medium text-navy-900">{f.label}</td><td className="px-2 py-2 text-slate-700">{f.value}</td><td className="w-48 px-4 py-2 text-xs text-slate-500">{f.source}</td></tr>
          ))}
        </tbody></table>
      </section>
      <section className="card mb-4 p-4 text-sm text-slate-700">
        <div className="mb-2 font-bold text-navy-900">{info.kind === 'IPO pricing' ? 'How an IPO is priced, step by step' : 'How to use this case'}</div>
        <ol className="list-decimal space-y-1 pl-5">{info.steps.map((s) => <li key={s}>{s}</li>)}</ol>
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="card p-4 text-sm text-slate-700"><div className="mb-2 font-bold text-navy-900">What to learn from it</div><ul className="list-disc space-y-1 pl-5">{info.lessons.map((s) => <li key={s}>{s}</li>)}</ul></section>
        <section className="card border-amber-200 bg-amber-50/50 p-4 text-sm text-slate-700"><div className="mb-2 font-bold text-amber-900">Limits of this case</div><ul className="list-disc space-y-1 pl-5">{info.caveats.map((s) => <li key={s}>{s}</li>)}</ul></section>
      </div>
      {info.links.length > 0 && <section className="card mt-4 p-4 text-sm"><div className="mb-2 font-bold text-navy-900">Sources</div><ul className="space-y-1">{info.links.map((l) => <li key={l.url}><a className="text-navy-700 underline" href={l.url} target="_blank" rel="noreferrer">{l.title}</a></li>)}</ul></section>}
    </>
  );
}
