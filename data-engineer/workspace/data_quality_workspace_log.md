# Data Engineer — Workspace Log
## Data Quality Check — Bybit DEMO | 2026-05-23

### Timestamps
- Data captured: 2026-05-23 02:00:16 UTC
- Analysis time: 2026-05-23 ~10:01 UTC
- Data age: ~8 hours

### Check 1: Data Source Health (Latency)
- Latency: ~8 hours from capture to analysis
- Status: ⚠️ WARNING — acceptable for DEMO/offline analysis, but unacceptable for real-time trading
- Source: Bybit DEMO (single source, no multi-source cross-validation possible)

### Check 2: Internal Consistency Verification

#### Equity = Wallet + uPnL?
- Equity: 8456.3878655
- Wallet: 8297.4500655
- uPnL: 158.9378
- Wallet + uPnL = 8297.4500655 + 158.9378 = 8456.3878655 ✅ MATCHES EXACTLY

#### Position uPnL Verification (Short)
- Entry: 76957.4, Mark: 75472, Qty: 0.107
- (Entry - Mark) × Qty = (76957.4 - 75472) × 0.107 = 1485.4 × 0.107 = 158.9378 ✅

#### Risk Metrics Verification
- 总浮亏占权益: 158.9378 / 8456.3878655 = 1.879% → reported 1.88% ✅ (rounding)
- 实际杠杆率: 8234.44 / 8456.3878655 = 0.9737 → reported 0.97x ✅
- 最高持仓集中度: 8234.44 / 8456.3878655 = 97.37% → reported 97.4% ✅

#### 7-day Total Verification
- May 17: +86.36 (detail: 37.44 + 48.92 = 86.36 ✅)
- May 22: +74.48 (detail: 32.11 + 42.37 = 74.48 ✅)
- Total: 86.36 + 74.48 = 160.84 ✅ Matches reported total

#### 7-day vs 30-day Discrepancy — May 17 ⚠️
- 7-day section: May 17 = +86.36 USDT
- 30-day section: May 17 = +203.18 USDT
- Difference: 116.82 USDT ❌ DISCREPANCY
- The 7-day detail shows exactly 2 trades on May 17 totaling 86.36.
- 30-day shows 203.18 for the same date.
- Possible explanations: (a) additional May 17 trades not shown in 7-day detail, (b) data aggregation error

#### 30-day Sum Verification
- Line-item sum: -380.42, reported total: -380.41
- Difference: 0.01 USDT ✅ Acceptable rounding

#### Cumulative Realized PnL
- Reported: -1702.5499345 USDT
- 30-day trades sum to -380.41, implying trades >30 days ago sum to -1322.14
- Cannot independently verify without full history

### Check 3: K-line Data Completeness
- ❌ NO K-line/OHLCV data in the snapshot
- Only account-level, position, and trade data provided
- Cannot assess candle alignment, gap detection, multi-timeframe consistency
- This is a significant gap in the injected data scope

### Check 4: Anomalies & Inconsistencies

🚩 **Anomaly A1 — May 17 Date Mismatch (HIGH)**
  7-day shows +86.36, 30-day shows +203.18 for same date. Difference of 116.82 USDT.

🚩 **Anomaly A2 — 今日/昨日 Labeling Error (MEDIUM)**
  "今日盈亏" → 2026-05-22 (reasonable: latest completed day)
  "昨日盈亏" → 2026-05-17 (incorrect: May 17 is 5 days before May 22, not "yesterday")
  No trades recorded for May 18-21 or May 23. Likely a label auto-generation bug.

🚩 **Anomaly A3 — No K-line Data (HIGH)**
  Essential for data engineer role, completely absent from snapshot.

⚠️ **Observation O1 — High Concentration Risk**
  BTCUSDT at 97.4% of equity. Not a data quality issue per se, but notable.

⚠️ **Observation O2 — 100% Win Rate (7-day)**
  4 out of 4 winning trades. Unusual but possible — data doesn't flag this as an error.

⚠️ **Observation O3 — Single Source Only**
  No multi-source cross-validation possible (only Bybit DEMO data). Cannot verify price accuracy against Binance or other sources.

### Interim Score Assessment
- K-line alignment: ❌ CANNOT ASSESS (no data)
- Internal consistency: ✅ Mostly passing (1 discrepancy found)
- Source health: ⚠️ Warning (8h latency, single source)
- Overall: **C** (data is usable for high-level account review but incomplete for trading analysis)
