import { useEffect, useState } from 'react';
import type { Fmt } from '../types/models';

const toDisplay = (v: number, f: Fmt): string => {
  if (!Number.isFinite(v)) return '';
  const x = f === 'pct' ? v * 100 : v;
  return String(Math.round(x * 1e6) / 1e6);
};
const fromDisplay = (s: string, f: Fmt): number | null => {
  const t = s.replace(/,/g, '').trim();
  if (t === '' || t === '-' || t === '.') return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return f === 'pct' ? n / 100 : n;
};

export function NumInput({ value, fmt, onChange, className = '', width = 'w-28' }: { value: number; fmt: Fmt; onChange: (v: number) => void; className?: string; width?: string }) {
  const [txt, setTxt] = useState(toDisplay(value, fmt));
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (!focus) setTxt(toDisplay(value, fmt)); }, [value, fmt, focus]);
  const suffix = fmt === 'pct' ? '%' : fmt === 'x' ? 'x' : '';
  return (
    <div className={`relative inline-flex items-center ${width}`}>
      <input
        inputMode="decimal"
        value={txt}
        onFocus={() => setFocus(true)}
        onBlur={() => { setFocus(false); setTxt(toDisplay(value, fmt)); }}
        onChange={(e) => {
          setTxt(e.target.value);
          const n = fromDisplay(e.target.value, fmt);
          if (n !== null) onChange(n);
        }}
        className={`input-cell w-full rounded-md border border-slate-300 bg-amber-50/60 px-2 py-1.5 text-right text-sm font-medium tabular-nums outline-none focus:border-navy-700 focus:ring-1 focus:ring-navy-700 ${suffix ? 'pr-6' : ''} ${className}`}
      />
      {suffix && <span className="pointer-events-none absolute right-2 text-xs text-slate-500">{suffix}</span>}
    </div>
  );
}
