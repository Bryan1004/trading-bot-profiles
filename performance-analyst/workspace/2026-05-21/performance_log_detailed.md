# Performance Log — 2026-05-21
## Detailed Metrics & Calculations

---

## 1. Raw Data Inputs

### Account Overview
```
Current Equity:       8,082.56 USDT
Wallet Balance:       8,220.22 USDT
Unrealized PnL:       -137.66 USDT
Cumulative Realized:  -1,779.78 USDT
Estimated Initial:    10,000.00 USDT
```

### Active Position
```
BTCUSDT | Short | 0.159 BTC | Entry: 76,957.4 | Mark: 77,823.2
uPnL: -137.66 | Leverage: 10x | Stop Loss: 78,221.2
Distance to Stop: +0.51% from mark price
```

### 30-Day Closed Trades
```
Total:      -391.08 USDT
Trades:     19
Win Rate:   57.9% (11 wins, 8 losses)
```

### 7-Day Trades (May 15-17)
```
Total:      +105.04 USDT
Trades:     6
Win Rate:   66.7% (4 wins, 2 losses)
Win Total:  +203.18
Loss Total: -98.14
Profit Factor: 203.18 / 98.14 = 2.07
```

### Changes from Yesterday (May 20 → May 21)
```
Equity Change:        -162.27 USDT  (-1.97%)
Wallet Change:        +2.51 USDT    (funding/interest)
Unrealized Change:    -164.78 USDT  (position MTM swing)
New Closed Trades:    0
```

---

## 2. Equity Curve Update

### Cumulative Performance
```
Period             | Realized Equity | Total Equity (w/ uPnL)
Initial (approx)   | 10,000.00       | 10,000.00
Yesterday (May 20) |  8,217.71*      |  8,244.83     
Today   (May 21)   |  8,220.22       |  8,082.56
```

### 30-Day Daily Returns (trading days with PnL events)
| # | Date       | PnL        | Equity     | Daily Return |
|---|------------|------------|------------|-------------|
| 1 | 2026-04-21 | -225.46    | 8,385.84   | -2.62%      |
| 2 | 2026-04-22 | +187.86    | 8,573.70   | +2.24%      |
| 3 | 2026-04-23 | -154.38    | 8,419.32   | -1.80%      |
| 4 | 2026-04-27 | -86.08     | 8,333.24   | -1.02%      |
| 5 | 2026-05-07 | -42.66     | 8,290.58   | -0.51%      |
| 6 | 2026-05-10 | +39.75     | 8,330.33   | +0.48%      |
| 7 | 2026-05-11 | +21.80     | 8,352.13   | +0.26%      |
| 8 | 2026-05-12 | -213.24    | 8,138.89   | -2.55%      |
| 9 | 2026-05-15 | -98.14     | 8,040.75   | -1.21%      |
|10 | 2026-05-17 | +203.18    | 8,243.93   | +2.53%      |
|11 | 2026-05-21 | -162.27    | 8,081.66   | -1.97%      |

### 30-Day Returns Statistics
```
Returns array: [-2.62, +2.24, -1.80, -1.02, -0.51, +0.48, +0.26, -2.55, -1.21, +2.53, -1.97]

Mean Daily Return:  -0.56%
Std Dev (sample):    1.78% per day

Annualized Return:   -0.56% × 252 = -141.4%
Annualized Volatility: 1.78% × √252 = 28.18%
```

---

## 3. Rolling Sharpe Ratio

### 30-Day Rolling Sharpe
```
  Sharpe = (-141.4% - 0%) / 28.18% = -5.02
  Previous (May 20): -5.94
  Change:            +0.92 (improving)
```

**Analysis:** The 30-day Sharpe improved from -5.94 to -5.02. The -0.92 improvement is entirely driven by the roll-off of the worst days (Apr 15-19) from the 30-day window. This is a mechanical effect, not an operational improvement. The Sharpe remains deeply negative — anything below -3.0 is critical.

### 7-Day Rolling Sharpe
```
  Returns (May 15, 17, 21): [-1.21%, +2.53%, -1.97%]
  Mean Daily Return:         -0.22%
  Std Dev:                    2.41%
  Annualized Return:         -54.7%
  Annualized Vol:            38.24%
  Sharpe:                    -1.43
```

**Analysis:** The 7-day Sharpe of -1.43, while negative, is much less severe than the 30-day figure. The high volatility (38.24% annualized) is expected with only 3 data points and directional swings.

### Sharpe Trend
| Date       | 30-Day Sharpe | Direction  |
|------------|---------------|------------|
| May 20     | -5.94         | —          |
| May 21     | -5.02         | 🟡 Improving |
| Prev (hist)| +1.15         | 🔴 Collapse |

> **Critical finding:** The Sharpe has collapsed from a historical +1.15 to the current -5.02. Even with the improvement from -5.94, the strategy is generating severely negative risk-adjusted returns.

---

## 4. Maximum Drawdown

```
Peak Equity:   10,000.00 USDT (inception)
Trough Equity: 8,082.56 USDT (current, with uPnL)
Max Drawdown:  (8,082.56 - 10,000.00) / 10,000.00 = -19.17%

Yesterday's DD: -17.77%
DD Change:      -1.40pp (worsened)
```

**Note:** The drawdown has deepened from -17.77% to -19.17%, crossing the -19% threshold. The current short position losing -137.66 is the primary driver. If BTC continues to rally, the drawdown could exceed -20%.

---

## 5. Profitability Metrics (30-Day)

### 7-Day Subset (known wins/losses)
```
Winners (4):  27.50 + 89.32 + 37.44 + 48.92 = +203.18
Losers (2):   84.75 + 13.39                = -98.14
Net:          +105.04
Profit Factor: 2.07
Avg Win:      +50.80
Avg Loss:     -49.07
```

### Remaining 13 Trades (estimated)
```
Implied from 30d total: -391.08 - 105.04 = -496.12
Wins in remainder:  11 total - 4 = 7 wins
Losses in remainder: 8 total - 2 = 6 losses

Estimated avg win (remainder):  ~25.00
Estimated avg loss (remainder): ~122.00
PF (remainder): approx 0.24
```

### Full 30-Day Metrics
```
Win Rate:       57.9%  (11W / 19 trades)
Profit Factor:  ~0.46  (378.20 / 830.14 est.)
Avg Trade PnL:  -20.58
Avg Win:        ~34.38
Avg Loss:       ~95.02
Win/Loss Ratio: 0.36x
```

---

## 6. Benchmark Comparison vs BTC

### BTC Price Context (from trade data)
```
May 15 high:    80,456.2  (short entries)
May 17 mid:     78,699.9  (long entries)
May 21 mark:    77,823.2  (current)

BTC Change (May 15→May 21): (77,823.2 - 80,456.2)/80,456.2 = -3.27%
```

### Comparison
| Metric               | Strategy (30d) | BTC (30d approx) | Δ              |
|----------------------|----------------|-------------------|----------------|
| Return               | -19.17%        | -3.3% (est.)      | -15.87pp 🔴   |
| Max DD               | -19.17%        | ~-4%              | -15.17pp 🔴   |
| Volatility (daily)   | 1.78%          | ~2.0-2.5%         | Lower (but neg)|

> **Note:** The strategy now underperforms BTC less dramatically than yesterday's -44.93pp gap because BTC has also declined from recent highs. However, the -15.87pp alpha gap is still significant and negative.

---

## 7. Strategy Attribution Analysis

### Directional Analysis

| Trading Day | Direction | Result   | PnL    | Assessment              |
|-------------|-----------|----------|--------|-------------------------|
| May 15      | Sell x2   | ❌❌     | -98.14 | Shorting in a rally     |
| May 17      | Buy x4    | ✅✅✅✅  | +203.18| Caught downward trend   |
| May 21 (open)| Sell x1  | ⏳        | -137.66*| Shorting at 76,957, now underwater |

*Unrealized

### Strategy Regime Analysis (STRAT-20260518-001)
```
Parameters: fast_ema=16, slow_ema=55, atr_mult=3.0, vol_ratio=1.4, rsi=[30,70]

Key observations:
1. EMA crossover (16/55): Likely generating short signals as fast EMA crosses below slow EMA
2. RSI range 30-70: Currently RSI may be in neutral zone (no extreme)
3. Volume ratio 1.4: Requires 40% above avg volume to trigger
4. ATR multiplier 3.0: Wide stop levels

Current position (short at 76,957) suggests the strategy:
- Detected bearish EMA crossover
- Entered short anticipating continued downside
- Position is underwater with stop at 78,221 (+0.51%)
```

### Optimization Effect (Post-May 18)
```
Pre-strategy trades (May 15):    2 shorts, -98.14 (100% loss rate)
Post-strategy window (May 17):   4 longs, +203.18 (100% win rate)
Post-strategy current (May 21):  1 short, -137.66 uPnL (open)

Observation: The May 17 batch of 4 longs was highly successful but was executed
before the formal strategy deployment date (May 18). Since deployment, the only
trade is the current short which is underwater. Limited data to assess optimization.
```

---

## 8. Performance Decay Monitoring

### 7-Day vs 30-Day Comparison

| Metric            | 30-Day    | 7-Day     | Δ           | Assessment |
|-------------------|-----------|-----------|-------------|------------|
| Closed PnL        | -391.08   | +105.04   | +496.12 🟢  | Improving  |
| Win Rate          | 57.9%     | 66.7%     | +8.8pp 🟢   | Improving  |
| Avg Trade PnL     | -20.58    | +17.51    | +38.09 🟢   | Improving  |
| Profit Factor     | ~0.46     | 2.07      | +1.61 🟢    | Improving  |
| Trade Frequency   | 0.63/day  | 0.86/day  | —           | Stable     |

### Week-over-Week PnL Trajectory (30-day window)

| Period          | PnL      | Direction |
|-----------------|----------|-----------|
| Week ~1 (Apr 21-23) | -191.98 | 🔴 Down    |
| Week ~2 (Apr 27)     | -86.08  | 🔴 Down    |
| Week ~3 (May 7-11)   | +18.89  | 🟢 Up      |
| Week ~4 (May 12-15)  | -311.38 | 🔴 Sharp Down (largely May 12) |
| Week ~5 (May 17-21)  | +40.91  | 🟡 Mixed (+203 then -162 MTM)  |

### Decay Assessment
```
Composite: 🟡 MIXED — Recent 7-day closed trades show improvement, but the open
position is deteriorating rapidly. The 30-day window improved mechanically due
to old losses rolling off, not due to new profitable trades.
```

---

## 9. Risk Metrics Summary

| Risk Metric             | Value      | Rating   | Change vs Yesterday |
|-------------------------|------------|----------|---------------------|
| Sharpe Ratio (30d)      | -5.02      | 🔴 Crit  | +0.92 🟢           |
| Sharpe Ratio (7d)       | -1.43      | 🔴 Bad   | New                 |
| Calmar Ratio            | -7.37      | 🔴 Crit  | Slight improvement  |
| Max Drawdown            | -19.17%    | 🔴 Sev   | -1.40pp 🔴         |
| Win Rate (30d trades)   | 57.9%      | 🟡 Avg   | +12.1pp 🟢         |
| Profit Factor           | ~0.46      | 🔴 Bad   | —                   |
| Avg Win / Avg Loss      | 0.36x      | 🔴 Bad   | —                   |
| Active Position Risk    | -137.66@10x| 🔴 High  | New                 |
| Stop Distance           | +0.51%     | 🔴 Danger| New                 |

---

## 10. Forward Outlook

| Scenario                                   | Prob | Implication |
|--------------------------------------------|------|-------------|
| BTC continues rallying → stop hit at 78,221 | 40%  | Additional ~$63 loss (+0.51% × 0.159 × 10x), total drawdown ~-19.7% |
| BTC reverses → short becomes profitable     | 35%  | Partial drawdown recovery toward -17% |
| BTC range-bound → minor MTM swings          | 25%  | Funding costs accumulate on 10x short |

**Key risk:** The stop loss at 78,221.2 is only +0.51% from current mark (77,823.2). With BTC's typical daily volatility of 2-3%, this stop could be hit within hours.

**Next review threshold:** If drawdown exceeds -20%, an emergency strategy review is recommended.

---

*Calculation notes:*
- *Daily returns computed as PnL / previous equity*
- *Standard deviation uses sample (n-1) correction*
- *Sharpe annualized using √252 factor*
- *Starting equity estimated from: wallet + |cumulative realized PnL| = 10,000*
- *30-day window shifted — worst days (Apr 15-19) rolled out since yesterday*
- *Equity for 30-day return calculation estimated using available PnL data points*

*Generated: 2026-05-21 10:03 UTC*
*Performance Analyst*
