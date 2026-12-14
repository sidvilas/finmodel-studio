import type { CurrencyCode, DatasetRow, ProjectState } from '../types/models';
import { ENGINE_MAP } from '../engines';
import { DEFAULT_FX, DEFAULT_FX_ASOF, MONEY_FIELDS, NO_CONVERT_DATASETS } from './meta';

export const fxTable = (p: ProjectState): Record<CurrencyCode, number> => ({ ...DEFAULT_FX, ...(p.fx ?? {}) } as Record<CurrencyCode, number>);

/** Multiply by this to turn an amount in `from` into `to`. */
export function rateBetween(p: ProjectState, from: CurrencyCode, to: CurrencyCode): number {
  const t = fxTable(p);
  return t[to] / t[from];
}

/** Returns a copy of the project with every money input converted, so the numbers you see are the numbers exported. */
export function convertProject(p: ProjectState, to: CurrencyCode, rate?: number): ProjectState {
  const k = rate ?? rateBetween(p, p.currency, to);
  const models = p.models.map((m) => {
    const e = ENGINE_MAP[m.model];
    const params = { ...m.params };
    const extra = MONEY_FIELDS[m.model]?.params ?? [];
    for (const f of e.fields) {
      if (f.fmt === 'cur' || f.fmt === 'price' || extra.includes(f.key)) {
        const v = params[f.key] ?? f.def;
        params[f.key] = v * k;
      }
    }
    const datasets: Record<string, DatasetRow[]> = {};
    for (const d of e.datasets) {
      const rows = m.datasets[d.key] ?? [];
      if (NO_CONVERT_DATASETS.includes(m.model)) { datasets[d.key] = rows.map((r) => ({ ...r })); continue; }
      const extraCols = MONEY_FIELDS[m.model]?.datasets?.[d.key] ?? [];
      datasets[d.key] = rows.map((r) => {
        const o: DatasetRow = { ...r };
        for (const c of d.cols) if (!c.text && (c.fmt === 'cur' || c.fmt === 'price' || extraCols.includes(c.key)) && typeof o[c.key] === 'number') o[c.key] = (o[c.key] as number) * k;
        return o;
      });
    }
    return { ...m, params, datasets };
  });
  return { ...p, currency: to, models, fx: p.fx ?? undefined, fxAsOf: p.fxAsOf ?? DEFAULT_FX_ASOF };
}
