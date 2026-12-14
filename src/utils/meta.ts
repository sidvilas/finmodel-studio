import type { CurrencyCode, Framework, ModelId, ProjectState, RuleRow } from '../types/models';

export const APP_NAME = 'Financial Model Studio';
export const APP_VERSION = '4.1.0';
export const ENGINE_LIBRARY_VERSION = '2026.12';

/* --------------------------------- run fingerprint --------------------------------- */

function stable(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${stable(o[k])}`).join(',')}}`;
}
function fnv(str: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
/** Short code of everything that decides the numbers. Two runs with the same code give the same results. */
export function fingerprint(p: ProjectState): string {
  const core = stable({
    v: APP_VERSION, lib: ENGINE_LIBRARY_VERSION, scenario: p.scenario, currency: p.currency, framework: p.framework ?? 'IFRS', fx: p.fx ?? null,
    models: p.models.map((m) => ({ id: m.model, params: m.params, datasets: m.datasets })),
  });
  const a = fnv(core, 2166136261).toString(16).padStart(8, '0');
  const b = fnv(core, 3266489917).toString(16).padStart(8, '0');
  return `${a}${b}`.toUpperCase().replace(/(.{4})/g, '$1-').slice(0, -1);
}

/* ------------------------------------ currency ------------------------------------- */

export const CURRENCIES: CurrencyCode[] = ['USD', 'AED', 'INR', 'EUR', 'GBP'];
export const DEFAULT_FX: Record<CurrencyCode, number> = { USD: 1, AED: 3.6725, INR: 88, EUR: 0.88, GBP: 0.76 };
export const DEFAULT_FX_ASOF = '14 Dec 2026 (indicative, edit to your own rate)';
export const FX_NOTE = 'Units of each currency per 1 US dollar. The dirham rate is the fixed peg. The others are indicative and not a live feed: replace them with the rate your treasury or auditor uses.';

/** Number fields that hold money even though they are not shown in the "cur" format. They are converted with the rest. */
export const MONEY_FIELDS: Partial<Record<ModelId, { params: string[]; datasets?: Record<string, string[]> }>> = {
  projectFinance: { params: ['tariff', 'capexPerMw'] },
  saas: { params: ['arpa', 'cac'] },
  realEstate: { params: ['rentPsf', 'hardCostPsf'], datasets: { unitmix: ['rentPsf'] } },
};
/** Models whose data tables carry their own local currencies and are never converted. */
export const NO_CONVERT_DATASETS: ModelId[] = ['consolidation'];

/* ---------------------------------- frameworks ---------------------------------- */

export const FRAMEWORKS: { id: Framework; name: string; short: string }[] = [
  { id: 'IFRS', name: 'International Financial Reporting Standards (IFRS)', short: 'IFRS' },
  { id: 'USGAAP', name: 'United States Generally Accepted Accounting Principles (US GAAP)', short: 'US GAAP' },
  { id: 'INDAS', name: 'Indian Accounting Standards (Ind AS)', short: 'Ind AS' },
];

export interface FrameworkRow { topic: string; ifrs: string; usgaap: string; indas: string; effect: string }
/** Differences that change headline numbers. Plain summaries: confirm against the standards for your facts. */
export const FRAMEWORK_DIFFS: FrameworkRow[] = [
  { topic: 'Leases (lessee)', ifrs: 'IFRS 16: nearly all leases go on the balance sheet. Cost shows as depreciation and interest, so it sits below Earnings before interest, tax, depreciation and amortisation (EBITDA).',
    usgaap: 'ASC 842: operating leases also go on the balance sheet, but cost stays as one straight-line lease expense above EBITDA. Finance leases follow the IFRS pattern.',
    indas: 'Ind AS 116: same approach as IFRS 16.', effect: 'EBITDA is higher under IFRS and Ind AS than under US GAAP for the same lessee. Compare multiples on the same basis.' },
  { topic: 'Development costs', ifrs: 'IAS 38: development costs are capitalised once set criteria are met, then amortised.', usgaap: 'ASC 730: research and development is expensed as it is incurred (some software costs can be capitalised).',
    indas: 'Ind AS 38: same approach as IAS 38.', effect: 'IFRS and Ind AS show higher EBITDA and assets in a build year. Cash flow is the same.' },
  { topic: 'Inventory costing', ifrs: 'Last-in, first-out (LIFO) is not permitted.', usgaap: 'LIFO is permitted.', indas: 'LIFO is not permitted.', effect: 'In rising prices US GAAP LIFO can show lower profit and lower inventory.' },
  { topic: 'Goodwill', ifrs: 'Not amortised. Tested for impairment at least yearly.', usgaap: 'Not amortised for public companies. Private companies may elect to amortise over up to 10 years.', indas: 'Not amortised. Tested for impairment at least yearly.', effect: 'Affects post-deal earnings per share (EPS) only through impairment or the private-company election.' },
  { topic: 'Impairment reversal', ifrs: 'Reversal allowed for assets other than goodwill.', usgaap: 'Reversal not allowed for assets held and used.', indas: 'Reversal allowed for assets other than goodwill.', effect: 'IFRS and Ind AS profit can recover after a write-down. US GAAP cannot.' },
  { topic: 'Property, plant and equipment (PP&E) measurement', ifrs: 'Cost model or revaluation model.', usgaap: 'Cost model only.', indas: 'Cost model or revaluation model.', effect: 'Revaluation can raise the asset base and depreciation under IFRS and Ind AS.' },
  { topic: 'Interest paid in the cash flow statement', ifrs: 'Operating or financing activity, as a policy choice.', usgaap: 'Operating activity.', indas: 'Operating or financing activity, as a policy choice.', effect: 'Cash flow from operations (CFO) is not comparable across frameworks without adjusting.' },
];

/* ---------------------------------- rules library ---------------------------------- */

/** `verified` rules were checked against published sources while building this version. Others come from general knowledge and must be confirmed. */
export interface LibraryRule extends RuleRow { country: string; verified: boolean; link?: string }
export const RULES_LIBRARY: LibraryRule[] = [
  { id: 'us-cit', country: 'United States', label: 'Federal corporate income tax rate', value: '21% (state taxes are extra)', note: 'Flat federal rate. State and local taxes vary.', source: 'General knowledge, confirm with tax advisers', asOf: 'Dec 2026', verified: false },
  { id: 'us-163j', country: 'United States', label: 'Business interest limitation, section 163(j)', value: '30% of adjusted taxable income, with the Earnings before interest, tax, depreciation and amortisation (EBITDA) add-back restored', note: 'Restored for tax years beginning after 31 December 2024. Disallowed interest carries forward. Small-business and some other exceptions apply.', source: 'RSM, Grant Thornton and Crowe summaries of the One Big Beautiful Bill Act', asOf: 'Dec 2026', verified: true, link: 'https://www.grantthornton.com/insights/alerts/tax/2025/legislative-updates/obbba-restores-previous-163-benefits-adds-some-new-limitations' },
  { id: 'in-cit', country: 'India', label: 'Corporate income tax rate (concessional regime)', value: 'About 25.17% including surcharge and cess (22% base rate)', note: 'Companies opting for the concessional regime give up certain deductions. Other regimes and Minimum Alternate Tax (15%) apply in some cases.', source: 'Chambers Corporate Tax 2026 and India Briefing', asOf: 'Dec 2026', verified: true, link: 'https://chambers.com/practice-guides/guides/corporate-tax-2026/india/law-and-practice' },
  { id: 'in-94b', country: 'India', label: 'Interest limitation (section 94B, re-enacted as clause 177 of the Income-tax Act, 2025)', value: 'Interest paid to non-resident associated enterprises: the lower of interest above 30% of EBITDA and interest paid to those enterprises', note: 'Applies where interest exceeds INR 10 million. Banks and insurers are excluded. Excess carries forward for eight years. Confirm how the 2025 Act applies from its start date.', source: 'Thomson Reuters Tax, ICAI material and the Income-tax Act, 2025', asOf: 'Dec 2026', verified: true, link: 'https://tax.thomsonreuters.com/blog/india-introduces-interest-deduction-limitation-rules-in-finance-act-2017/' },
  { id: 'ae-cit', country: 'United Arab Emirates', label: 'Corporate tax rate', value: '9% on taxable income above AED 375,000. 0% on qualifying income of Qualifying Free Zone Persons', note: 'Free-zone treatment depends on meeting set conditions. Pillar Two top-up tax may apply to large groups.', source: 'Federal Tax Authority and PwC Tax Summaries', asOf: 'Dec 2026', verified: false, link: 'https://taxsummaries.pwc.com/united-arab-emirates/corporate/deductions' },
  { id: 'ae-gidlr', country: 'United Arab Emirates', label: 'General interest deduction limitation rule', value: 'Net interest deductible up to the higher of AED 12 million and 30% of tax-adjusted EBITDA', note: 'Disallowed net interest carries forward for ten tax periods. Banks and insurers are exempt.', source: 'Ministerial Decision 126 of 2023 and PwC Tax Summaries', asOf: 'Dec 2026', verified: true, link: 'https://taxsummaries.pwc.com/united-arab-emirates/corporate/deductions' },
  { id: 'uk-cit', country: 'United Kingdom', label: 'Corporation tax main rate', value: '25%', note: 'Small profits rate and marginal relief apply below set profit levels.', source: 'General knowledge, confirm with tax advisers', asOf: 'Dec 2026', verified: false },
  { id: 'uk-cir', country: 'United Kingdom', label: 'Corporate Interest Restriction', value: 'Fixed ratio: 30% of tax-EBITDA, with a GBP 2 million annual de minimum allowance', note: 'Group ratio alternatives exist.', source: 'General knowledge, confirm with tax advisers', asOf: 'Dec 2026', verified: false },
  { id: 'eu-atad', country: 'European Union', label: 'Anti-Tax Avoidance Directive interest limitation', value: '30% of tax-EBITDA, with a EUR 3 million safe harbour', note: 'Member states apply their own versions.', source: 'General knowledge, confirm with tax advisers', asOf: 'Dec 2026', verified: false },
];

/* ----------------------------- notes shown per model ----------------------------- */

export interface ModelNote { assumes: string[]; doesNot: string[] }
export const COMMON_ASSUMES = [
  'All amounts are in the reporting currency shown at the top. Changing currency offers a dated, editable conversion. It never converts silently.',
  'Forecast periods are whole periods. There are no stub periods or partial-year adjustments.',
  'Scenario adjustments (Bear and Bull) are fixed percentage or point shifts on selected inputs, shown beside each input.',
];
export const COMMON_DOES_NOT = [
  'Tax losses are not carried forward and interest-deduction caps (for example United States section 163(j), India section 94B, United Arab Emirates 30% rule) are not applied. Tax is charged on positive profit at the rate entered.',
  'Deferred tax, transfer pricing, withholding tax, indirect tax and Pillar Two top-up tax are not modelled.',
  'Accounting-framework differences are shown in a separate bridge. They do not change the core calculations.',
  'Labour law, sector regulation, covenants beyond those listed and legal structure are not modelled.',
  'It is a planning model. It is not audited, not investment advice and not a fairness opinion.',
];

export const MODEL_NOTES: Record<ModelId, ModelNote> = {
  threeStatement: {
    assumes: ['Annual periods. Revenue grows at the rate entered; costs, working capital and capex follow percentages of revenue.', 'Interest is charged on opening balances.', 'The balance sheet check must equal zero in every period.'],
    doesNot: ['No leases, deferred tax, share-based pay, pensions, minorities or foreign currency items.', 'No detailed tax-loss or interest-cap logic.'],
  },
  fpa: {
    assumes: ['Twelve monthly periods of budget against actual, with a year-to-date view and a simple reforecast.', 'Variance is actual less budget.'],
    doesNot: ['No driver-based forecasting, headcount planning or allocations.', 'Seasonality beyond the data you load is not modelled.'],
  },
  cash13: {
    assumes: ['Thirteen weekly periods. Receipts and payments follow days sales outstanding (DSO), days inventory outstanding (DIO) and days payables outstanding (DPO) inputs.', 'A revolver draws automatically to hold the minimum cash and repays from surplus.'],
    doesNot: ['No intra-week timing, payroll cycles, tax calendars or multi-currency cash pooling.', 'No covenant tests.'],
  },
  consolidation: {
    assumes: ['Up to four entities in local currency are translated at the rates in the table. Each entity uses one current rate, with a prior or budget rate for comparison.', 'Intercompany sales are eliminated in full.'],
    doesNot: ['No equity method, partial ownership or minority interests.', 'No separate average and closing rates, no cumulative translation adjustment in equity, and no unrealised profit in inventory.'],
  },
  dcf: {
    assumes: ['Five-year explicit forecast, with growth fading from year 1 to the terminal rate.', 'Cash flows are discounted at year end, not mid-year.', 'Terminal value is shown by perpetual growth and by exit multiple. The headline enterprise value is the average of the two.', 'Tax is charged on positive operating profit.'],
    doesNot: ['No mid-year or stub-period convention.', 'No lease adjustment: apply it yourself or use the framework bridge.', 'No option dilution, minorities or pension deficits in the equity bridge unless you put them in net debt.'],
  },
  tradingComps: {
    assumes: ['Multiples are calculated from the peer data you enter. Statistics use quartiles.', 'Peer data is taken as given, on a consistent calendar and accounting basis.'],
    doesNot: ['No calendarisation, no adjustment for different accounting frameworks, no market data feed.', 'Peer selection is your judgement.'],
  },
  precedents: {
    assumes: ['Multiples come from the transaction data you enter. Control premia are as entered.'],
    doesNot: ['No adjustment for deal timing, market conditions or one-off items in the target figures.', 'No deal database: the data is yours.'],
  },
  sotp: {
    assumes: ['Each division is valued on the basis you choose. Corporate overhead is capitalised and deducted. Net debt bridges to equity.'],
    doesNot: ['No conglomerate discount unless you apply one, no tax leakage on separation, no stranded costs.'],
  },
  lbo: {
    assumes: ['Five-year forecast, exit in year 3 to 5. Interest is charged on opening debt balances. Senior debt amortises and sweeps cash. Mezzanine carries cash and payment-in-kind (PIK) interest.', 'Fees are a percentage of enterprise value, funded at close. Their tax treatment is not modelled.'],
    doesNot: ['No interest-deduction cap, covenants, revolver, management incentive plan dilution or dividend recaps.', 'No circular interest on average balances.'],
  },
  accretion: {
    assumes: ['Net income of both companies grows at the rates entered. Consideration is split between stock, cash and new debt. Intangibles are amortised over the life entered.', 'Synergies phase in by year and integration costs fall in years 1 and 2.'],
    doesNot: ['No full purchase price allocation, deferred tax on fair-value uplifts, financing fees or share buybacks.', 'No pro forma balance sheet. Use the detailed M&A model for that.'],
  },
  ipo: {
    assumes: ['Valuation comes from peer multiples (EV / EBITDA for profitable companies, EV / revenue for loss-making ones) with an IPO discount. Primary and secondary shares are split as entered. Fees reduce net proceeds.', 'For a past deal, set the discount to zero. The revenue multiple is then the one that reproduces the offer price (see Real cases).'],
    doesNot: ['No book-building, greenshoe, lock-up pricing effects or market timing.', 'No listing-rule or regulator approval analysis.'],
  },
  realEstate: {
    assumes: ['Development or stabilised toggle. Construction draws follow an S-curve. Income uses the rent roll and occupancy entered.', 'Exit value is stabilised net operating income divided by the exit cap rate.'],
    doesNot: ['No lease-by-lease rollover, tenant incentives, property tax reassessment or depreciation tax shield.', 'No construction cost inflation beyond inputs.'],
  },
  projectFinance: {
    assumes: ['Revenue is capacity, capacity factor and tariff, with annual escalation. Debt is sculpted to a target debt service coverage ratio (DSCR).', 'A debt service reserve account (DSRA) is funded as entered.'],
    doesNot: ['No construction-period interest detail, hedging, merchant tail, tax equity or degradation beyond inputs.'],
  },
  saas: {
    assumes: ['Thirty-six monthly periods. New, expansion and churned recurring revenue are driven by the rates entered.', 'Lifetime value and payback use gross margin.'],
    doesNot: ['No cohort curves, seasonality, discounts, multi-currency billing or deferred revenue accounting.'],
  },
  options: {
    assumes: ['Black-Scholes-Merton for European options. A binomial tree handles American exercise when selected. Inputs are constant over the life.'],
    doesNot: ['No volatility smile, discrete dividends, path-dependent or exotic options, or employee option vesting.'],
  },
  mna: {
    assumes: [
      'The price is set by an entry multiple of target EBITDA. The target\'s net debt is repaid at close and is part of the uses of funds.',
      'New equity is whatever the price, fees and debt and cash do not cover. If debt plus cash exceed the uses, new equity is zero and the excess is shown as a difference.',
      'Identifiable intangibles are a set share of the price above book net assets. Deferred tax is charged on intangibles and the property step-up at the tax rate.',
      'The earn-out is paid in Year 3 at its probability-weighted amount and is recorded at fair value (discounted) in the purchase price.',
      'Interest is charged on opening debt balances. Only the mandatory repayment is made. Synergies and integration costs arrive as phased.',
      'Combined net debt holds the acquirer\'s net debt flat and adds the acquisition debt, the cash used and the deal\'s cumulative cash after debt service.',
    ],
    doesNot: [
      'No fair-value work on individual assets: the intangible share and step-up are your estimates.',
      'No share-price or exchange-ratio model (use Accretion / Dilution for per-share effects), no tax structuring such as asset deals or section 338 elections.',
      'No cash sweep, no deferred tax unwinding, no foreign-exchange effects, no antitrust or regulatory cost.',
      'Goodwill is not tested for impairment. A negative goodwill (bargain purchase) result is shown as is and needs accounting review.',
    ],
  },
  capTable: {
    assumes: [
      'Each round\'s option pool is topped up so it reaches the stated share of shares after the round, and the top-up is inside the pre-money (the usual term-sheet treatment).',
      'The whole option pool is treated as granted and exercised at no cost, so it shares in the exit like common stock.',
      'Preferred converts when that pays more than its preference. Conversion is tested lowest preference per share first. With participating preferred, holders take the preference and also share.',
      'Later series are paid first when seniority is on. Otherwise all series rank equally and share a shortfall in proportion to their claims.',
      'The exit value is the equity value reaching shareholders after debt, fees and any management carve-out.',
    ],
    doesNot: [
      'No anti-dilution adjustment, down-round protection, convertible notes, safes, warrants or dividends.',
      'No participation caps, no tax, no vesting or option strike prices, no secondary sales.',
      'The waterfall is calculated in code and shown as values in Excel: the total proceeds are checked against the exit value by a live formula.',
    ],
  },
  bank: {
    assumes: [
      'Interest is earned and paid on opening balances. Real banks earn on average balances, so interest differs slightly.',
      'Cash and liquid assets are the balancing item: deposits plus borrowings plus equity less loans and securities. If that goes below zero, the integrity check fails.',
      'All equity is treated as common equity tier 1 (CET1) and risk-weighted assets are a flat share of loans plus securities.',
      'Credit cost is a percentage of opening gross loans. There is no separate bad-loan stock, write-off or recovery schedule.',
    ],
    doesNot: [
      'No Basel rules (separate tier 1 and tier 2 capital, deductions, buffers by risk class), no liquidity coverage or net stable funding ratios, no interest-rate or currency risk on the book, no off-balance-sheet items, no stage 1, 2, 3 loan classification.',
      'Not a regulatory capital return. Use the regulator\'s own forms for reporting.',
    ],
  },
  insurance: {
    assumes: [
      'Net earned premium is the average of this year\'s and last year\'s net written premium. Claims are a loss ratio plus a catastrophe load on earned premium.',
      'Claims reserves are a fixed multiple of earned premium. Investments equal reserves plus equity, so the balance sheet balances by design.',
      'Required capital is a flat share of net written premium. The combined ratio adds a loss ratio on earned premium to an expense ratio on written premium, the common reporting convention.',
    ],
    doesNot: [
      'No reserve development, discounting, reinsurance recoveries by treaty, catastrophe model, life or health products, unit-linked funds or embedded value.',
      'Not a solvency return under any regulator\'s method.',
    ],
  },
  oilGas: {
    assumes: [
      'Existing production declines at a fixed rate. Capex buys new annual production at a fixed capital intensity per barrel of oil equivalent (boe).',
      'One blended price, royalty rate, operating cost per boe and tax rate for the whole portfolio.',
      'Value is five years of free cash flow plus a terminal value that treats later cash flow as a declining perpetuity at the same decline rate.',
    ],
    doesNot: [
      'No field-by-field decline curves, reserve categories (proved, probable, possible), hedges, midstream or downstream, abandonment liabilities, production sharing contract terms or windfall taxes.',
      'Not a reserves report. Reserves are an input, not an estimate.',
    ],
  },
  utility: {
    assumes: [
      'Allowed revenue is built from the regulated asset base: return on debt and equity at allowed rates and gearing, depreciation, an operating cost allowance and a tax allowance.',
      'Capex and depreciation are shares of the opening asset base. Actual debt is the actual gearing times the asset base, so equity injections fall out as the balancing figure.',
    ],
    doesNot: [
      'No regulatory reset mechanics, incentive schemes, volume or weather risk, pass-through items, inflation indexation of the asset base or fuel cost recovery. No tariff design.',
      'Not a rate case. Use the regulator\'s order for real submissions.',
    ],
  },
  retail: {
    assumes: [
      'Every store earns the chain average revenue per store from the year it opens, growing at the same-store sales growth rate.',
      'Rent is inside store operating cost (a view before lease accounting). Working capital is inventory and payables on cost of goods.',
    ],
    doesNot: [
      'No new-store ramp-up curve, store cannibalisation, format mix, online channel, lease liabilities, seasonality, shrinkage or markdown cycle.',
    ],
  },
  hospital: {
    assumes: [
      'One occupancy rate and one revenue per occupied bed per day (ARPOB) for all beds. Occupancy rises by a fixed amount each year up to a target.',
      'Costs are shares of revenue. Working capital is ignored, so cash flow is EBITDA less tax, capex and interest.',
    ],
    doesNot: [
      'No ramp-up of new hospitals, case mix, payor mix, receivable days from insurers, doctor retention economics, pharmacy or diagnostics segments, or lease liabilities.',
    ],
  },
  telecom: {
    assumes: [
      'Revenue is average subscribers times ARPU times 12. Costs are shares of revenue. Spectrum is a flat yearly payment.',
      'Depreciation and amortisation is a share of revenue and already includes spectrum amortisation.',
    ],
    doesNot: [
      'No churn and gross-add funnel, tower or lease liabilities, handset subsidies, enterprise or fixed-line segments, licence renewal schedule or tax on spectrum.',
    ],
  },
  conglomerate: {
    assumes: ['Up to five divisions, each with its own growth, EBITDA margin, capex and multiple. Sales between divisions are removed from revenue with no effect on EBITDA. One group tax rate, interest rate and net debt. Minorities take a fixed share of profit and value.'],
    doesNot: ['No profit elimination on sales between divisions, no entity-level debt or tax, no goodwill or purchase accounting, no foreign currency translation (use the Consolidation model for regional entities).', 'No dividends or share buybacks.'],
  },
  buyLease: {
    assumes: ['A five-year horizon. Buying uses a loan repaid in equal instalments, with straight-line tax write-off and interest and running cost tax-deductible. Leasing has a refundable deposit and level yearly payments, all tax-deductible. Both are discounted at your cost of money.'],
    doesNot: ['No lease end options, usage limits, penalties or return conditions. No sales tax or import duty. No financing benefit beyond the loan entered.', 'Asset value at Year 5 is a single estimate.'],
  },
  debtEquity: {
    assumes: ['The loan is interest-only. New shares are sold at a discount to today\'s price. The new money earns a fixed share of its amount as operating profit, ramping over two years. One tax rate.'],
    doesNot: ['No loan repayment, no change in share price from the announcement, no dividend policy, no cost of equity or WACC comparison, no credit rating effect.', 'Earnings per share is not value per share: it ignores the higher risk of more debt.'],
  },
  expandHold: {
    assumes: ['Hold means the business keeps growing at the rate entered. The expansion is judged by what it adds on top. Tax is paid on extra profit after a straight-line write-off, with losses reducing tax. End value is an EBITDA multiple at Year 5.'],
    doesNot: ['No financing of the spend, no competitor response, no cannibalisation of existing sales, no option to stop after the first phase.', 'One extra revenue line and one margin: no product mix.'],
  },
  allocator: {
    assumes: ['Five routes for one lump sum: rented commercial property, build and sell, joint development with a landowner, land only, and a fixed deposit. Wealth is shown after entry costs and after tax at the rates entered. Build and sell and joint development take the money out only as units sell.'],
    doesNot: ['No legal, title, approval or RERA analysis. No GST. Tax rates are assumptions to confirm with a CA.', 'No interim return on idle cash, no phasing of construction spend, no partial splits across routes.', 'Not investment advice: the output compares routes on the numbers entered and nothing more.'],
  },
  airline: {
    assumes: ['Fleet grows by a fixed number of aircraft a year. Revenue is capacity x load factor x yield. Fuel and other costs are per seat-km. Aircraft are leased, with a deposit paid on each new one.'],
    doesNot: ['No route-level economics, seasonality, fuel hedging or currency effects.', 'Leases are treated as operating cost, not split into depreciation and interest as under IFRS 16.', 'No working capital or ticket pre-sales.'],
  },
  pharma: {
    assumes: ['Current products grow until one main patent expires, then lose a fixed share of sales each year. One new product is launched, with sales weighted by its chance of approval.'],
    doesNot: ['No product-by-product pipeline, trial phases or milestone payments.', 'No pricing reform, rebate or litigation effects.', 'Weighted sales hide the all-or-nothing outcome of an approval.'],
  },
  fmcg: {
    assumes: ['Revenue grows from separate volume and price effects. Gross margin shifts by a fixed amount a year. Brand, distribution and overheads are shares of revenue. Working capital is a share of revenue.'],
    doesNot: ['No category or brand split, no raw material hedging, no currency effects.', 'Volume and price are independent: a price rise does not cut volume.'],
  },
  renewables: {
    assumes: ['Generation = average MW x hours x capacity utilisation factor, reduced by ageing. Revenue = generation x tariff. Operating cost is per MW. New capacity is funded from cash flow and net debt.'],
    doesNot: ['No curtailment, grid delay, project-by-project debt or tax holiday.', 'No merchant price exposure after a power purchase agreement ends.'],
  },
  manufacturing: {
    assumes: [
      'One product and one price per tonne. Volume is capacity times utilisation. Cost per tonne rises with a fixed inflation rate.',
      'Working capital is ignored. Capex is expansion capex per tonne plus maintenance as a share of revenue.',
    ],
    doesNot: [
      'No product mix, commodity pass-through lags, plant shutdowns, inventory valuation effects, by-products, export duties or environmental capex.',
    ],
  },
  credit: {
    assumes: [
      'Interest is charged on opening balances, which avoids circular references. Real facilities charge on average balances, so interest is slightly different.',
      'Spare cash first repays the revolver, then a chosen share prepays Term loan B. The rest stays in cash.',
      'The revolver is drawn when cash falls below the minimum, up to its size. Any shortfall beyond that is shown as a gap and breaks the integrity check.',
      'Senior notes stay outstanding for all five years. Covenants are tested on the measures shown, using net debt and EBITDA as defined here.',
    ],
    doesNot: [
      'No facility-specific covenant definitions, equity cures, step-downs, hedging, call premiums, original issue discount or fees on drawn amounts beyond the undrawn fee.',
      'No maturity or refinancing of any instrument, no tax shield limits on interest, no lease liabilities in net debt.',
      'No ratings view or probability of default.',
    ],
  },
};

export const GLOBAL_LIMITS: string[] = [
  ...COMMON_DOES_NOT,
  'Reading uploaded files is rule-based plus a small built-in classifier. On 20 test files written by the tool\'s author, all key figures were read correctly, with none wrong without a warning. On 88 test labels not used in training, the pattern rules were right on 98% of the lines they matched, the classifier alone was right on 86%, and lines where the two disagree or only one recognises are sent to you for confirmation. Your files will differ from the test files: always check the review list and the detected table. Scanned pictures and image-only PDFs are not read.',
  'The optional AI assistant only proposes mappings, rules and commentary. It never calculates, and its suggestions are not used until you confirm them.',
];
