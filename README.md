# CashPulse — 13-Week Enterprise Cash-Flow & Working Capital Workbench

**Built for Dev Winter of Creativity 2026 (FinTech & Economics / Business & Management Track)**  
- **Live Demo:** https://nonamehun12.github.io/cashpulse-ai/
- **Automated Tests:** `node tests/test.js` (**14 / 14 passing**)

## Overview
Over 80% of SMEs fail not from lack of accounting profit, but from **working-capital timing mismatches** (high DSO, short DPO, unhedged FX exposure, and lumpy one-time tax/CapEx outflows). **CashPulse** is a zero-setup, browser-native 13-week direct cash-flow workbench built for founders, CFOs, and finance analysts.

## Key Features
- **Direct-Method 13-Week Engine:** Lags cash collections by DSO and COGS outflows by DPO, models EUR/USD FX shock on cross-border inflows, and guarantees strict scenario monotonicity (**Upside ≥ Base ≥ Downside** across all 13 weeks).
- **Interactive Cash-Flow Bridge (Waterfall):** Decomposes exact sources & uses from Week 0 Open to Week 13 Close with hover breakdowns and exact-euro reconciliation.
- **One-Time Cash Event Injector:** Add/remove lumpy inflows & outflows (VAT, annual prepayments, CapEx) directly into the curve, waterfall, and ledger.
- **Treasury Action Playbook & Break-Even Strip:** Quantifies exact EUR liquidity unlocks (AR acceleration, AP extension, FX forward hedge, OpEx guardrails) alongside Cash Break-Even Weekly Revenue and Minimum Cash-Neutral Gross Margin.
- **Enterprise Exports & UX:** 3 industry presets (B2B SaaS, Cross-Border E-Commerce, European Manufacturing), Light/Dark mode toggle, CSV Assumption Import/Export, and Print-to-PDF CFO Board Brief.

## Run Locally & Test
```bash
node tests/test.js
python3 -m http.server 8080
```
