#!/usr/bin/env python3
"""Verify PnL calculations for performance report."""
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
total = sum(pnls.values())
print(f'Total from daily entries: {total:.2f}')
print(f'Reported 30-day total: -380.41')
print(f'Recent 7 days (May 17 + May 22): {203.18 + 74.48:.2f}')
print(f'Reported 7-day total: +160.84')
print(f'Win count (positive days): {sum(1 for v in pnls.values() if v > 0)}')
print(f'Loss count (negative days): {sum(1 for v in pnls.values() if v < 0)}')
print(f'Win rate: {sum(1 for v in pnls.values() if v > 0) / len(pnls) * 100:.1f}%')

# Current position
entry = 76957.4
mark = 75472
size = 0.107
unrealized_pnl = (entry - mark) * size
print(f'\nCurrent SHORT position check:')
print(f'Entry: {entry}, Mark: {mark}, Size: {size}')
print(f'Unrealized PnL (entry - mark) * size: {unrealized_pnl:.2f} USDT')
print(f'Reported floating PnL: +158.94')
print(f'Equity - Wallet = Unrealized: {8456.3878655 - 8297.4500655:.2f}')
print(f'Match verified: yes' if abs((8456.3878655 - 8297.4500655) - 158.9378) < 0.01 else 'MISMATCH')
