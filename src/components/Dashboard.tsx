import { useMemo, useState } from 'react';
import { ArrowLeft, Layers, Loader2, Plus, SlidersHorizontal, Sparkles, Table2, X } from 'lucide-react';
import type { Commentary, CurrencyCode, ModelId, ModelResult, ModelState, ProjectState, ScenarioKey } from '../types/models';
import { ENGINES, ENGINE_MAP, SCENARIOS, defaultModelState, runModel } from '../engines';
import { fmtVal, money, mx, pc } from '../utils/format';
import { ChartPanel, FootballField } from './Charts';
import { SensitivityHeatmap } from './SensitivityHeatmap';
import { ScheduleGrid } from './ScheduleGrid';
import { AssumptionDrawer } from './AssumptionDrawer';
import { ExportBar } from './ExportBar';
import { ProjectHub } from './ProjectHub';
import { fullForm } from '../utils/glossary';
import { fingerprint } from '../utils/meta';
import { healthChecks, worst } from '../utils/health';
import type { LlmSettings } from '../types/models';
import { BookMarked, Gavel } from 'lucide-react';
import { UnitBanner } from './UnitNote';
import { buildNarrative } from '../utils/narrative';
import { AboutCard, DecisionCard, InputsCard, Note, ScenarioCard, ValueGroups } from './NarrativeBlocks';
import { Printer } from 'lucide-react';

const CURRENCIES: CurrencyCode[] = ['USD', 'AED', 'INR', 'EUR', 'GBP'];

export function kpiText(v: number, f: ModelResult['kpis'][number]['fmt'], r: ModelResult): string {
  if (!Number.isFinite(v)) return 'n.m.';
  if (f === 'pct') return pc(v);
  if (f === 'x') return mx(v, 2);
  if (f === 'cur') return money(v, r.currency, r.unit);
  return fmtVal(v, f);
}

export function Dashboard(props: {
  project: ProjectState;
  setProject: (p: ProjectState) => void;
  commentary: Partial<Record<ModelId, Commentary>>;
  notes: string[];
  aiBusy: boolean;
  aiOn: boolean;
  onRewrite: () => void;
  onBack: () => void;
  llm: LlmSettings;
  openSettings: () => void;
}) {
  const { project, setProject, commentary } = props;
  const [active, setActive] = useState(0); // -1 = suite overview
  const [drawer, setDrawer] = useState(false);
  const [hub, setHub] = useState(false);
  const [targetCcy, setTargetCcy] = useState<CurrencyCode | undefined>(undefined);
  const [hubTab, setHubTab] = useState<'assume' | 'currency' | 'rules' | 'checks' | 'case'>('assume');
  const [schedTab, setSchedTab] = useState(0);
  const safeActive = Math.min(active, project.models.length - 1);

  const results = useMemo(() => project.models.map((m) => runModel(m, project.scenario, project.currency)), [project]);
  const r = results[Math.max(0, safeActive)];
  const model = project.models[Math.max(0, safeActive)];
  const com = commentary[r.modelId] ?? r.commentary;
  const nar = useMemo(() => buildNarrative(project, model, undefined), [project, model]);
  const checks = useMemo(() => healthChecks(project, results), [project, results]);
  const level = worst(checks);

  const update = (patch: Partial<ProjectState>) => setProject({ ...project, ...patch });
  const setModel = (m: ModelState) => update({ models: project.models.map((x) => (x.model === m.model ? m : x)) });
  const addModel = (id: ModelId) => { update({ models: [...project.models, defaultModelState(id)] }); setActive(project.models.length); setSchedTab(0); };
  const removeModel = (id: ModelId) => {
    if (project.models.length <= 1) return;
    update({ models: project.models.filter((m) => m.model !== id) });
    setActive(0);
  };
  const addable = ENGINES.filter((e) => !project.models.some((m) => m.model === e.id));

  return (
    <div className="pb-28">
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
          <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={props.onBack}><ArrowLeft size={14} /> Studio</button>
          <div className="min-w-0 flex-1">
            <input value={project.name} onChange={(e) => update({ name: e.target.value })} aria-label="Project name" className="w-full bg-transparent text-lg font-bold text-navy-900 outline-none focus:underline" />
            <input value={project.client} onChange={(e) => update({ client: e.target.value })} aria-label="Client" className="w-full bg-transparent text-xs text-slate-500 outline-none focus:underline" />
          </div>
          <select aria-label="Currency (label only: use the hub to convert amounts)" title="Changes the label only. Open Hub, Currency to convert the amounts." value={project.currency} onChange={(e) => { setTargetCcy(e.target.value as CurrencyCode); setHubTab('currency'); setHub(true); }} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm">
            {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
          </select>
          <div className="inline-flex overflow-hidden rounded-lg border border-slate-300" role="group" aria-label="Scenario">
            {SCENARIOS.map((s) => (
              <button key={s.key} onClick={() => update({ scenario: s.key as ScenarioKey })} className={`px-3 py-1.5 text-sm font-semibold transition ${project.scenario === s.key ? (s.key === 'bear' ? 'bg-red-700 text-white' : s.key === 'bull' ? 'bg-emerald-700 text-white' : 'bg-navy-900 text-white') : 'bg-white text-slate-600 hover:bg-slate-100'}`}>{s.key === 'bear' ? 'Bear' : s.key === 'base' ? 'Base' : 'Bull'}</button>
            ))}
          </div>
          <button className="btn-primary !py-1.5 text-sm" onClick={() => setDrawer(true)} disabled={safeActive < 0}><SlidersHorizontal size={16} /> Assumptions</button>
          <button className="btn-ghost !py-1.5 text-sm" onClick={() => { setHubTab('assume'); setHub(true); }}><Gavel size={16} /> Hub <span className={`ml-1 inline-block h-2 w-2 rounded-full ${level === 'fail' ? 'bg-red-500' : level === 'warn' ? 'bg-amber-500' : 'bg-emerald-500'}`} /></button>
        </div>
        <div className="scroll-thin mx-auto flex max-w-7xl items-center gap-1 overflow-x-auto px-4">
          {project.models.length > 1 && (
            <button onClick={() => setActive(-1)} className={`flex items-center gap-1 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${active === -1 ? 'border-gold-500 text-navy-900' : 'border-transparent text-slate-500 hover:text-navy-900'}`}><Layers size={14} /> Suite overview</button>
          )}
          {project.models.map((m, i) => (
            <button key={m.model} onClick={() => { setActive(i); setSchedTab(0); }} className={`group flex items-center gap-1 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${active === i ? 'border-gold-500 text-navy-900' : 'border-transparent text-slate-500 hover:text-navy-900'}`}>
              {ENGINE_MAP[m.model].short}
              {project.models.length > 1 && <span role="button" aria-label={`Remove ${ENGINE_MAP[m.model].short}`} className="rounded p-0.5 opacity-0 hover:bg-slate-200 group-hover:opacity-100" onClick={(e) => { e.stopPropagation(); removeModel(m.model); }}><X size={12} /></span>}
            </button>
          ))}
          {addable.length > 0 && (
            <label className="ml-2 inline-flex items-center gap-1 text-xs text-slate-500">
              <Plus size={14} />
              <select aria-label="Add model" value="" onChange={(e) => e.target.value && addModel(e.target.value as ModelId)} className="rounded border border-slate-200 bg-white py-1 text-xs">
                <option value="">Add model</option>
                {addable.map((e) => <option key={e.id} value={e.id}>{e.short}</option>)}
              </select>
            </label>
          )}
        </div>
      </div>

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6">
        {level !== 'ok' && (
          <button onClick={() => { setHubTab('checks'); setHub(true); }} className={`flex w-full items-center gap-2 rounded-lg border px-4 py-2 text-left text-sm ${level === 'fail' ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
            <span className="font-semibold">{checks.filter((c) => c.level === 'fail').length} failed, {checks.filter((c) => c.level === 'warn').length} to review.</span> <span className="truncate">{checks.find((c) => c.level !== 'ok')?.msg}</span> <span className="ml-auto shrink-0 underline">Open checks</span>
          </button>
        )}
        {project.caseInfo && (
          <button onClick={() => { setHubTab('case'); setHub(true); }} className="flex w-full items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-left text-sm text-emerald-900"><BookMarked size={16} className="shrink-0" /><span className="truncate"><b>Case:</b> {project.caseInfo.title}. {project.caseInfo.kind}, figures as of {project.caseInfo.asOf}.</span><span className="ml-auto shrink-0 underline">Story, sources and limits</span></button>
        )}
        {active !== -1 && <UnitBanner currency={project.currency} unit={r.unit} />}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400"><span>Run fingerprint <span className="font-mono text-slate-500">{fingerprint(project)}</span></span><span>Framework {project.framework ?? 'IFRS'}</span><span>Rates as of {project.fxAsOf ?? 'default'}</span></div>
        {props.notes.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs text-slate-600">{props.notes.join(' ')}</div>
        )}

        {active === -1 ? (
          <div className="grid gap-4 md:grid-cols-2">
            {results.map((o, i) => (
              <button key={o.modelId} className="card p-5 text-left transition hover:shadow-md" onClick={() => setActive(i)}>
                <div className="text-xs font-bold uppercase tracking-wider text-gold-600">{o.title}</div>
                <div className="mt-1 text-sm font-semibold text-navy-900">{(commentary[o.modelId] ?? o.commentary).headline}</div>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {o.kpis.slice(0, 3).map((k) => (
                    <div key={k.label} className="rounded-lg bg-slate-50 p-2">
                      <div className="text-lg font-bold tabular-nums text-navy-900">{kpiText(k.value, k.fmt, o)}</div>
                      <div className="text-[11px] leading-tight text-slate-500">{fullForm(k.label)}</div>
                    </div>
                  ))}
                </div>
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
              {r.kpis.map((k, i) => (
                <div key={k.label} className="card relative overflow-hidden p-4">
                  <div className={`absolute inset-x-0 top-0 h-1 ${i === 0 ? 'bg-gold-500' : 'bg-navy-900'}`} />
                  <div className="text-2xl font-bold tabular-nums text-navy-900">{kpiText(k.value, k.fmt, r)}</div>
                  <div className="mt-1 text-xs font-medium text-slate-600">{fullForm(k.label)}</div>
                  {k.sub && <div className="mt-0.5 text-[11px] text-slate-400">{k.sub}</div>}
                </div>
              ))}
            </div>

            <section className="card p-5">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-lg font-bold leading-snug text-navy-900">{com.headline}</h2>
                {props.aiOn && (
                  <button className="btn-ghost shrink-0 !px-3 !py-1.5 text-xs" disabled={props.aiBusy} onClick={props.onRewrite}>
                    {props.aiBusy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} Rewrite with AI
                  </button>
                )}
              </div>
              <div className="mt-3 grid gap-4 md:grid-cols-3">
                {([['Situation', com.situation], ['Complication', com.complication], ['Resolution', com.resolution]] as const).map(([h, t]) => (
                  <div key={h}><div className="mb-1 border-b border-gold-500 pb-1 text-xs font-bold uppercase tracking-wider text-navy-900">{h}</div><p className="text-sm leading-relaxed text-slate-700">{t}</p></div>
                ))}
              </div>
            </section>

            <AboutCard nar={nar} />
            <InputsCard nar={nar} />

            <div className="print:break-before-page"><div className="mb-2 text-sm font-bold uppercase tracking-wider text-navy-900"><span className="mr-2 rounded bg-navy-900 px-1.5 py-0.5 text-[11px] text-white">3</span>What the numbers show</div></div>
            <div className="grid gap-5 lg:grid-cols-2">
              {r.charts.map((c) => <div key={c.id} className="card overflow-hidden"><ChartPanel spec={c} /><Note text={nar.chartNotes[c.id]} title="What this chart says" /></div>)}
              <FootballField r={r} />
              {r.sens && <div className="card overflow-hidden"><SensitivityHeatmap s={r.sens} /><Note text={nar.sensNote ?? ''} title="What this grid says" /></div>}
            </div>

            <section>
              <div className="mb-2 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-navy-900"><Table2 size={16} /> Schedules</div>
              <div className="scroll-thin mb-3 flex gap-1 overflow-x-auto">
                {r.schedules.map((s, i) => <button key={s.id} onClick={() => setSchedTab(i)} className={`chip whitespace-nowrap ${schedTab === i ? 'border-navy-900 bg-navy-900 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-navy-700'}`}>{s.title.length > 46 ? s.title.slice(0, 44) + '...' : s.title}</button>)}
              </div>
              {r.schedules[Math.min(schedTab, r.schedules.length - 1)] && (
                <>
                  <ScheduleGrid key={r.modelId + schedTab} sch={r.schedules[Math.min(schedTab, r.schedules.length - 1)]} result={r} />
                  <div className="card mt-2 space-y-1 p-3 text-[13px] leading-relaxed text-slate-600">
                    {(nar.schedNotes[r.schedules[Math.min(schedTab, r.schedules.length - 1)].id] ?? []).map((t, i) => <p key={i}>{i === 0 ? <span className="font-semibold text-navy-900">How to read this schedule. </span> : <span className="font-semibold text-navy-900">Reading: </span>}{t}</p>)}
                  </div>
                </>
              )}
            </section>

            <ValueGroups nar={nar} />
            <ScenarioCard nar={nar} />
            <DecisionCard nar={nar} />

            <section className="grid gap-4 md:grid-cols-2">
              <div className="card p-5">
                <div className="mb-2 text-sm font-bold uppercase tracking-wider text-navy-900">Recommendations</div>
                <ol className="space-y-3">
                  {com.recommendations.map((x, i) => <li key={i} className="flex gap-3"><span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy-900 text-xs font-bold text-white">{i + 1}</span><div><div className="text-sm font-semibold text-navy-900">{x.title}</div><div className="text-sm text-slate-600">{x.detail}</div></div></li>)}
                </ol>
              </div>
              <div className="card p-5">
                <div className="mb-2 text-sm font-bold uppercase tracking-wider text-navy-900">Risks and mitigants</div>
                <ul className="space-y-3">
                  {com.risks.map((x, i) => <li key={i}><div className="text-sm font-semibold text-slate-800">{x.risk}</div><div className="text-sm text-slate-600">{x.mitigant}</div></li>)}
                </ul>
              </div>
            </section>
          </>
        )}
      </main>

      {safeActive >= 0 && <AssumptionDrawer model={model} scenario={project.scenario} open={drawer} onClose={() => setDrawer(false)} onChange={setModel} />}
      {hub && <ProjectHub project={project} setProject={setProject} results={results} llm={props.llm} openSettings={props.openSettings} onClose={() => { setHub(false); setHubTab('assume'); }} initialTab={hubTab} targetCurrency={targetCcy} />}
      <ExportBar project={project} results={results} commentary={commentary} primary={r.modelId} />
    </div>
  );
}
