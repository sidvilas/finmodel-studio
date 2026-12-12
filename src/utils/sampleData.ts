import type { ModelId, SheetData } from '../types/models';

export interface SampleDef {
  id: string;
  name: string;
  description: string;
  fileName: string;
  prompt: string;
  models: ModelId[];
  currency: 'USD' | 'AED' | 'INR' | 'EUR' | 'GBP';
  sheets: SheetData[];
}

const sheet = (name: string, rows: (string | number | null)[][]): SheetData => ({ name, rows });

/* ---------------------------- UAE Real Estate Tower ---------------------------- */
const uaeTower: SampleDef = {
  id: 'uae-tower',
  name: 'UAE Real Estate Tower',
  description: 'Mixed residential tower in Dubai: rent roll, cost budget, exit assumptions (AED).',
  fileName: 'Sample_UAE_Real_Estate_Tower.xlsx',
  prompt:
    'Build a real estate development model for our Dubai residential tower using the uploaded rent roll and budget, 55% loan-to-cost at 6.5%, exit cap rate of 7%, and prepare a board presentation. Currency AED.',
  models: ['realEstate'],
  currency: 'AED',
  sheets: [
    sheet('Rent Roll', [
      ['Unit Mix and Rent Roll - Marina Heights Tower (AED)'],
      [],
      ['Unit Type', 'Units', 'Sqft per Unit', 'Rent per Sqft p.a. (AED)'],
      ['Studio', 120, 480, 165],
      ['1 Bedroom', 220, 720, 150],
      ['2 Bedroom', 180, 1150, 135],
      ['3 Bedroom', 60, 1700, 125],
      ['Retail Podium (units)', 8, 2500, 210],
    ]),
    sheet('Cost Budget', [
      ['Development Budget (AED m unless stated)'],
      [],
      ['Land cost', 180],
      ['Hard cost per sqft GFA (AED)', 520],
      ['Soft costs % of hard cost', 0.12],
      ['Contingency %', 0.05],
      ['Gross floor area (sqft)', 680000],
    ]),
    sheet('Assumptions', [
      ['Key Assumptions'],
      [],
      ['Exit cap rate', 0.07],
      ['Stabilised occupancy', 0.92],
      ['Loan-to-cost', 0.55],
      ['Interest rate', 0.065],
      ['Rent growth', 0.03],
    ]),
  ],
};

/* ------------------------------- SaaS Series B -------------------------------- */
const saasB: SampleDef = {
  id: 'saas-series-b',
  name: 'SaaS Series B',
  description: 'B2B SaaS startup: unit economics metrics, 3-year P&L and ESOP option strikes (USD).',
  fileName: 'Sample_SaaS_Series_B.xlsx',
  prompt:
    'We are a Series B SaaS company. Build a 36-month ARR and unit economics model with 2% monthly churn and CAC of 6k, and price our ESOP option grant. Prepare an investor deck.',
  models: ['saas', 'options'],
  currency: 'USD',
  sheets: [
    sheet('Historical P&L', [
      ['Historical P&L (USD m)'],
      [],
      ['', 'FY2023', 'FY2024', 'FY2025'],
      ['Revenue', 6.8, 11.9, 19.4],
      ['Cost of revenue', 1.6, 2.7, 4.3],
      ['Operating expenses', 9.9, 15.6, 23.1],
      ['EBITDA', -4.7, -6.4, -8.0],
      ['Cash', 14.5, 21.0, 12.0],
    ]),
    sheet('SaaS Metrics', [
      ['Operating metrics'],
      [],
      ['Opening customers', 330],
      ['ARPA (monthly, USD k)', 1.2],
      ['New customers per month', 60],
      ['Monthly churn', 0.02],
      ['CAC (USD k)', 6],
      ['Gross margin', 0.78],
    ]),
    sheet('Option Strikes', [
      ['ESOP option grant - strikes and implied volatility'],
      [],
      ['Strike', 'Implied Vol'],
      [8, 0.62], [10, 0.58], [12, 0.55], [14, 0.53], [16, 0.52], [18, 0.52],
      [],
      ['Spot price (409A)', 12.5],
      ['Volatility', 0.55],
      ['Strike', 14],
      ['Risk-free rate', 0.043],
      ['Time to expiry (years)', 4],
    ]),
  ],
};

/* ------------------------------- Industrial LBO -------------------------------- */
const industrialLbo: SampleDef = {
  id: 'industrial-lbo',
  name: 'Industrial LBO',
  description: 'Mid-market industrial manufacturer: 3-year P&L, deal terms and peer multiples (USD).',
  fileName: 'Sample_Industrial_LBO.xlsx',
  prompt:
    'I uploaded our 3-year historical P&L. Build a 5-year DCF and LBO model assuming 8% revenue growth, 60% debt at 7.5%, and 11x exit multiple, and prepare a board presentation',
  models: ['dcf', 'lbo'],
  currency: 'USD',
  sheets: [
    sheet('Historical P&L', [
      ['Industrial Components Co. - Historical P&L (USD m)'],
      [],
      ['', 'FY2023', 'FY2024', 'FY2025'],
      ['Revenue', 455, 512, 574],
      ['Cost of goods sold', 295, 330, 368],
      ['Operating expenses', 70, 78, 86],
      ['EBITDA', 90, 104, 120],
      ['Depreciation & amortisation', 20, 22, 24],
      ['Capex', 22, 25, 28],
      ['Net income', 40, 48, 58],
      ['Total debt', 190, 175, 160],
      ['Cash', 25, 32, 41],
    ]),
    sheet('Deal Terms', [
      ['Proposed transaction terms'],
      [],
      ['Entry multiple', 9.5],
      ['Exit multiple', 10],
      ['Tax rate', 0.25],
      ['Interest rate', 0.075],
      ['Debt % of EV', 0.6],
    ]),
    sheet('Peer Multiples', [
      ['Trading comparables (USD m)'],
      [],
      ['Company', 'Share Price', 'Shares (m)', 'Debt', 'Cash', 'LTM Revenue', 'LTM EBITDA', 'LTM Net Income'],
      ['Apex Industrial', 38.4, 120, 520, 140, 2400, 396, 190],
      ['Borealis Mfg', 22.1, 210, 610, 180, 2850, 456, 210],
      ['Cobalt Components', 51.8, 85, 380, 90, 1650, 281, 150],
      ['Dynamo Tools', 17.6, 300, 820, 210, 3300, 462, 205],
      ['Everest Fabrication', 29.3, 150, 450, 160, 1900, 304, 148],
      ['Forge Holdings', 44.0, 110, 700, 130, 2200, 374, 175],
    ]),
  ],
};

/* ------------------------- Multi-Division Conglomerate -------------------------- */
const conglomerate: SampleDef = {
  id: 'conglomerate',
  name: 'Multi-Division Conglomerate',
  description: 'Diversified group: five divisions with multiples and four regional entities (AED).',
  fileName: 'Sample_Multi_Division_Conglomerate.xlsx',
  prompt:
    'Value our conglomerate on a sum-of-the-parts basis using the Divisions tab, consolidate the regional entities with intercompany eliminations, and prepare a board presentation. Currency AED.',
  models: ['sotp', 'consolidation'],
  currency: 'AED',
  sheets: [
    sheet('Divisions', [
      ['Divisional valuation inputs (AED m)'],
      [],
      ['Division', 'Valuation Basis', 'Metric', 'Multiple'],
      ['Consumer Brands', 'EV/EBITDA', 140, 11],
      ['Industrial Services', 'EV/EBITDA', 95, 8.5],
      ['Technology', 'EV/Revenue', 210, 3.2],
      ['Real Estate', 'NAV', 320, 0.9],
      ['Energy', 'EV/EBIT', 60, 7],
    ]),
    sheet('Entities', [
      ['Regional entities (local currency, millions)'],
      [],
      ['Entity', 'Currency', 'FX Rate', 'Prior FX Rate', 'Revenue', 'COGS', 'Opex', 'D&A', 'Interest', 'Tax Rate', 'Intercompany Sales'],
      ['UAE HoldCo', 'AED', 1, 1, 420, 250, 80, 18, 12, 0.09, 40],
      ['India Ops', 'INR', 0.044, 0.046, 5200, 3300, 900, 220, 90, 0.25, 600],
      ['UK Sales', 'GBP', 4.65, 4.55, 58, 36, 12, 2, 1, 0.25, 5],
      ['EU Distribution', 'EUR', 4.0, 3.95, 66, 42, 13, 2.5, 1.5, 0.21, 8],
    ]),
    sheet('Group P&L', [
      ['Group historical P&L (AED m)'],
      [],
      ['', 'FY2023', 'FY2024', 'FY2025'],
      ['Revenue', 1210, 1330, 1450],
      ['Cost of sales', 760, 830, 905],
      ['Operating expenses', 240, 262, 284],
      ['EBITDA', 210, 238, 261],
      ['Total debt', 520, 480, 450],
      ['Cash', 110, 125, 140],
    ]),
  ],
};

export const SAMPLES: SampleDef[] = [uaeTower, saasB, industrialLbo, conglomerate];
