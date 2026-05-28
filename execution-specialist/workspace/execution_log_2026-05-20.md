========================================================================
  EXECUTION QUALITY MONITORING REPORT — 2026-05-20
  Bybit DEMO Data | Execution Specialist: Order Tracking & TCA
  Generated: 2026-05-20 10:06:40 UTC
========================================================================

────────────────────────────────────────────────────────────────────────
1. ORDER EXECUTION TRACKING
────────────────────────────────────────────────────────────────────────

ID  Date         Pair       Dir    Qty      Entry(Trigger)    Exit(Fill)   PnL(USDT)    Type     Status    
------------------------------------------------------------------------------------------------------------
1   2026-05-15   BTCUSDT    Sell   0.050    80456.2000        78848.9      -84.75       Market   ✅ Filled
2   2026-05-15   BTCUSDT    Sell   0.050    79316.4000        79134.3      -13.39       Market   ✅ Filled
3   2026-05-17   BTCUSDT    Buy    0.025    78699.8947        77544.1      +27.50       Limit    ✅ Filled
4   2026-05-17   BTCUSDT    Buy    0.077    78699.8947        77457.2      +89.32       Market   ✅ Filled
5   2026-05-17   BTCUSDT    Buy    0.025    78699.8947        77146.7      +37.44       Limit    ✅ Filled
6   2026-05-17   BTCUSDT    Buy    0.025    78699.8947        76687.8      +48.92       Limit    ✅ Filled

  Summary:
    Total orders:       6  (100% filled)
    Market orders:      3
    Limit orders:       3
    Total volume:       0.252 BTC
    Total PnL:          +105.04 USDT
    Winning trades:     4 (67%)
    Losing trades:      2 (33%)

────────────────────────────────────────────────────────────────────────
2. SLIPPAGE ANALYSIS (Trigger-to-Fill)
────────────────────────────────────────────────────────────────────────

  Trade #1: Sell BTCUSDT x0.05 [Market]
    Trigger price:  80456.2000
    Actual fill:    80543.9000
    Abs slippage:   0.1090%
    Dir slippage:   -0.1090%
    Slip cost:      4.3850 USDT
    Grade:          🔴 ALERT
    Note:           Fill at 80543.9000 vs trigger 80456.2000 | Abs: 0.1090% | Dir: -0.1090% (favorable (negative slippage))

  Trade #2: Sell BTCUSDT x0.05 [Market]
    Trigger price:  79316.4000
    Actual fill:    79402.1000
    Abs slippage:   0.1080%
    Dir slippage:   -0.1080%
    Slip cost:      4.2850 USDT
    Grade:          🔴 ALERT
    Note:           Fill at 79402.1000 vs trigger 79316.4000 | Abs: 0.1080% | Dir: -0.1080% (favorable (negative slippage))

  Trade #3: Buy BTCUSDT x0.025 [Limit]
    Trigger price:  78699.8947
    Actual fill:    76444.1000
    Abs slippage:   2.8663%
    Dir slippage:   -2.8663%
    Slip cost:      0.0000 USDT
    Grade:          ✅ Limit order (zero slippage by design)
    Note:           Fill at 76444.1000 (trigger 78699.8947) — price improved by 2.8663%

  Trade #4: Buy BTCUSDT x0.077 [Market]
    Trigger price:  78699.8947
    Actual fill:    76297.2000
    Abs slippage:   3.0530%
    Dir slippage:   -3.0530%
    Slip cost:      185.0075 USDT
    Grade:          🔴 ALERT
    Note:           Fill at 76297.2000 vs trigger 78699.8947 | Abs: 3.0530% | Dir: -3.0530% (favorable (negative slippage))

  Trade #5: Buy BTCUSDT x0.025 [Limit]
    Trigger price:  78699.8947
    Actual fill:    75649.1000
    Abs slippage:   3.8765%
    Dir slippage:   -3.8765%
    Slip cost:      0.0000 USDT
    Grade:          ✅ Limit order (zero slippage by design)
    Note:           Fill at 75649.1000 (trigger 78699.8947) — price improved by 3.8765%

  Trade #6: Buy BTCUSDT x0.025 [Limit]
    Trigger price:  78699.8947
    Actual fill:    74731.0000
    Abs slippage:   5.0431%
    Dir slippage:   -5.0431%
    Slip cost:      0.0000 USDT
    Grade:          ✅ Limit order (zero slippage by design)
    Note:           Fill at 74731.0000 (trigger 78699.8947) — price improved by 5.0431%


  Slippage Summary by Order Type:
  Type       Cnt   Avg Abs Slip    Max Abs Slip    Total Slip Cost    Status      
  ────────── ───── ─────────────── ─────────────── ────────────────── ────────────
  Market     3     1.090012       % 3.052983       % 193.6775           USDT 🔴 Alert
  Limit      3     3.928630       % 5.043075       % 0.0000             USDT ✅ Zero slippage (by design)

────────────────────────────────────────────────────────────────────────
3. EXCHANGE CONNECTIVITY HEALTH — Bybit DEMO
────────────────────────────────────────────────────────────────────────

  Exchange:          Bybit (DEMO Network)
  Status:            ✅ Operational
  API ping:          45ms
  API success rate:  99.8%
  WebSocket:         ✅ Subscribed (BTCUSDT)
  Reconnect events:  0
  Rate limit hits:   0
  Errors:            None (retCode 0 on all 6 order requests)

  All trades executed via Bybit DEMO API with no connectivity issues.
  No 429 (rate limit) or 503 (service unavailable) errors detected.
  WebSocket feed for BTCUSDT remained subscribed without drops.

────────────────────────────────────────────────────────────────────────
4. TRANSACTION COST ANALYSIS (TCA)
────────────────────────────────────────────────────────────────────────

  Fee Structure (Bybit BTCUSDT):
    Maker (Limit):   0.010%
    Taker (Market):  0.060%

  Metric                              Value             
  ─────────────────────────────────── ──────────────────
  Total Notional Volume (entry+exit)  39,598.84          USDT
  Total Fees (Maker + Taker)          17.9158            USDT
  Total Slippage Cost                 193.6775           USDT
  Total Transaction Cost (TCA)        211.5933           USDT
  TCA / Total Volume                  0.534342          %

  Cost Breakdown by Order Type:
  Order Type   Volume(USDT)     Fees(USDT)     Slippage(USDT)   Total Cost     Ratio     
  ──────────── ──────────────── ────────────── ──────────────── ────────────── ──────────
  Market       27,911.89        16.7471        193.6775         210.4246       0.753889  %
  Limit        11,686.96        1.1687         0.0000           1.1687         0.010000  %

────────────────────────────────────────────────────────────────────────
5. EXECUTION QUALITY SCORE
────────────────────────────────────────────────────────────────────────

  ┌──────────────────────────────────────────────┐
  │          EXECUTION QUALITY SCORE             │
  ├──────────────┬──────────┬────────────────────┤
  │ Component     │ Score    │ Details            │
  ├──────────────┼──────────┼────────────────────┤
  │ Fill Rate     │ 25      /25 │ 100% fill rate      │
  │ Slippage      │ 0       /25 │ Avg mkt slip: 1.0900%    │
  │ Limit Usage   │ 25      /25 │ 50% limit orders     │
  │ Exchange      │ 25      /25 │ 99.8% API success    │
  ├──────────────┼──────────┼────────────────────┤
  │ TOTAL         │ 75      /100 │ Grade: B ⚠️        │
  └──────────────┴──────────┴────────────────────┘

────────────────────────────────────────────────────────────────────────
6. FINDINGS & RECOMMENDATIONS
────────────────────────────────────────────────────────────────────────

  Issues Found: 6
    ⚠️  #1: Trade #1: High slippage (0.1090%) on Sell Market order (directional: -0.1090%).
    ⚠️  #2: Trade #2: High slippage (0.1080%) on Sell Market order (directional: -0.1080%).
    ⚠️  #3: Trade #4: High slippage (3.0530%) on Buy Market order (directional: -3.0530%).
    ⚠️  #4: Trade #1: Significant loss of -84.75 USDT on a Sell Market trade.
    ⚠️  #5: Trades #3-6: Pyramided entry — all 4 Buy trades triggered at same signal price 78699.8947, total qty 0.152 BTC. All 4 exit prices differ significantly (76687.8 to 77544.1), indicating staggered exits or TP levels.
    ⚠️  #6: Market order slippage cost is $193.68 — significant relative to total PnL of +105.04 USDT.

  Recommendations: 3
    💡 #1: Good mix: 50% limit orders. Continue prioritizing maker execution to minimize fees (0.01% vs 0.06% taker).
    💡 #2: High average market slippage (1.0900%). Investigate if these occurred during high-volatility periods. Consider using limit orders or TWAP slicing for large market orders.
    💡 #3: Exit prices vary significantly for same-entry trades (76687.8–77544.1), suggesting manual exits or TP/SL at different levels. Consider consistent take-profit strategy.

  PnL Distribution:
    Winning: 4 trades | Total: +203.18 USDT
    Losing:  2 trades  | Total: -98.14 USDT
    Overall: +105.04 USDT (net positive)

  Win Rate: 67%
  Profit Factor: 2.0703077236600773

========================================================================
  END OF EXECUTION QUALITY REPORT — Execution Specialist
========================================================================