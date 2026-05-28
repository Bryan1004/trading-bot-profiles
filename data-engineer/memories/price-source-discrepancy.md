# 数据源一致性问题记录 — 2026-05-19

## 问题
TG 消息的「入场价」使用的是 K线收盘价（触发价），而日志页面显示的是 Bybit 实际成交价。两者因滑点存在微小差异。

## 根因
`src/app/api/execute/route.ts` 中 TG 通知直用了 K线 `price` 参数（来自 monitor 传入），而非下单后 Bybit 返回的 `orderRes.result.avgPrice`（实际成交均价）。

## 修复
新增 `actualFillPrice = parseFloat(orderRes.result?.avgPrice) || price`，所有 TG 展示、入场快照、Exit Card 的 exitPrice 均改用此值。

## 后续 Data Engineer 检查项
- ✅ 下单响应的 `avgPrice` 与 K线 `close` 的滑点偏差是否在合理范围？
- ✅ TG/通知系统的价格来源是否指向交易所实际成交价而非中间价/收盘价？
- ✅ 回测与实盘使用的同一条价格链路？
