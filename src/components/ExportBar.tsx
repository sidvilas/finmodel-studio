import { useState } from 'react';
import { AlertTriangle, FileSpreadsheet, Loader2, Presentation, Printer } from 'lucide-react';
import type { Commentary, ModelId, ModelResult, ProjectState } from '../types/models';

export function ExportBar({ project, results, commentary, primary }: { project: ProjectState; results: ModelResult[]; commentary: Partial<Record<ModelId, Commentary>>; primary: ModelId }) {
  const [busy, setBusy] = useState<'x' | 'p' | null>(null);
  const [err, setErr] = useState('');
  const run = async (kind: 'x' | 'p') => {
    setBusy(kind); setErr('');
    try {
      if (kind === 'x') { const m = await import('../exporters/excelGenerator'); await m.downloadExcel(project, results, { commentary }); }
      else { const m = await import('../exporters/pptxGenerator'); await m.downloadDeck(project, results, { commentary, primary }); }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Export failed.');
    } finally { setBusy(null); }
  };
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
        <button className="btn-primary flex-1 sm:flex-none" disabled={busy !== null} onClick={() => run('x')}>
          {busy === 'x' ? <Loader2 size={18} className="animate-spin" /> : <FileSpreadsheet size={18} />} Download Excel Model (.xlsx)
        </button>
        <button className="btn-gold flex-1 sm:flex-none" disabled={busy !== null} onClick={() => run('p')}>
          {busy === 'p' ? <Loader2 size={18} className="animate-spin" /> : <Presentation size={18} />} Download Consulting Deck (.pptx)
        </button>
        <button className="btn-ghost" onClick={() => window.print()}><Printer size={18} /> Print or save as PDF</button>
        {err && <span className="flex items-center gap-1 text-sm text-red-700"><AlertTriangle size={16} /> {err}</span>}
        <span className="ml-auto hidden text-xs text-slate-500 md:block">Files are built from the same numbers you see on screen.</span>
      </div>
    </div>
  );
}
