// Unified data schemas for all 15 models + parsed Excel / NLP state.

export type ScenarioKey = 'bear' | 'base' | 'bull';
export type CurrencyCode = 'USD' | 'AED' | 'INR' | 'EUR' | 'GBP';

export type ModelId =
  | 'threeStatement'
  | 'fpa'
  | 'cash13'
  | 'consolidation'
  | 'dcf'
  | 'tradingComps'
  | 'precedents'
  | 'sotp'
  | 'lbo'
  | 'accretion'
  | 'ipo'
  | 'realEstate'
  | 'projectFinance'
  | 'saas'
  | 'options'
  | 'mna'
  | 'capTable'
  | 'credit'
  | 'bank'
  | 'insurance'
  | 'oilGas'
  | 'utility'
  | 'retail'
  | 'hospital'
  | 'telecom'
  | 'manufacturing'
  | 'allocator'
  | 'buyLease'
  | 'debtEquity'
  | 'expandHold'
  | 'conglomerate'
  | 'airline'
  | 'pharma'
  | 'fmcg'
  | 'renewables';

export type Fmt = 'cur' | 'pct' | 'x' | 'num' | 'num2' | 'int' | 'price';

/** One editable driver. `entity` links the field to the NLP / Excel entity dictionary. */
export interface FieldDef {
  key: string;
  label: string;
  group: string;
  fmt: Fmt;
  def: number;
  step?: number;
  entity?: string;
  /** Multiplier applied to the entity value before it is written to this field (e.g. 1/52 for weekly). */
  entityScale?: number;
  /** Scenario adjustment applied on top of the base input. */
  sc?: { bear: number; bull: number; mode: 'add' | 'mul' };
}

export type DatasetRow = Record<string, string | number>;
export interface DatasetCol {
  key: string;
  label: string;
  fmt: Fmt;
  text?: boolean;
}
export interface DatasetDef {
  key: string;
  label: string;
  cols: DatasetCol[];
  rows: DatasetRow[];
  maxRows?: number;
}

export interface ModelState {
  model: ModelId;
  params: Record<string, number>;
  datasets: Record<string, DatasetRow[]>;
}

export type Framework = 'IFRS' | 'USGAAP' | 'INDAS';

/** A note from a regulation, standard or policy document, typed, uploaded or suggested by the optional AI assistant. */
export interface PolicyNote {
  id: string;
  title: string;
  text: string;
  source: 'typed' | 'uploaded' | 'ai' | 'library';
  /** Exact quoted line from the document, for AI-suggested notes. */
  quote?: string;
  /** Where in the document the quote came from, when known. */
  where?: string;
  topics: string[];
  /** The user has reviewed and accepted this note. */
  confirmed: boolean;
}
/** An editable rule or limit the user wants recorded next to the model (tax rate, interest cap and so on). */
export interface RuleRow { id: string; label: string; value: string; note: string; source: string; asOf: string }

export interface SavedCase { id: string; name: string; savedAt: string; scenario: ScenarioKey; currency: CurrencyCode; models: ModelState[] }

export interface ProjectState {
  name: string;
  client: string;
  /** Reporting currency: the unit of every amount shown and exported. */
  currency: CurrencyCode;
  scenario: ScenarioKey;
  models: ModelState[];
  /** Accounting framework the user reports under. Drives the framework bridge, not the core maths. */
  framework?: Framework;
  /** Units per 1 USD, editable, with the date they were set. */
  fx?: Partial<Record<CurrencyCode, number>>;
  fxAsOf?: string;
  policies?: PolicyNote[];
  rules?: RuleRow[];
  /** Where each input came from, keyed `${modelId}.${fieldKey}`. Missing = shipped default. */
  sources?: Record<string, string>;
  /** Names and counts for the Read Me: files read, text parsed, AI used. */
  inputLog?: string[];
  aiUsed?: boolean;
  cases?: SavedCase[];
  /** Inputs for the accounting-framework bridge (leases, capitalised development costs). */
  bridge?: FrameworkBridge;
  /** Set when the project was opened from the real-world case library. */
  caseInfo?: CaseInfo;
}
export interface CaseInfo {
  id: string; title: string; company: string; kind: string; asOf: string;
  story: string;
  facts: { label: string; value: string; source: string }[];
  steps: string[];
  lessons: string[];
  caveats: string[];
  links: { title: string; url: string }[];
}
export interface FrameworkBridge { reportedEbitda: number; leaseExpense: number; leaseLiability: number; devCosts: number; netDebtExLeases: number; enterpriseValue: number }

/* ------------------------------ results ------------------------------ */

/**
 * Row formula DSL (resolved to real Excel formulas by the exporter):
 *  {p.key}          live (scenario-adjusted) assumption cell
 *  {kv.id}          Valuation & Returns cell
 *  {row}            same column of a schedule row      {row[-1]} / {row[+2]}  column offset (out of range => 0)
 *  {row@n}          column n (0-based)                 {row@first} {row@last}
 *  {row:*}          whole row range                    {row:a..b}  range of columns a..b ('last' allowed)
 */
export interface Row {
  id: string;
  label: string;
  values: number[];
  fmt: Fmt;
  bold?: boolean;
  indent?: boolean;
  f?: string | ((col: number) => string | null);
  fFrom?: number;
}
export interface Schedule {
  id: string;
  title: string;
  columns: string[];
  rows: Row[];
}
export interface KV {
  id: string;
  label: string;
  value: number;
  fmt: Fmt;
  f?: string;
  group?: string;
}
export interface KPI {
  label: string;
  value: number;
  fmt: Fmt;
  f?: string;
  sub?: string;
}
export interface Sens {
  title: string;
  rowLabel: string;
  colLabel: string;
  rowVals: number[];
  colVals: number[];
  rowFmt: Fmt;
  colFmt: Fmt;
  values: number[][];
  fmt: Fmt;
  /** Excel formula template using {r} {c} for the axis cells (optional). */
  f?: string;
  baseRow: number;
  baseCol: number;
}
export interface ChartSpec {
  id: string;
  title: string;
  kind: 'combo' | 'bar' | 'line' | 'area' | 'stacked' | 'waterfall';
  categories: string[];
  series: { name: string; values: number[]; type?: 'bar' | 'line'; secondary?: boolean }[];
  fmt: Fmt;
  secondaryFmt?: Fmt;
}
export interface FootballBar {
  label: string;
  low: number;
  high: number;
  mid?: number;
}
export interface Commentary {
  headline: string;
  situation: string;
  complication: string;
  resolution: string;
  recommendations: { title: string; detail: string }[];
  risks: { risk: string; mitigant: string }[];
}
export interface DeckData {
  projTitle: string;
  projTable: { columns: string[]; rows: { label: string; values: number[]; fmt: Fmt; bold?: boolean }[] };
  cashTitle: string;
  coverage: { label: string; value: number; fmt: Fmt }[];
  valuationTitle: string;
}

export interface ModelResult {
  modelId: ModelId;
  title: string;
  currency: CurrencyCode;
  unit: string; // 'm' | 'k' | ''
  scenario: ScenarioKey;
  kpis: KPI[];
  schedules: Schedule[];
  valuation: KV[];
  sens?: Sens;
  football?: FootballBar[];
  charts: ChartSpec[];
  commentary: Commentary;
  deck: DeckData;
}

export type BuildOut = Omit<ModelResult, 'modelId' | 'title' | 'currency' | 'scenario' | 'unit'>;

export interface BuildCtx {
  noSens?: boolean;
  currency: CurrencyCode;
}

export interface EngineDef {
  id: ModelId;
  label: string;
  short: string;
  description: string;
  keywords: [RegExp, number][];
  unit: string;
  fields: FieldDef[];
  datasets: DatasetDef[];
  build(p: Record<string, number>, d: Record<string, DatasetRow[]>, ctx: BuildCtx): BuildOut;
}

/* ----------------------- parsed Excel / NLP state ---------------------- */

export type Entities = Record<string, number>;

export interface SheetData {
  name: string;
  rows: (string | number | null)[][];
}
export interface DetectedItem {
  key: string;
  label: string;
  sheet: string;
  periods: string[];
  values: number[];
}
export interface ParsedWorkbook {
  fileName: string;
  sheets: SheetData[];
  items: DetectedItem[];
  datasets: Partial<Record<string, DatasetRow[]>>;
  entities: Entities;
  warnings: string[];
}

export interface NlpResult {
  /** Named divisions read from the text (revenue in millions). */
  divisions?: { name: string; revenue: number }[];
  models: ModelId[];
  bundle: boolean;
  entities: Entities;
  currency?: CurrencyCode;
  scenario?: ScenarioKey;
  wantsDeck: boolean;
  notes: string[];
}

export interface LlmSettings {
  provider: 'none' | 'anthropic' | 'gemini';
  apiKey: string;
  model: string;
}
