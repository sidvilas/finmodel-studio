import { useCallback, useEffect, useRef, useState } from 'react';
import { Settings } from 'lucide-react';
import type { Commentary, LlmSettings, ModelId, ModelResult, ParsedWorkbook, ProjectState } from './types/models';
import { ENGINES, runModel } from './engines';
import { buildProject, enhanceWithLlm, llmEnabled, loadLlmSettings, parsePrompt, writeCommentary } from './utils/nlpEngine';
import { CommandStudio } from './components/CommandStudio';
import { Dashboard } from './components/Dashboard';
import { SettingsDrawer } from './components/SettingsDrawer';
import { CASES, buildCase } from './utils/cases';

export default function App() {
  const [stage, setStage] = useState<'studio' | 'dash'>('studio');
  const [wb, setWb] = useState<ParsedWorkbook | null>(null);
  const [prompt, setPrompt] = useState('');
  const [override, setOverride] = useState<ModelId[] | null>(null);
  const [project, setProject] = useState<ProjectState | null>(null);
  const [commentary, setCommentary] = useState<Partial<Record<ModelId, Commentary>>>({});
  const [notes, setNotes] = useState<string[]>([]);
  const [llm, setLlm] = useState<LlmSettings>(() => loadLlmSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [error, setError] = useState('');
  const projectRef = useRef<ProjectState | null>(null);
  projectRef.current = project;

  useEffect(() => { window.scrollTo({ top: 0 }); }, [stage]);

  const rewrite = useCallback(async (p: ProjectState, settings: LlmSettings) => {
    if (!llmEnabled(settings)) return;
    setAiBusy(true);
    try {
      const out: Partial<Record<ModelId, Commentary>> = {};
      const results: ModelResult[] = p.models.map((m) => runModel(m, p.scenario, p.currency));
      await Promise.all(results.map(async (r) => {
        out[r.modelId] = await writeCommentary([r], r.commentary, settings, { name: p.name, currency: p.currency, scenario: p.scenario });
      }));
      setCommentary(out);
    } finally { setAiBusy(false); }
  }, []);

  const generate = async () => {
    setBusy(true); setError('');
    try {
      let nlp = parsePrompt(prompt, wb);
      const extra: string[] = [];
      if (llmEnabled(llm)) {
        try { nlp = await enhanceWithLlm(prompt, nlp, wb, llm); }
        catch (e) { extra.push(`AI enhancer skipped: ${e instanceof Error ? e.message : 'request failed'}. Used rule-based parsing.`); }
      }
      if (override) nlp = { ...nlp, models: override, bundle: override.length === ENGINES.length };
      const built = buildProject(nlp, wb);
      setProject(built.project);
      setCommentary({});
      setNotes([...built.notes, ...extra]);
      setStage('dash');
      void rewrite(built.project, llm);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong while building the models.');
    } finally { setBusy(false); }
  };

  const openCase = (id: string) => {
    const c = CASES.find((x) => x.id === id);
    if (!c) return;
    const proj = buildCase(c);
    setProject(proj); setCommentary({}); setNotes([`Case loaded: ${c.title}. Open Hub, Case notes for the story, sources and limits.`]); setStage('dash');
  };

  return (
    <div className="min-h-full">
      {stage === 'studio' && <button className="fixed right-4 top-4 z-30 rounded-full border border-slate-200 bg-white p-2 text-slate-500 shadow-sm hover:text-navy-900" aria-label="Settings" onClick={() => setSettingsOpen(true)}><Settings size={18} /></button>}
      {stage === 'studio' || !project ? (
        <CommandStudio wb={wb} setWb={setWb} prompt={prompt} setPrompt={setPrompt} override={override} setOverride={setOverride} llm={llm} openSettings={() => setSettingsOpen(true)} busy={busy} error={error} onGenerate={generate} onOpenCase={openCase} />
      ) : (
        <Dashboard project={project} setProject={setProject} commentary={commentary} notes={notes} aiBusy={aiBusy} aiOn={llmEnabled(llm)} llm={llm} openSettings={() => setSettingsOpen(true)} onRewrite={() => projectRef.current && void rewrite(projectRef.current, llm)} onBack={() => setStage('studio')} />
      )}
      <SettingsDrawer key={String(settingsOpen)} open={settingsOpen} onClose={() => setSettingsOpen(false)} value={llm} onChange={setLlm} />
    </div>
  );
}
