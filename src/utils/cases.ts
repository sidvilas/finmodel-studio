import type { CaseInfo, CurrencyCode, ModelId, ProjectState } from '../types/models';
import { defaultModelState } from '../engines';

/**
 * Real-world case library.
 * Every figure marked "Reported" comes from a public source named beside it. Anything marked "Assumption" is ours
 * and is editable. All amounts are in the currency stated, in millions (INR 1 crore = 10 million).
 * The model works forward from a revenue multiple. For a past deal we work backwards: the multiple is the one
 * that gives the price actually set. The prospectus (RHP) is the source of record: confirm figures there.
 */

export interface CaseDef {
  id: string; title: string; blurb: string; tag: 'Real IPO' | 'Starter (illustrative)';
  currency: CurrencyCode; models: ModelId[];
  params: Partial<Record<ModelId, Record<string, number>>>;
  sources?: Record<string, string>;
  info: CaseInfo;
}

const CR = 10; // 1 crore = 10 million
const STEPS_IPO = [
  'Choose the value basis. Profitable companies are priced on an earnings multiple (EV / EBITDA or P/E). Loss-making growth companies are priced on a revenue multiple (EV / revenue), because earnings are negative.',
  'Enterprise value (EV) = the peer multiple x the company\'s revenue (or EBITDA).',
  'Equity value before the IPO = EV less net debt (debt less cash).',
  'Apply the IPO discount: issuers price a little below fair value to leave room for the first day. Pre-money equity at the offer = equity value x (1 - discount).',
  'Offer price per share = pre-money equity value / shares in issue before the IPO.',
  'Primary shares (new shares the company sells) = primary money raised / offer price. They add cash and dilute existing holders. Secondary shares (existing holders selling) raise money for the sellers, not the company.',
  'Post-IPO market cap = offer price x (old shares + new primary shares). Free float = (primary + secondary shares) / total shares after the IPO.',
  'Fees: underwriters take a percentage of the deal. Net proceeds to the company = primary money less its share of fees and other costs.',
  'For a past deal we run it backwards: the offer price was set, so the revenue multiple shown is the one that gives that price.',
];

function ipoCase(o: {
  id: string; title: string; company: string; asOf: string; story: string;
  price: number; preSharesM: number; primaryM: number; secondarySharesM: number; revenueM: number; revLabel: string;
  fee: number; pop: number; popNote: string; facts: CaseInfo['facts']; lessons: string[]; caveats: string[]; links: CaseInfo['links'];
}): CaseDef {
  const preMoney = o.price * o.preSharesM;
  const mult = preMoney / o.revenueM;
  return {
    id: o.id, title: o.title, tag: 'Real IPO', currency: 'INR', models: ['ipo'],
    blurb: o.story.split('. ')[0] + '.',
    params: { ipo: { basis: 1, revenue: o.revenueM, revMultiple: mult, discount: 0, netDebt: 0, preShares: o.preSharesM, primaryRaise: o.primaryM, secondaryShares: o.secondarySharesM, greenshoe: 0, feePct: o.fee, otherCosts: 0, range: 0.05, pop: o.pop } },
    sources: {
      'ipo.revenue': `Reported: ${o.revLabel}`,
      'ipo.revMultiple': 'Derived: pre-money value at the offer price divided by revenue (worked backwards from the known price)',
      'ipo.preShares': 'Reported: shares before the IPO, from the prospectus and issue-size figures in the case facts',
      'ipo.primaryRaise': 'Reported: fresh issue amount',
      'ipo.secondaryShares': 'Reported: offer for sale amount divided by the offer price',
      'ipo.feePct': 'Assumption: not taken from the prospectus. Edit it.',
      'ipo.pop': `Reported: ${o.popNote}`,
      'ipo.netDebt': 'Assumption: set to zero. Cash and debt from the prospectus are not used here.',
      'ipo.discount': 'Assumption: zero, because the price is already known.',
      'ipo.greenshoe': 'Assumption: none.',
    },
    info: {
      id: o.id, title: o.title, company: o.company, kind: 'IPO pricing', asOf: o.asOf, story: o.story, facts: o.facts,
      steps: STEPS_IPO, lessons: o.lessons, caveats: o.caveats, links: o.links,
    },
  };
}

const cr = (v: number) => `INR ${v.toLocaleString('en-US')} crore (INR ${(v * CR).toLocaleString('en-US')} million)`;

export const CASES: CaseDef[] = [
  ipoCase({
    id: 'paytm-ipo', title: 'Paytm (One97 Communications) IPO, November 2021', company: 'One 97 Communications Ltd', asOf: 'Nov 2021',
    story: 'India\'s largest IPO at the time raised INR 18,300 crore, priced at INR 2,150 a share, for a company that had never made a profit. Because earnings were negative, the price can only be explained with a revenue multiple. The shares then fell 27% on the first day.',
    price: 2150, preSharesM: 609.669, primaryM: 8300 * CR, secondarySharesM: (10000 * CR) / 2150, revenueM: 2802.41 * CR, revLabel: 'FY21 consolidated revenue from operations INR 2,802 crore (annual report). This is trailing, not forward, revenue.',
    fee: 0.02, pop: -0.273, popNote: 'closing price INR 1,564 on 18 Nov 2021, 27% below the INR 2,150 offer price (Business Insider India)',
    facts: [
      { label: 'Issue size', value: `${cr(18300)}: fresh issue ${cr(8300)} plus offer for sale ${cr(10000)}`, source: 'Business Standard; Chittorgarh' },
      { label: 'Offer price', value: 'INR 2,150 per share (band INR 2,080 to 2,150)', source: 'Chittorgarh' },
      { label: 'Valuation at the offer', value: 'About INR 1,39,379 crore post-issue market cap at the top of the band', source: 'Chittorgarh; Angel One IPO note' },
      { label: 'Shares before and after', value: '60.97 crore before, 64.83 crore after (609,669,008 and 648,273,659)', source: 'Angel One IPO note, citing the RHP' },
      { label: 'FY21 revenue and loss', value: `Revenue from operations ${cr(2802.41)}; net loss ${cr(1701)}`, source: 'Paytm Annual Report 2021' },
      { label: 'First day', value: 'Listed at INR 1,955 (9% below issue), closed at INR 1,564 (27% below)', source: 'Business Insider India' },
    ],
    lessons: [
      'A company with negative EBITDA cannot be priced on an EBITDA multiple. The market used EV / revenue, here about 47 to 50 times trailing revenue (EV and market cap respectively).',
      'Most of the raise (INR 10,000 crore) was an offer for sale: it paid existing holders, not the company. Only INR 8,300 crore was new money.',
      'A very high multiple leaves little room for the first-day pop. Use the grid to see how the price moves with the multiple.',
    ],
    caveats: [
      'Revenue is for FY21 (year to March 2021), not forward revenue. Using forward revenue would lower the multiple.',
      'Fees (2%) and net debt (zero) are our simplifications, not figures from the prospectus.',
      'Market data comes from news and broker sites. The red herring prospectus is the source of record.',
    ],
    links: [
      { title: 'Chittorgarh: Paytm IPO details', url: 'https://www.chittorgarh.com/ipo/Paytm-ipo/1128' },
      { title: 'Paytm Annual Report 2021', url: 'https://dyvmwwyqozzzb.cloudfront.net/main/Paytm_Annual_Report-2021.pdf' },
    ],
  }),
  ipoCase({
    id: 'zomato-ipo', title: 'Zomato IPO, July 2021', company: 'Zomato Ltd (now Eternal Ltd)', asOf: 'Jul 2021',
    story: 'Zomato raised INR 9,375 crore at INR 76 a share, almost all of it new money, while still loss-making. Priced near 30 times trailing revenue, it closed 66% above the offer on its first day.',
    price: 76, preSharesM: 6660.8, primaryM: 9000 * CR, secondarySharesM: 49.342, revenueM: 1993.79 * CR, revLabel: 'FY21 consolidated sales INR 1,994 crore (prospectus, as reported by ICICIdirect and Bloomberg Quint). Trailing revenue.',
    fee: 0.02, pop: 0.658, popNote: 'closing price INR 126 on 23 Jul 2021, 66% above the INR 76 offer price (Angel One)',
    facts: [
      { label: 'Issue size', value: `${cr(9375)}: fresh issue ${cr(9000)} plus offer for sale ${cr(375)} by Info Edge`, source: 'Business Standard; Chittorgarh' },
      { label: 'Offer price', value: 'INR 76 per share (band INR 72 to 76)', source: 'Chittorgarh' },
      { label: 'Valuation at the offer', value: 'Up to about INR 59,623 crore (about 8 billion US dollars)', source: 'Bloomberg Quint' },
      { label: 'Fresh shares', value: '118.42 crore new shares', source: 'Chittorgarh' },
      { label: 'FY21 revenue and loss', value: `Sales ${cr(1993.79)}; net loss ${cr(816.43)}`, source: 'ICICIdirect, citing the prospectus' },
      { label: 'First day', value: 'Closed at INR 126, about 66% above the offer', source: 'Angel One' },
    ],
    lessons: [
      'Pre-IPO shares are not in the headline numbers. We work them out as post-issue shares (valuation / price) less new shares.',
      'A tiny offer for sale (INR 375 crore of INR 9,375 crore) means the company, not sellers, got nearly all the cash.',
      'A first-day gain of 66% means the issue was priced well below where the market valued it, which is a cost to existing holders.',
    ],
    caveats: [
      'Pre-IPO shares are derived from the reported valuation and may differ slightly from the prospectus because of share options.',
      'Fees (2%) and net debt (zero) are our simplifications.',
      'Revenue figures differ between sources (INR 1,994 crore sales versus INR 2,118 crore total income). We use sales.',
    ],
    links: [{ title: 'Chittorgarh: Zomato IPO details', url: 'https://www.chittorgarh.com/ipo_faqs/zomato-ipo/1126/' }, { title: 'Bloomberg Quint: Zomato IPO', url: 'https://www.bloombergquint.com/business/zomato-ipo-all-you-need-to-know' }],
  }),
  ipoCase({
    id: 'swiggy-ipo', title: 'Swiggy IPO, November 2024', company: 'Swiggy Ltd', asOf: 'Nov 2024',
    story: 'Swiggy raised INR 11,327 crore at INR 390 a share: about 40% new money and 60% sold by existing holders. It priced at roughly 7.8 times FY24 revenue and opened 7.7% above the offer.',
    price: 390, preSharesM: 2123.0, primaryM: 4499 * CR, secondarySharesM: 175.087, revenueM: 11247.39 * CR, revLabel: 'FY24 revenue from operations INR 11,247 crore (Groww, citing the prospectus)',
    fee: 0.02, pop: 0.077, popNote: 'listing price INR 420 on 13 Nov 2024, 7.7% above the INR 390 offer price (Finology; Trendlyne)',
    facts: [
      { label: 'Issue size', value: `${cr(11327)}: fresh issue ${cr(4499)} plus offer for sale ${cr(6828)}`, source: 'Finology; Business Standard' },
      { label: 'Offer price', value: 'INR 390 per share (band INR 371 to 390)', source: 'Finology' },
      { label: 'Valuation at the offer', value: 'About INR 87,299 crore post-issue; about 7.8 times FY24 revenue', source: 'Entrepreneur India' },
      { label: 'Shares sold', value: '11.54 crore fresh shares and 17.51 crore offered by existing holders', source: 'Finology' },
      { label: 'FY24 revenue and loss', value: `Revenue from operations ${cr(11247.39)}; net loss ${cr(2350.24)}`, source: 'Groww; Zerodha' },
      { label: 'Subscription', value: '3.59 times subscribed; INR 5,085 crore raised from anchor investors a day before', source: 'Business Standard' },
    ],
    lessons: [
      'The model gives a market cap of about INR 87,300 crore, 7.8 times revenue, which matches the reported figure. That cross-checks the share count and price. EV / revenue is lower (about 7.4x) because the new cash is deducted.',
      'A large offer for sale (INR 6,828 crore) means existing investors took most of the cash. Dilution from the fresh issue is only about 5%.',
      'Compare this multiple with Paytm\'s 47x: later deals priced growth companies much closer to revenue-based norms.',
    ],
    caveats: [
      'Listing prices differ between exchanges and sources (INR 412 on BSE, INR 420 on NSE). We use INR 420.',
      'Pre-IPO shares are derived from the reported valuation. Fees (2%) and net debt (zero) are our simplifications.',
    ],
    links: [{ title: 'Finology: Swiggy IPO', url: 'https://ticker.finology.in/IPO/listed/swiggy-ltd' }, { title: 'Business Standard: subscription result', url: 'https://www.business-standard.com/markets/capital-market-news/swiggy-ipo-ends-with-3-59x-subscription-124111101177_1.html' }],
  }),
  ipoCase({
    id: 'oyo-prism-ipo', title: 'OYO (Prism) IPO, December 2026', company: 'Oravel Stays Ltd (Prism), parent of OYO', asOf: 'Dec 2026',
    story: 'The OYO parent, now called Prism, is raising INR 3,350 crore, cut from INR 6,650 crore in the first filing, in a fresh issue priced at INR 12 to 13 a share. Unlike Paytm, it is profitable, so you can price it on revenue and on earnings.',
    price: 13, preSharesM: 15082, primaryM: 3350 * CR, secondarySharesM: 0, revenueM: 9697.93 * CR, revLabel: 'FY26 total income INR 9,698 crore (Univest, citing the draft prospectus). Total income is higher than revenue from operations.',
    fee: 0.02, pop: 0, popNote: 'no trading data used: the issue was still open when this case was built, so the first-day move is set to zero',
    facts: [
      { label: 'Issue size', value: `${cr(3350)}, all fresh issue, no offer for sale (original filing: ${cr(6650)})`, source: 'JM Financial; Univest; Rupeia' },
      { label: 'Price band', value: 'INR 12 to 13 per share; issue opened 11 Dec 2026', source: 'JM Financial; Millions' },
      { label: 'Valuation at the top of the band', value: 'About INR 22,957 crore after the issue (about 2.5 billion US dollars)', source: 'JM Financial' },
      { label: 'New shares', value: 'About 257.7 crore fresh shares', source: 'Millions; Univest' },
      { label: 'Profit', value: `FY26 profit after tax ${cr(994.18)} (FY25 ${cr(244.82)})`, source: 'Univest' },
      { label: 'FY25 revenue', value: `About ${cr(6253)} (sources differ between INR 5,604 and 6,259 crore)`, source: 'Rupeia; Wikipedia' },
    ],
    lessons: [
      'Because the company makes a profit, a price-to-earnings view applies. At the top of the band, value / FY26 profit is about 23 times (INR 22,957 crore / INR 994 crore).',
      'The issue was cut roughly in half because the company needed less money after stronger cash generation. Raising less means less dilution.',
      'A 100% fresh issue means every rupee goes to the company, unlike Paytm or Swiggy where sellers took cash.',
    ],
    caveats: [
      'Third-party pages differ on several figures (revenue, issue size history). We took the latest consistent set. Check the prospectus before relying on any number.',
      'Pre-IPO shares are derived from the reported valuation and price. Total income is used in place of revenue from operations.',
      'This is a live deal. Nothing here is investment advice.',
    ],
    links: [{ title: 'JM Financial: OYO IPO (Prism)', url: 'https://www.jmfinancialservices.in/blogs-and-articles/oyo-ipo-prism' }, { title: 'Univest: Prism IPO review', url: 'https://univest.in/blogs/prism-ipo-review-oyo-parent-rs-3350-crore-issue-financials-valuation-risks-should-you-subscribe' }],
  }),
];

const STARTERS: { id: string; model: ModelId; title: string; currency: CurrencyCode; story: string; lessons: string[] }[] = [
  { id: 'starter-bank', model: 'bank', title: 'Mid-sized bank', currency: 'AED', story: 'A bank growing loans 12% a year on a 3.6% margin. The point to study is how credit cost and the cost-to-income ratio decide return on equity while capital stays above the minimum.', lessons: ['Move credit cost up and see the return on equity fall faster than a cost saving can repair it.', 'Watch CET1 against the minimum when loan growth rises.'] },
  { id: 'starter-insurance', model: 'insurance', title: 'General insurer', currency: 'USD', story: 'A non-life insurer with a combined ratio close to 100%. Profit comes mainly from investing the float.', lessons: ['A combined ratio above 100% means underwriting loses money.', 'Check the solvency ratio in the Bear case.'] },
  { id: 'starter-oilgas', model: 'oilGas', title: 'Oil and gas producer', currency: 'USD', story: 'An upstream producer whose natural decline must be offset by capex. Value rests on the oil price, operating cost per barrel and reserve replacement.', lessons: ['Use the grid of price against decline to see the value range.', 'Reserve replacement below 100% shortens reserve life.'] },
  { id: 'starter-utility', model: 'utility', title: 'Regulated utility', currency: 'INR', story: 'A network utility earning an allowed return on a regulated asset base. Outperformance on cost lifts return above the allowance.', lessons: ['Fast asset base growth needs new equity.', 'Compare FFO / debt with the rating threshold.'] },
  { id: 'starter-retail', model: 'retail', title: 'Store-based retailer', currency: 'INR', story: 'A chain opening 20 stores a year. Store payback, same-store growth and gross margin decide the value.', lessons: ['Payback per new store is the test for every opening.', 'Gross margin moves Year 5 EBITDA more than the opening pace.'] },
  { id: 'starter-hospital', model: 'hospital', title: 'Hospital chain', currency: 'INR', story: 'A hospital group adding beds while lifting occupancy and revenue per occupied bed.', lessons: ['Fill existing beds before adding new ones.', 'Doctor and consumables share is the largest cost.'] },
  { id: 'starter-telecom', model: 'telecom', title: 'Telecom operator', currency: 'INR', story: 'A mobile operator with 150 million subscribers where ARPU growth and spectrum payments decide cash flow.', lessons: ['ARPU growth drops almost fully to EBITDA.', 'Spectrum payments are lumpy: test interest cover.'] },
  { id: 'starter-manufacturing', model: 'manufacturing', title: 'Steel or cement style plant', currency: 'INR', story: 'A single-product plant adding capacity each year. The spread between price and cost per tonne drives everything.', lessons: ['EBITDA per tonne is price less cost. Cost inflation erodes it.', 'Utilisation gains need no capex.'] },
  { id: 'starter-allocator', model: 'allocator', title: 'Real estate company with INR 15 crore to invest', currency: 'INR', story: 'A property company has INR 15 crore (150 million) and wants to know where to put it: rented commercial property, build and sell, joint development with a landowner, or land only, against a fixed deposit.', lessons: ['Compare the stress result as well as the base return.', 'Build and sell needs a project twice your money, so borrowing and buyer advances carry the rest.', 'Joint development needs less money per rupee of sales because the landowner takes a share.'] },
  { id: 'starter-buylease', model: 'buyLease', title: 'Buy or lease a machine', currency: 'INR', story: 'A business is offered a machine for INR 100 million, or on a lease. The lease looks cheap each year but costs more once tax, the loan and the end value are counted.', lessons: ['Compare the break-even lease payment with the quote.', 'The implied interest rate of the lease is the fair way to compare it with a bank loan.', 'Lower the end value and see when buying stops being cheaper.'] },
  { id: 'starter-debtequity', model: 'debtEquity', title: 'Raise debt or equity for a project', currency: 'INR', story: 'A listed company needs INR 100 million for a project. A loan keeps ownership but adds interest. New shares add no interest but dilute.', lessons: ['Find the operating profit at which the two options give the same earnings per share.', 'Check the lender limit in the Bear case.', 'Earnings per share ignores the extra risk of debt.'] },
  { id: 'starter-expandhold', model: 'expandHold', title: 'Expand or hold', currency: 'INR', story: 'A business with INR 5,000 million revenue can spend INR 800 million on new capacity. The question is what the expansion adds on top of doing nothing.', lessons: ['Check how much of the value comes from the assumed end value.', 'Delay and cost overrun can turn a good return into a loss.', 'Use the grid to find the break-even revenue.'] },
  { id: 'starter-conglomerate', model: 'conglomerate', title: 'Three-division group: consumer, telecom, materials', currency: 'INR', story: 'A group with three divisions at different growth, margin and capex. The group margin hides large differences between divisions.', lessons: ['Read the share-of-EBITDA rows to see where profit comes from.', 'A capex-heavy division can absorb the cash the others make.', 'Test the holding discount in the grid.'] },
  { id: 'starter-airline', model: 'airline', title: 'Airline', currency: 'INR', story: 'A carrier with 120 aircraft adding 15 a year. A few points of load factor or fuel cost decide whether it makes money.', lessons: ['Compare break-even load factor with the load factor flown.', 'Fuel per seat-km is the biggest swing cost.'] },
  { id: 'starter-pharma', model: 'pharma', title: 'Pharma company with a patent cliff', currency: 'USD', story: 'A drug maker whose main product loses its patent in Year 4 while a new product waits for approval.', lessons: ['Set approval to 0% and 100% to see both outcomes.', 'Faster generic erosion hurts more than slower growth helps.'] },
  { id: 'starter-fmcg', model: 'fmcg', title: 'Consumer goods company', currency: 'INR', story: 'A branded goods maker growing 9% a year with a steady gross margin and heavy brand spend.', lessons: ['One point of gross margin matters more than one point of volume.', 'Net cash builds when payout is below free cash flow.'] },
  { id: 'starter-renewables', model: 'renewables', title: 'Solar and wind power producer', currency: 'INR', story: 'A power producer adding 300 MW a year. Tariff and utilisation are fixed once built, so the build cost sets the return.', lessons: ['Watch interest cover as the debt grows with every build.', 'Tariff and CUF together decide Year 5 EBITDA.'] },
];

for (const s of STARTERS) {
  CASES.push({
    id: s.id, title: s.title, tag: 'Starter (illustrative)', currency: s.currency, models: [s.model], params: {}, blurb: s.story.split('. ')[0] + '.',
    info: {
      id: s.id, title: s.title, company: 'Illustrative, not any real company', kind: 'Industry starter', asOf: 'Dec 2026', story: s.story,
      facts: [{ label: 'Numbers', value: 'Round illustrative inputs chosen to look like a typical company in this industry. Replace them with your own.', source: 'Assumption' }],
      steps: ['Open the Assumptions panel and replace each input with your own figure.', 'Read the schedules, then click any black number to see its formula in words.', 'Use the sensitivity grid to test the two drivers that matter most.'],
      lessons: s.lessons, caveats: ['Not based on any company\'s accounts. Do not quote these numbers.'], links: [],
    },
  });
}

export function buildCase(c: CaseDef): ProjectState {
  const models = c.models.map((id) => {
    const m = defaultModelState(id);
    m.params = { ...m.params, ...(c.params[id] ?? {}) };
    return m;
  });
  return {
    name: c.title, client: c.info.company, currency: c.currency, scenario: 'base', models, framework: 'IFRS',
    sources: c.sources ?? {}, inputLog: [`Opened from the case library: ${c.title}.`, `Models: ${c.models.join(', ')}.`], caseInfo: c.info,
  };
}
