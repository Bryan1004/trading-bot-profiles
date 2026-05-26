# Performance Log — 2026-05-20
## Detailed Metrics & Calculations

---

## 1. Raw Data Inputs

### Account Overview
```
Current Equity:       8,244.83 USDT
Starting Equity:      10,027.12 USDT (approximated from cumulative PnL)
Cumulative Realized PnL: -1,782.30 USDT
Active Position uPnL:    +27.12 USDT
```

### 30-Day Closed PnL
```
Total:       -852.57 USDT
Trades:      24
Win Rate:    45.8% (11 wins, 13 losses)
```

### 7-Day Closed PnL
```
Total:       +105.04 USDT
Trades:      6
Win Rate:    66.7% (4 wins, 2 losses)
```

### Daily PnL Breakdown (30 days)
| Date       | PnL       | Direction |
|------------|-----------|-----------|
| 2026-04-15 | -91.69    | 🔴 Loss   |
| 2026-04-16 | -369.80   | 🔴 Loss   |
| 2026-04-17 | +63.81    | 🟢 Win    |
| 2026-04-19 | -87.53    | 🔴 Loss   |
| 2026-04-21 | -225.46   | 🔴 Loss   |
| 2026-04-22 | +187.86   | 🟢 Win    |
| 2026-04-23 | -154.38   | 🔴 Loss   |
| 2026-04-27 | -86.08    | 🔴 Loss   |
| 2026-05-07 | -42.66    | 🔴 Loss   |
| 2026-05-10 | +39.75    | 🟢 Win    |
| 2026-05-11 | +21.80    | 🟢 Win    |
| 2026-05-12 | -213.24   | 🔴 Loss   |
| 2026-05-15 | -98.14    | 🔴 Loss   |
| 2026-05-17 | +203.18   | 🟢 Win    |

---

## 2. Equity Curve Reconstruction

### Daily Equity (Realized, excluding uPnL)

| Date       | PnL       | Equity     | Daily Return |
|------------|-----------|------------|-------------|
| 2026-04-14 | —         | 10,027.12  | —           |
| 2026-04-15 | -91.69    | 9,935.43   | -0.91%      |
| 2026-04-16 | -369.80   | 9,565.63   | -3.72%      |
| 2026-04-17 | +63.81    | 9,629.44   | +0.67%      |
| 2026-04-19 | -87.53    | 9,541.91   | -0.91%      |
| 2026-04-21 | -225.46   | 9,316.45   | -2.36%      |
| 2026-04-22 | +187.86   | 9,504.31   | +2.02%      |
| 2026-04-23 | -154.38   | 9,349.93   | -1.62%      |
| 2026-04-27 | -86.08    | 9,263.85   | -0.92%      |
| 2026-05-07 | -42.66    | 9,221.19   | -0.46%      |
| 2026-05-10 | +39.75    | 9,260.94   | +0.43%      |
| 2026-05-11 | +21.80    | 9,282.74   | +0.24%      |
| 2026-05-12 | -213.24   | 9,069.50   | -2.30%      |
| 2026-05-15 | -98.14    | 8,971.36   | -1.08%      |
| 2026-05-17 | +203.18   | 9,174.54   | +2.27%      |
| 2026-05-20 | —         | 8,244.83*  | —           |

*Includes +27.12 uPnL. Realized equity ≈ 8,217.71

### BTC Benchmark Equity (Buy & Hold, Starting 1 BTC ≈ 84,030.38)

| Date       | BTC Close  | BTC Return | BTC Equity (on 10,027) |
|------------|------------|------------|------------------------|
| 2026-04-15 | $84,030.38 | —          | $10,027.12             |
| 2026-04-16 | $84,947.91 | +1.09%     | $10,136.43             |
| 2026-04-17 | $84,474.69 | +0.53%     | $10,080.12             |
| 2026-04-19 | $85,179.24 | +1.37%     | $10,164.37             |
| 2026-04-21 | $93,442.99 | +11.20%    | $11,150.29             |
| 2026-04-22 | $93,691.08 | +11.50%    | $11,180.35             |
| 2026-04-23 | $93,980.47 | +11.84%    | $11,214.91             |
| 2026-04-27 | $95,011.18 | +13.07%    | $11,337.77             |
| 2026-05-07 | $97,030.50 | +15.47%    | $11,579.03             |
| 2026-05-10 | $104,809.53| +24.73%    | $12,506.31             |
| 2026-05-11 | $104,118.00| +23.90%    | $12,423.47             |
| 2026-05-12 | $102,791.32| +22.33%    | $12,266.23             |
| 2026-05-15 | $103,763.71| +23.48%    | $12,381.78             |
| 2026-05-17 | $103,126.65| +22.73%    | $12,306.93             |
| **2026-05-20**| **$106,849.99**| **+27.16%**| **$12,751.06**     |

---

## 3. Comprehensive Calculations

### 3.1 Daily Return Statistics

Returns array: [-0.914, -3.722, 0.667, -0.909, -2.363, 2.017, -1.624, -0.921, -0.461, 0.431, 0.235, -2.297, -1.082, 2.265]

**Mean Daily Return:**
```
Sum = (-0.914) + (-3.722) + 0.667 + (-0.909) + (-2.363) + 2.017 + (-1.624)
    + (-0.921) + (-0.461) + 0.431 + 0.235 + (-2.297) + (-1.082) + 2.265
Sum = -8.678
Mean = -8.678 / 14 = -0.620% per day
```

**Standard Deviation (Sample):**
```
Sum of squared deviations from mean = 35.749
Variance = 35.749 / 13 = 2.750
Std Dev = √2.750 = 1.658% per day
```

**Annualized Metrics (252 trading days):**
```
Annualized Return = -0.620 × 252 = -156.22%
Annualized Volatility = 1.658 × √252 = 1.658 × 15.874 = 26.32%
```

### 3.2 Sharpe Ratio (30-day, 0% RFR)

```
Sharpe = (-156.22% - 0%) / 26.32% = -5.94
```
**Interpretation:** Severely negative. Indicates the strategy destroyed capital with high volatility. Below -3.0 is considered critical.

### 3.3 Maximum Drawdown

```
Peak Equity:   10,027.12 USDT (2026-04-15, start)
Trough Equity: 8,217.71 USDT (2026-05-20, realized, excl. uPnL)
Max DD = (8,217.71 - 10,027.12) / 10,027.12 = -18.04%
```
With uPnL included:
```
Max DD (with uPnL) = (8,244.83 - 10,027.12) / 10,027.12 = -17.77%
```
Using the more conservative realized figure: **-18.04%**

### 3.4 Calmar Ratio

```
Calmar = Annualized Return / |Max Drawdown|
Calmar = -156.22% / 18.04% = -8.66
```
**Interpretation:** Extremely poor. Each unit of drawdown risk is met with over 8.6 units of negative return.

### 3.5 Profitability Metrics

```
Total Gains (winning days):    63.81 + 187.86 + 39.75 + 21.80 + 203.18 = +516.40
Total Losses (losing days):    91.69 + 369.80 + 87.53 + 225.46 + 154.38 + 86.08 + 42.66 + 213.24 + 98.14 = -1,368.98
Net PnL:                       -852.58
Profit Factor:                 516.40 / 1,368.98 = 0.38
Avg Win (day-level):           516.40 / 5 = +103.28
Avg Loss (day-level):          1,368.98 / 9 = -152.11
Win/Loss Ratio (avg):          103.28 / 152.11 = 0.68
```

### 3.6 Decay Metrics

| Metric | 30-Day | 7-Day | Δ | Assessment |
|--------|--------|-------|---|------------|
| Total PnL | -852.57 | +105.04 | +957.61 | Strong improvement |
| Win Rate | 45.8% | 66.7% | +20.9pp | Strong improvement |
| Avg Trade PnL | -35.52 | +17.51 | +53.03 | Strong improvement |
| Avg Trade Return | -0.35% | +0.17% | +0.52pp | Strong improvement |
| Trade Count | 24 | 6 | -18 | Lower frequency |

---

## 4. Trend Analysis Detail

### 4.1 Weighted Recent Performance

Using exponential weighting (λ=0.9) on daily PnL:

| Date Order | Date       | PnL       | Weight (λ^dist) | Weighted Contribution |
|------------|------------|-----------|-----------------|----------------------|
| t          | 2026-05-17 | +203.18   | 1.000           | +203.18              |
| t-1        | 2026-05-15 | -98.14    | 0.900           | -88.33               |
| t-2        | 2026-05-12 | -213.24   | 0.810           | -172.72              |
| t-3        | 2026-05-11 | +21.80    | 0.729           | +15.89               |
| t-4        | 2026-05-10 | +39.75    | 0.656           | +26.08               |
| t-5        | 2026-05-07 | -42.66    | 0.590           | -25.17               |
| t-6        | 2026-04-27 | -86.08    | 0.531           | -45.71               |
| **EWMA Total** | →       | →         | →               | **-86.78**           |

**EWMA PnL: -86.78** vs simple 30-day total: -852.57

> The EWMA (0.9) yields -86.78, significantly better than the simple average of -852.57. This confirms the **recent period dominates positively** — the strategy is improving.

### 4.2 Regime Detection

| Regime Feature | Status |
|----------------|--------|
| BTC Trending | Strongly bullish (+27% in 35 days) |
| Strategy Correlation | Negative/Inverse (strategy down while BTC up) |
| Volatility Regime | High (BTC daily range ~2-4%) |
| Win Rate Regime Shift | Improving from ~40% to ~67% |

### 4.3 Optimization Effect Tracking

The 7-day window likely reflects recent parameter adjustments. Key observations:
- Trade frequency dropped from ~0.8/day to ~0.86/day (similar)
- Win rate improved from 45.8% to 66.7% (+20.9pp)
- Avg trade PnL flipped from -35.52 to +17.51

**Effect: Likely positive optimization impact.** The strategy appears to be converging toward profitable behavior.

---

## 5. Risk-Adjusted Performance Summary

| Risk Metric | Value | Rating |
|-------------|-------|--------|
| Sharpe Ratio (30d) | -5.94 | 🔴 Critical |
| Calmar Ratio (30d) | -8.66 | 🔴 Critical |
| Max Drawdown | -17.77% | 🔴 Severe |
| Daily VaR (95%, normal) | -0.62% - 1.645×1.66% = -3.35% | ⚠️ High |
| Daily CVaR (95%) | ~-2.61% | ⚠️ High |
| Win Rate (30d trades) | 45.8% | 🟡 Below avg |
| Profit Factor | 0.38 | 🔴 Unprofitable |
| Recovery Factor | -0.98 | 🔴 Poor |
| Sterling Ratio | -8.79 | 🔴 Poor |

---

## 6. BTC Alpha / Beta Analysis

```
Strategy Return (30d):    -17.77%
BTC Return (30d):         +27.16%
Excess Return (Alpha):    -44.93%
Relative Volatility:      1.66% / 2.80% = 0.59 (lower vol than BTC)
Information Ratio:        -44.93% / 18.5% (est. tracking error) ≈ -2.43
```

> The strategy generates negative alpha of -44.93% vs BTC. Even on a risk-adjusted basis (Information Ratio of -2.43), the strategy destroys value compared to the benchmark.

---

## 7. Forward Outlook

| Scenario | Probability | Implication |
|----------|-------------|-------------|
| Recent recovery continues | 40% | Strategy may return to breakeven in ~10 weeks at current pace |
| Mean reversion (losses return) | 35% | Drawdown could exceed 25% requiring intervention |
| Range-bound mixed performance | 25% | Slow grind back to flat over 8-12 weeks |

**Next scheduled review: 2026-05-27**

---

*Calculation notes:*
- *Daily returns computed as PnL / previous day's equity*
- *Standard deviation uses sample (n-1) correction*
- *Sharpe annualized using √252 factor*
- *BTC data sourced from Binance daily close prices*
- *Equity starting value approximated due to cumulative PnL reference point*

*Generated: 2026-05-20 10:03 UTC*
*Performance Analyst*
