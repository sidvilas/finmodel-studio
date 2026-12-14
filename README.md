# Financial Model Studio (FinModel Studio)

Free, browser-only tool that builds formula-driven Excel models and consulting-style decks. Nothing is uploaded: files are read in the browser. Live: https://sidvilas.github.io/finmodel-studio/

## What is in version 2

- **35 models (18 corporate finance and valuation, 17 industry and decision models; buy vs lease, debt vs equity, expand vs hold):** industry models cover banking, insurance, oil and gas, utilities, retail, healthcare, telecom, manufacturing, airlines, pharma, consumer goods and renewables. A real-case library (Paytm, Zomato, Swiggy and OYO IPOs) shows how an IPO is priced. Corporate finance: three-statement, FP&A, 13-week cash, consolidation, DCF, trading comps, precedents, sum-of-the-parts, LBO, accretion/dilution, IPO, real estate, project finance, SaaS unit economics, options, **M&A deal model** (sources and uses, purchase price allocation, earn-out, synergies, deal return, leverage), **funding rounds, cap table and exit waterfall**, **debt schedule and covenant tests**.
- **Bear / Base / Bull** scenarios on every model.
- **Excel with 11 sheets**: Read Me, Executive Summary, Assumptions and Drivers (with the source of every input), Model Schedules, Valuation and Returns, Sensitivity Analysis, **Formula Map** (every line in plain words plus the real Excel formula), Model Checks (including live formulas), Accounting and Rules (framework differences and a live lease bridge), Limits and Assumptions, Glossary. Colour code: blue inputs, black formulas, green links.
- **Uploads:** Excel, CSV, PDF (text), Word, text, HTML, JSON and pasted text. Number formats such as (500), 1.234,5, $1.2bn, Rs crore are read. Lines the pattern rules and a built-in classifier read differently go to a review list. An optional input template gives an exact read.
- **Currency:** conversion with an editable, dated rate table, applied only when you choose. Changing the label never changes amounts.
- **Accounting and rules:** IFRS, US GAAP, Ind AS switch with a bridge (not dual reporting); rules library with a checked flag; upload or type your own policy text, scanned by keyword (free) or read by optional AI with quoted lines.
- **Project hub:** every assumption with its source, checks, limits for each model, glossary, AI on/off explanation, save/open project file, saved cases, run fingerprint.
- **Optional AI** with your own Claude or Gemini key. It only proposes; every proposal is confirmed by you; it never calculates. Without it everything above still works.

## What it does not do

See the "What it assumes and does not do" tab in the app and the "Limits and Assumptions" sheet in Excel. In short: not audited, not advice; shipped defaults are examples; scanned PDFs are not read; the framework switch is a bridge and not full dual reporting; exchange rates are indicative unless you edit them; model-specific limits are listed per model.

## Tests

```
npm test                          # engine checks, waterfall and integrity checks
npx tsx scripts/ingesttest.ts     # 20 messy upload fixtures plus the template round trip
npx tsx scripts/classifiertest.ts # classifier accuracy on held-out labels
npx tsx scripts/exporttest.ts     # writes out/bundle_nocache.xlsx
npx tsx scripts/verify.ts         # compares every cached Excel value with a LibreOffice recalculation
```

Fixture generator: `fixtures/gen.py`. Fixtures and the classifier test set were written by the author of the tool, so the accuracy figures describe those files and are not a promise for your files.

## Run it

```
npm install
npm run dev     # local
npm run build   # production build in dist/
```
