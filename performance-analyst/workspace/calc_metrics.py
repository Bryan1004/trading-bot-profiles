#!/usr/bin/env python3
"""Compute advanced metrics for performance report."""
import statistics

pnls = {
    '2026-04-19': -87.53,
    '2026-04-21': -225.46,
    '2026-04-22': 187.86,
    '2026-04-23': -154.38,
    '2026-04-27': -86.08,
    '2026-05-07': -42.66,
    '2026-05-10': 39.75,
    '2026-05-11': 21.80,
    '2026-05-12': -213.24,
    '2026-05-15': -98.14,
    '2026-05-17': 203.18,
    '2026-05-22': 74.48,
}

values = list(pnls.values())
n = len(values)
mean = sum(values) / n
stdev = statistics.stdev(values)

# Sharpe ratio (daily, assuming risk-free rate = 0)
daily_sharpe = mean / stdev
# Annualized (252 trading days)
annual_sharpe = daily_sharpe * (252 ** 0.5)

print(f"=== Advanced Metrics ===")
print(f"Trading days: {n}")
print(f"Mean daily PnL: {mean:.2f}")
print(f"Std Dev daily PnL: {stdev:.2f}")
print(f"Daily Sharpe (0% RF): {daily_sharpe:.4f}")
print(f"Annualized Sharpe: {annual_sharpe:.4f}")
print(f"Total gross profit: {sum(v for v in values if v > 0):.2f}")
print(f"Total gross loss: {sum(v for v in values if v < 0):.2f}")
print(f"Profit Factor: {sum(v for v in values if v > 0) / abs(sum(v for v in values if v < 0)):.4f}")
print(f"Max daily win: {max(values):.2f}")
print(f"Max daily loss: {min(values):.2f}")
print(f"Win days: {sum(1 for v in values if v > 0)}")
print(f"Loss days: {sum(1 for v in values if v < 0)}")
print(f"Daily win rate: {sum(1 for v in values if v > 0)/n*100:.1f}%")

# Recent vs old comparison
recent = [203.18, 74.48]
old = [v for k, v in pnls.items() if k not in ['2026-05-17', '2026-05-22']]
print(f"\n=== Recent vs Historical ===")
print(f"Recent 2 days (May 17, 22): sum={sum(recent):.2f}, avg={statistics.mean(recent):.2f}")
print(f"Prior 10 days: sum={sum(old):.2f}, avg={statistics.mean(old):.2f}")
print(f"Recent avg / Prior avg: {statistics.mean(recent)/abs(statistics.mean(old)):.2f}x (improvement factor)")

# Drawdown metrics
peak = 0
max_dd = 0
running = 0
for v in values:
    running += v
    peak = max(peak, running)
    dd = peak - running
    max_dd = max(max_dd, dd)
print(f"\n=== Drawdown ===")
print(f"Peak cumulative: {peak:.2f}")
print(f"Max drawdown from peak: {max_dd:.2f}")

# Current position metrics
entry = 76957.4
mark = 75472
size = 0.107
unrealized = (entry - mark) * size
print(f"\n=== Current Position ===")
print(f"Unrealized PnL: {unrealized:.2f}")
print(f"Position value (notional): {mark * size:.2f}")
print(f"Leverage (effective): {mark * size / 8456.39:.2f}x")
print(f"Price decline from entry: {(entry - mark)/entry*100:.2f}%")
