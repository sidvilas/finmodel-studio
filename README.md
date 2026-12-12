# FinModel Studio

Financial modelling and executive deck generator. Runs 100% in the browser. No backend.

- 15 engines: three-statement, FP&A, 13-week cash, consolidation, DCF, trading comps, precedents, SOTP, LBO, accretion/dilution, IPO, real estate, project finance, SaaS, options
- Upload .xlsx/.xls/.csv or describe the model in plain English (rule-based NLP, no key needed)
- Optional Claude or Gemini key (stored in localStorage only) for messy data and commentary
- Exports: formula-driven Excel (ExcelJS) and an 8-slide deck plus appendix (PptxGenJS)

## Run
    npm install
    npm run dev        # local
    npm run build      # static site in dist/ (base './')
    npm test           # engine self-test

## Deploy
Push to `main` of `sidvilas.github.io`. `.github/workflows/deploy.yml` builds and publishes to GitHub Pages
(Settings > Pages > Source: GitHub Actions).
