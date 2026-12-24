# CashPulse AI — 13-Week Enterprise Cash-Flow & Working Capital Copilot

**Built for Dev Winter of Creativity 2026 (Enterprise & Productivity Track)**  
Live Demo: https://nonamehun12.github.io/cashpulse-ai/

## Problem
Over 80% of small and mid-sized enterprises (SMEs) fail not because they are unprofitable on paper, but because of **timing mismatches in working capital** — slow customer collections (high DSO), rigid supplier terms (low DPO), and unhedged FX shocks on cross-border invoices. Static spreadsheets break as soon as CFOs try to stress-test multiple downside scenarios.

## Solution
**CashPulse AI** is a zero-setup, browser-native **13-Week Direct Cash-Flow Forecasting & Liquidity Stress-Testing Copilot** built for founders, FP&A analysts, and SME finance teams.

### Key Features
- **13-Week Direct Cash-Flow Engine:** Models actual cash inflows and COGS outflows lagged by **DSO (Days Sales Outstanding)** and **DPO (Days Payable Outstanding)** alongside **EUR/USD FX shock sensitivity**.
- **3-Scenario Stress Testing:** Simultaneously plots **Base**, **Upside (+12% revenue, -5d DSO)**, and **Downside (-18% revenue, +10d DSO)** curves against a configurable **Minimum Liquidity Safety Buffer**.
- **AI CFO Action Playbook:** Automatically diagnoses liquidity bottlenecks and quantifies exact EUR working-capital unlocks (AR acceleration, AP term extension, FX forward hedging, OpEx guardrails, and idle-cash T-bill sweeps) with a one-click **Simulate Optimal Playbook** mode.
- **Enterprise Workflow Ready:** Includes 3 industry presets (B2B SaaS, Cross-Border E-Commerce, European Manufacturing), **CSV Assumption Import**, **13-Week Forecast CSV Export**, and **Print-to-PDF CFO Board Brief**.

## Run Locally
No build step or API keys required — open `index.html` in any modern browser or serve via:
```bash
python3 -m http.server 8080
```
