import type { ModelResult, Row } from '../types/models';
import { ENGINE_MAP } from '../engines';
import { fullForm } from './glossary';

/**
 * Turns the row-formula DSL into plain language so a reviewer can see where every number comes from.
 *  {p.key}     -> [Assumption: label]
 *  {kv.id}     -> [Result: label]
 *  {row}       -> [label]        {row[-1]} -> [label, prior period]   {row@3} -> [label, period 3]
 */
export interface Explained { words: string; inputs: string[]; links: string[] }

export function explain(tpl: string, r: ModelResult, sid?: string): Explained {
  const e = ENGINE_MAP[r.modelId];
  const fieldLabel = (k: string) => fullForm(e.fields.find((f) => f.key === k)?.label ?? k);
  const kvLabel = (id: string) => fullForm(r.valuation.find((v) => v.id === id)?.label ?? id);
  const rowLabel = (id: string) => {
    const own = r.schedules.find((s) => s.id === sid)?.rows.find((x) => x.id === id);
    const any = own ?? r.schedules.flatMap((s) => s.rows).find((x) => x.id === id);
    return fullForm(any?.label ?? id);
  };
  const inputs: string[] = [];
  const links: string[] = [];
  const words = tpl.replace(/\{([^{}]+)\}/g, (_m, tok: string) => {
    if (tok === 'r') return '[row axis value]';
    if (tok === 'c') return '[column axis value]';
    if (tok.startsWith('p.')) { const l = fieldLabel(tok.slice(2)); if (!inputs.includes(l)) inputs.push(l); return `[${l}]`; }
    if (tok.startsWith('kv.')) { const l = kvLabel(tok.slice(3)); if (!links.includes(l)) links.push(l); return `[${l}]`; }
    let m: RegExpMatchArray | null;
    let label: string;
    let suffix = '';
    if ((m = tok.match(/^([A-Za-z_]\w*)\[([+-]\d+)\]$/))) { label = rowLabel(m[1]); suffix = Number(m[2]) < 0 ? ', prior period' : ', next period'; }
    else if ((m = tok.match(/^([A-Za-z_]\w*)@(\w+)$/))) { label = rowLabel(m[1]); suffix = m[2] === 'last' ? ', final period' : m[2] === 'first' ? ', first period' : `, period ${m[2]}`; }
    else if ((m = tok.match(/^([A-Za-z_]\w*):(.+)$/))) { label = rowLabel(m[1]); suffix = m[2] === '*' ? ', all periods' : `, periods ${m[2].replace('..', ' to ')}`; }
    else label = rowLabel(tok);
    if (!links.includes(label)) links.push(label);
    return `[${label}${suffix}]`;
  });
  return { words, inputs, links };
}

export interface TraceLine {
  model: string;
  where: 'Schedule' | 'Result' | 'Key metric' | 'Sensitivity';
  section: string;
  item: string;
  cell: string;
  words: string;
  excel: string;
  inputs: string;
  links: string;
  kind: 'formula' | 'input' | 'value';
  basis: string;
}

/** First period in which a row carries a formula template, with the column index. */
export function firstTemplate(row: Row, ncols: number): { tpl: string; col: number } | null {
  for (let c = 0; c < ncols; c++) {
    const t = typeof row.f === 'function' ? row.f(c) : typeof row.f === 'string' && c >= (row.fFrom ?? 0) ? row.f : null;
    if (t) return { tpl: t, col: c };
  }
  return null;
}
