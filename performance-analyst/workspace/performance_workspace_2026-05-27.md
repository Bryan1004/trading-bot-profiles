# Performance Analyst — Workspace State
## Date: 2026-05-27
## Environment: Bybit DEMO (Paper Trading)

### Raw Data Ingested
| Field | Value |
|-------|-------|
| Account Equity | 8,500.07 USDT |
| Open Positions | None |
| Open PnL | 0 |
| 30d Trade Count | 16 |
| 30d PnL | -50.88 USDT |
| 30d Winrate | 62.5% |
| Cumulative Realized PnL | -1,499.93 USDT |
| Best Win (visible subset) | +204.41 (May 23) |
| Worst Loss (visible subset) | -213.24 (May 12) |
| Last Trade Date | 2026-05-23 (+204.41) |

### Market Conditions (All 4 Symbols Bearish)
- BTC: EMA20=76,508 < EMA55=77,037
- ETH: Bearish (EMA20 < EMA55)
- SOL: Bearish (EMA20 < EMA55)
- XRP: Bearish (EMA20 < EMA55)

### Historical Benchmark (strategy_history.json)
- Best params Sharpe: 1.15
- Best params Winrate: 52.8%

### Recent Trade Sequence (visible subset from 30d)
| Date | PnL | Type |
|------|-----|------|
| May 10 | +39.75 | Win |
| May 11 | +21.80 | Win |
| May 12 | -213.24 | Loss (worst) |
| May 15 | -98.14 | Loss |
| May 17 | +203.18 | Win (best at time) |
| May 22 | +74.48 | Win |
| May 23 | +204.41 | Win (best) |

### Derived Calculations
- 7-day window (May 20–27): 0 trades, 0 PnL (no trades since May 23)
- 30-day window: 16 trades, -50.88 USDT, 62.5% winrate
- Visible win subset: 5 wins, sum = +543.62
- Visible loss subset: 2 losses, sum = -311.38
- Visible net: +232.24
- Remaining 9 trades (estimated): -283.12 net
- Hidden trades (9 trades, ~5 wins, ~4 losses): net -283.12
- Avg win (visible): 108.72 USDT
- Avg loss (visible): 155.69 USDT
- Payoff ratio (visible): 0.70
- Winrate vs historical: 62.5% > 52.8% (current outperforming historical baseline)

### Comparison vs Yesterday (2026-05-26)
| Metric | May 26 | May 27 | Delta |
|--------|--------|--------|-------|
| 30d PnL | -135.41 | -50.88 | +84.53 |
| 30d Trade Count | 19 | 16 | -3 |
| 30d Winrate | 63.2% | 62.5% | -0.7 pp |
| Cumulative PnL | -1,499.93 | -1,499.93 | 0 |
| 7d PnL (May 20-27) | +46.94 (1 trade) | 0.00 (0 trades) | -46.94 |

### Analysis Notes
1. **Window shift effect**: 3 losing trades dropped off the 30d rolling window since yesterday, improving PnL by +84.53 without any new activity.
2. **No trading activity for 4 days** (since May 23). The strategy may be idle due to bearish conditions.
3. **No open positions** — clean slate.
4. **The strategy appears to be a short-biased strategy** that profited from the bearish market in May (May 17, 22, 23 wins during broad market downtrend).
5. **Cannot verify Sharpe** — insufficient daily return data points (only trade-level PnL, no time series of daily returns).
