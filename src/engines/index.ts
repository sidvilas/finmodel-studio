import type { CurrencyCode, DatasetRow, EngineDef, ModelId, ModelResult, ModelState, ProjectState, ScenarioKey } from '../types/models';
import { applyScenario } from './common';
import { threeStatement } from './threeStatement';
import { fpa } from './fpa';
import { cash13 } from './cash13';
import { consolidation } from './consolidation';
import { dcf } from './dcf';
import { tradingComps } from './tradingComps';
import { precedents } from './precedents';
import { sotp } from './sotp';
import { lbo } from './lbo';
import { accretion } from './accretion';
import { ipo } from './ipo';
import { realEstate } from './realEstate';
import { projectFinance } from './projectFinance';
import { saas } from './saas';
import { options } from './options';
import { mna } from './mna';
import { capTable } from './capTable';
import { credit } from './credit';
import { bank } from './industry/bank';
import { insurance } from './industry/insurance';
import { oilGas } from './industry/oilGas';
import { utility } from './industry/utility';
import { retail } from './industry/retail';
import { hospital } from './industry/hospital';
import { telecom } from './industry/telecom';
import { manufacturing } from './industry/manufacturing';
import { conglomerate } from './industry/conglomerate';
import { buyLease } from './industry/buyLease';
import { debtEquity } from './industry/debtEquity';
import { expandHold } from './industry/expandHold';
import { allocator } from './industry/allocator';
import { airline } from './industry/airline';
import { pharma } from './industry/pharma';
import { fmcg } from './industry/fmcg';
import { renewables } from './industry/renewables';

export const ENGINES: EngineDef[] = [
  threeStatement, fpa, cash13, consolidation, dcf, tradingComps, precedents, sotp, lbo, accretion, ipo, realEstate, projectFinance, saas, options, mna, capTable, credit,
  bank, insurance, oilGas, utility, retail, hospital, telecom, manufacturing, allocator, buyLease, debtEquity, expandHold, conglomerate, airline, pharma, fmcg, renewables,
];
export const ENGINE_MAP = Object.fromEntries(ENGINES.map((e) => [e.id, e])) as Record<ModelId, EngineDef>;

export const SCENARIOS: { key: ScenarioKey; label: string }[] = [
  { key: 'bear', label: 'Downside (Bear)' },
  { key: 'base', label: 'Base Case' },
  { key: 'bull', label: 'Upside (Bull)' },
];
export const SCENARIO_LABEL: Record<ScenarioKey, string> = { bear: 'Downside (Bear)', base: 'Base Case', bull: 'Upside (Bull)' };

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

export function defaultModelState(id: ModelId): ModelState {
  const e = ENGINE_MAP[id];
  return {
    model: id,
    params: Object.fromEntries(e.fields.map((f) => [f.key, f.def])),
    datasets: Object.fromEntries(e.datasets.map((d) => [d.key, clone(d.rows) as DatasetRow[]])),
  };
}

export function defaultProject(ids: ModelId[] = ['dcf']): ProjectState {
  return { name: 'Project Atlas', client: 'Management Board', currency: 'USD', scenario: 'base', models: ids.map(defaultModelState) };
}

export function effectiveParams(m: ModelState, scenario: ScenarioKey): Record<string, number> {
  const e = ENGINE_MAP[m.model];
  const base = { ...Object.fromEntries(e.fields.map((f) => [f.key, f.def])), ...m.params };
  return applyScenario(e.fields, base, scenario);
}

export function runModel(m: ModelState, scenario: ScenarioKey, currency: CurrencyCode): ModelResult {
  const e = ENGINE_MAP[m.model];
  const p = effectiveParams(m, scenario);
  const out = e.build(p, m.datasets, { currency });
  return { modelId: e.id, title: e.label, currency, unit: e.unit, scenario, ...out };
}

export function runAllScenarios(m: ModelState, currency: CurrencyCode): Record<ScenarioKey, ModelResult> {
  return { bear: runModel(m, 'bear', currency), base: runModel(m, 'base', currency), bull: runModel(m, 'bull', currency) };
}
