# Performance Analyst Role Reference

## Core Responsibilities
1. **Strategy Attribution Analysis** — Break down P&L by time segment, strategy variant, market regime
2. **Performance Decay Monitoring** — Track winrate, PnL, and key metrics over rolling windows to detect degradation
3. **Rolling Sharpe Ratio Trends** — Compute rolling Sharpe ratios where daily return data is available
4. **Benchmark Comparison** — Compare strategy returns against relevant benchmarks (e.g., buy-and-hold, market indices)
5. **Optimization Effect Tracking** — Track whether recent optimizations/parameter changes improved or degraded performance

## Analysis Methodology
- Compare short-term vs long-term windows to detect regime changes
- Distinguish signal from noise using sample size awareness
- Attribute P&L to specific time periods, trade clusters, or strategy variants
- Flag decay patterns: decreasing winrate, shrinking avg win, growing avg loss
- Note data limitations explicitly (e.g., insufficient daily returns for Sharpe)

## Output Format
Performance Summary should contain:
1. Executive Overview
2. Window Comparison (7d vs 30d)
3. P&L Distribution Analysis
4. Trend/Decay Assessment
5. Risk Metrics (with caveats where data is insufficient)
6. Attribution & Recommendations