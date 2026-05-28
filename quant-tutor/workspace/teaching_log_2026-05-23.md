# 量化概念教学日志 — 2026-05-23

## 今日讲解概念

### 1. 归因分析 (Attribution Analysis)
- **难度：** intermediate
- **关联报告章节：** 绩效日报 (Performance Daily)
- **使用的数据点：**
  - 7日4笔交易全部盈利 +160.84 USDT，胜率100%
  - BTC 30日跌幅约 11-16%
  - 开仓均价 76,957.4，标记价格 75,472
  - 100% BTCUSDT 集中度
  - 零滑点 + 手续费 ~5.31 USDT
- **讲解要点：** 拆解收益来源——方向归因、择时归因、交易成本归因、品种集中度风险
- **一句话总结：** 归因分析就是"算账"——搞清楚每一分钱到底是怎么赚来的（或者亏掉的）

### 2. 交易成本分析 (TCA — Transaction Cost Analysis)
- **难度：** intermediate
- **关联报告章节：** 执行日报 (Execution Daily)
- **使用的数据点：**
  - 累计手续费约 5.31 USDT，占成交量 0.037%
  - 滑点 0.00%（零滑点）
  - 全部4笔限价单平仓
  - 持仓集中度 97.4%（影响未来潜在滑点）
- **讲解要点：** 手续费、滑点、市场冲击成本的定义，以及它们如何影响实际收益
- **一句话总结：** TCA 就是检查"被交易所和滑点薅走了多少羊毛"

### 3. 在险价值 (VaR — Value at Risk)
- **难度：** intermediate
- **关联报告章节：** 风控日报 (Risk Daily)
- **使用的数据点：**
  - 止损价 78,221.2 USDT，最大亏损约 135 USDT（占权益 1.60%）
  - 当前权益 8,456.39 USDT
  - 杠杆 0.97x
  - 持仓集中度 97.4%
- **讲解要点：** VaR 概念、止损与 VaR 的关系、极端行情下 VaR 的局限性
- **一句话总结：** VaR 就是提前告诉你"明天最坏能亏多少"

## 状态
- ✅ 3 concepts explained and inserted into daily report
- ✅ Concepts inserted BEFORE "综合评估" section
- ✅ All examples use real today's data from the report
- ✅ No overlap with previously explained concepts (see concepts_explained.json history)
