import { useState } from 'react';
import { KeyRound, ShieldCheck, Trash2, X } from 'lucide-react';
import type { LlmSettings } from '../types/models';
import { DEFAULT_MODEL_NAME, saveLlmSettings } from '../utils/nlpEngine';

export function SettingsDrawer({ open, onClose, value, onChange }: { open: boolean; onClose: () => void; value: LlmSettings; onChange: (s: LlmSettings) => void }) {
  const [draft, setDraft] = useState<LlmSettings>(value);
  const on = draft.provider !== 'none';
  const save = () => { saveLlmSettings(draft); onChange(draft); onClose(); };
  const clear = () => { const d = { provider: 'none' as const, apiKey: '', model: '' }; setDraft(d); saveLlmSettings(d); onChange(d); };
  return (
    <>
      <div className={`fixed inset-0 z-40 bg-slate-900/40 transition ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`} onClick={onClose} />
      <aside className={`fixed right-0 top-0 z-50 flex h-full w-full max-w-md flex-col bg-white shadow-2xl transition-transform ${open ? 'translate-x-0' : 'translate-x-full'}`} aria-hidden={!open}>
        <div className="flex items-center justify-between border-b border-slate-200 bg-navy-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2 text-base font-semibold"><KeyRound size={18} /> AI enhancer (optional)</div>
          <button aria-label="Close" className="rounded p-1.5 hover:bg-white/10" onClick={onClose}><X size={20} /></button>
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 text-sm">
          <p className="text-slate-600">The app works fully without a key. Add your own Claude or Gemini key to parse messy, unstructured data and to write the executive commentary in the deck and workbook.</p>
          <div className="flex items-start gap-2 rounded-lg bg-emerald-50 p-3 text-emerald-900"><ShieldCheck size={18} className="mt-0.5 shrink-0" /><span>Your key stays in this browser's local storage. Requests go straight from your browser to the provider. Nothing passes through any server of ours.</span></div>
          <label className="block">
            <span className="mb-1 block font-medium">Provider</span>
            <select className="w-full rounded-lg border border-slate-300 px-3 py-2" value={draft.provider} onChange={(e) => setDraft({ ...draft, provider: e.target.value as LlmSettings['provider'], model: '' })}>
              <option value="none">None (rule-based only)</option>
              <option value="anthropic">Anthropic Claude</option>
              <option value="gemini">Google Gemini</option>
            </select>
          </label>
          {on && (
            <>
              <label className="block">
                <span className="mb-1 block font-medium">API key</span>
                <input type="password" autoComplete="off" spellCheck={false} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" value={draft.apiKey} onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })} placeholder={draft.provider === 'anthropic' ? 'sk-ant-...' : 'AIza...'} />
              </label>
              <label className="block">
                <span className="mb-1 block font-medium">Model name</span>
                <input className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" value={draft.model} onChange={(e) => setDraft({ ...draft, model: e.target.value })} placeholder={DEFAULT_MODEL_NAME[draft.provider === 'gemini' ? 'gemini' : 'anthropic']} />
                <span className="mt-1 block text-xs text-slate-500">Leave blank for the default. Change it if your key has a different model available.</span>
              </label>
            </>
          )}
        </div>
        <div className="flex gap-2 border-t border-slate-200 px-5 py-4">
          <button className="btn-primary flex-1" onClick={save}>Save</button>
          <button className="btn-ghost" onClick={clear}><Trash2 size={16} /> Remove key</button>
        </div>
      </aside>
    </>
  );
}
