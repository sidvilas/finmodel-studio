import { evaluate, type LineClass } from '../src/utils/classifier';
// Held-out labels: phrased differently from the training set (company-report wording, other regions, typos, abbreviations).
const T: [string, LineClass][] = [
 ['Revenue from contracts with customers','revenue'],['Net operating revenues','revenue'],['Total net sales','revenue'],['Sales (net of returns)','revenue'],['Fees and commissions income','revenue'],['Revenue - FY','revenue'],['Total Revenues & other income','revenue'],['Consolidated turnover','revenue'],['Net Sales Revenue','revenue'],['Rev','revenue'],
 ['Cost of products and services sold','cogs'],['Cost of sales and services','cogs'],['Direct cost of revenue','cogs'],['Cost of materials consumed','cogs'],['COGS (excl. depreciation)','cogs'],['Manufacturing costs','cogs'],
 ['Selling, general & admin expenses','opex'],['SG and A','opex'],['Personnel expenses','opex'],['Other operating costs','opex'],['Admin and selling costs','opex'],['Total opex','opex'],['Employee costs','opex'],
 ['Adj. EBITDA','ebitda'],['EBITDA (reported)','ebitda'],['Earnings before interest, tax, depreciation & amortisation','ebitda'],['Operating EBITDA','ebitda'],['Underlying EBITDA','ebitda'],
 ['Depreciation & amortisation expense','da'],['Amortization and depreciation','da'],['Depreciation of fixed assets','da'],['Depreciation, depletion and amortization','da'],
 ['Operating profit (EBIT)','ebit'],['EBIT','ebit'],['Profit from operating activities','ebit'],['Operating result','ebit'],
 ['Interest and similar expenses','interest'],['Finance expense','interest'],['Interest charges','interest'],['Net finance costs','interest'],['Interest on term loans','interest'],
 ['Provision for income tax','tax'],['Income taxes','tax'],['Tax on profit','tax'],['Current and deferred tax expense','tax'],['Taxation','tax'],
 ['Profit for the year attributable to equity holders','netIncome'],['Net profit / (loss)','netIncome'],['Net income (loss)','netIncome'],['PAT','netIncome'],['Profit after taxation','netIncome'],
 ['Capital expenditure (cash)','capex'],['Purchases of property, plant and equipment','capex'],['Capex - maintenance','capex'],['Acquisition of fixed assets','capex'],
 ['Total borrowings','debt'],['Long-term loans and borrowings','debt'],['Bank debt','debt'],['Interest-bearing loans','debt'],['Term debt','debt'],
 ['Cash and bank balances','cash'],['Cash & cash equivalents','cash'],['Cash and short-term deposits','cash'],['Closing cash balance','cash'],
 ['Trade and other receivables','receivables'],['Accounts receivable, net','receivables'],['Sundry debtors','receivables'],['Debtors','receivables'],
 ['Inventories','inventory'],['Closing stock','inventory'],['Inventory (net)','inventory'],['Stock-in-trade','inventory'],
 ['Trade and other payables','payables'],['Accounts payable','payables'],['Trade creditors','payables'],['Creditors','payables'],
 ['Total assets','other'],['Share capital','other'],['Number of shares','other'],['Dividend per share','other'],['Notes','other'],['Income from investments','other'],['Right-of-use assets','other'],['Total shareholders equity','other'],['Deferred revenue','other'],['EPS','other'],['Source: company filings','other'],['Gross margin %','other'],
];
const r = evaluate(T.map(([label, cls]) => ({ label, cls })));
console.log(`held-out labels ${r.n}: accuracy ${(r.accuracy*100).toFixed(1)}%, auto-accepted ${r.confident} (${(r.confident/r.n*100).toFixed(0)}%) at accuracy ${(r.confidentAccuracy*100).toFixed(1)}%`);
for (const [k,v] of Object.entries(r.perClass)) console.log(k.padEnd(12), `${v.correct}/${v.n}`);
import { LINE_ITEMS } from '../src/utils/excelParser';
import { classify, AUTO_ACCEPT } from '../src/utils/classifier';
let ruleHit=0, ruleOk=0, agree=0, agreeOk=0, disagree=0;
for (const [label, cls] of T) {
  const rule = LINE_ITEMS.find((d) => d.re.test(label))?.key ?? 'other';
  const c = classify(label);
  if (rule !== 'other') { ruleHit++; if (rule === cls) ruleOk++; }
  const accepted = rule === c.cls && c.p >= AUTO_ACCEPT;
  if (accepted) { agree++; if (rule === cls) agreeOk++; } else disagree++;
}
console.log(`rules alone: matched ${ruleHit}, right ${ruleOk} (${(ruleOk/ruleHit*100).toFixed(0)}%) | rules+classifier agree: ${agree} of ${T.length}, right ${agreeOk} (${(agreeOk/agree*100).toFixed(1)}%) | sent to review: ${disagree}`);
