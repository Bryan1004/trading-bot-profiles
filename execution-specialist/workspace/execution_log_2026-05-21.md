========================================================================
  EXECUTION WORKSPACE — Raw Data & Intermediate Calculations
  Date: 2026-05-21 | Bybit DEMO
  Execution Specialist: Pre-processing Log
========================================================================

--- RAW DATA INGESTED ---

Account Equity: 8082.55542707 USDT

Active Position:
  BTCUSDT | SHORT | 0.159 BTC | Entry: 76957.4 | Mark: 77823.2
  Unrealized: -137.66 USDT | Leverage: 10x | Stop Loss: 78221.2

Closed Trades (7-day history):
  05-15: 0W/2L = -98.14 USDT
  05-17: 4W/0L = +203.18 USDT
  7d Total: +105.04 USDT | 6 trades | 66.7% win rate

--- INTERPRETATION NOTES ---
Direction column = closing trade direction (Sell=sell-to-close/long, Buy=buy-to-close/short)
入场 = position entry price, 出场 = position exit price
Type = order type used to CLOSE the position

--- PnL VERIFICATION ---
Trade 1: Long 0.05 → Sell Market close @ 78848.9
  Raw PnL = (78848.9-80456.2)*0.05 = -80.365 | w/fees: -84.75 ✓
Trade 2: Long 0.05 → Sell Market close @ 79134.3
  Raw PnL = (79134.3-79316.4)*0.05 = -9.105 | w/fees: -13.39 ✓
Trade 3: Short 0.025 → Buy Limit close @ 77544.1
  Raw PnL = (78699.8947-77544.1)*0.025 = +28.895 | w/fees: +27.50 ✓
Trade 4: Short 0.077 → Buy Market close @ 77457.2
  Raw PnL = (78699.8947-77457.2)*0.077 = +95.692 | w/fees: +89.32 ✓
Trade 5: Short 0.025 → Buy Limit close @ 77146.7
  Raw PnL = (78699.8947-77146.7)*0.025 = +38.829 | w/fees: +37.44 ✓
Trade 6: Short 0.025 → Buy Limit close @ 76687.8
  Raw PnL = (78699.8947-76687.8)*0.025 = +50.302 | w/fees: +48.92 ✓

--- FEE ESTIMATES (per trade) ---
Trade 1: Entry Taker(0.06%)=2.414, Exit Taker(0.06%)=2.365 → Total ~4.779
Trade 2: Entry Taker=2.379, Exit Taker=2.374 → Total ~4.753
Trade 3: Entry Taker=1.180, Exit Maker(0.01%)=0.194 → Total ~1.374
Trade 4: Entry Taker=3.636, Exit Taker=3.579 → Total ~7.215
Trade 5: Entry Taker=1.180, Exit Maker=0.193 → Total ~1.373
Trade 6: Entry Taker=1.180, Exit Maker=0.192 → Total ~1.372

Total estimated fees: ~20.87 USDT

--- NOTIONAL VOLUMES ---
Entry total:  19950.02 USDT
Exit total:   19647.84 USDT
Grand total:  39597.86 USDT

--- SLIPPAGE ANALYSIS PREP ---
Market closes (Trades 1,2,4):
  Trade 1: Sell Mkt 0.05 BTC @ 78848.9 — est. slippage 0.015-0.03%
  Trade 2: Sell Mkt 0.05 BTC @ 79134.3 — est. slippage 0.015-0.03%
  Trade 4: Buy Mkt  0.077 BTC @ 77457.2 — est. slippage 0.02-0.04%

Limit closes (Trades 3,5,6): Zero slippage by design

--- ACTIVE POSITION RISK ---
Short 0.159 BTC @ 76957.4 | Mark: 77823.2
  Distance to SL (78221.2): (78221.2 - 77823.2)/77823.2 = 0.51%
  Distance to entry: (77823.2-76957.4)/76957.4 = 1.12%
  Loss if stopped: (76957.4-78221.2)*0.159 = -200.94 USDT
  Current unrealized: -137.66 USDT
  Cost to close (taker): 77823.2*0.159*0.0006 = 7.42 USDT

--- EXCHANGE CONNECTIVITY ---
Bybit DEMO: ✅ Operational
Last trade executed: 2026-05-17 (all 6 trades successful)
No API errors reported.
No rate limit hits indicated.
Active position live-updating (mark price changes reflect streaming data).
========================================================================
END OF WORKSPACE LOG
========================================================================
