# Trading Bot Panel — 全面优化方案

> 5 个阶段：UI移动端优化 → 量化策略优化 → 回测参数寻优 → QA测试 → TG PDF报告

## 总体架构

```mermaid
flowchart TD
    A[Now: 硬编码重复指标] --> B[Phase 1: 共享库]
    B --> C[Phase 2: UI优化]
    C --> D[Phase 3: 量化策略+参数寻优]
    D --> E[Phase 4: QA测试]
    E --> F[Phase 5: TG PDF报告]
```

## Phase 1: 代码去重基础 (Foundation)

### 1.1 创建 `src/lib/indicators.ts`
提取 3 处重复的 `computeEMA`, `computeRSI`, `computeMACD` 到共享模块：
- `page.tsx` (前端)
- `monitor/route.ts` (后端)
- `execute/route.ts` (后端)
- `backtest/page.tsx` (回测)

### 1.2 前端 K 线走统一模块
删除 `page.tsx` 和 `backtest/page.tsx` 里的 `fetchExchangeKlines` 和 `fetchBacktestKlines`，改用 `src/lib/klines.ts`

## Phase 2: UI移动端优化

### 2.1 Sidebar移动端底部导航
- 已有 CSS media query 但功能需要完善
- 手机端改为底部 Tab Bar（6项），压缩布局
- 修复 collapse toggle 在移动端的行为

### 2.2 主页 Dashboard 重构
- 信号面板 → 更简洁的手机卡片
- 余额面板 → 横向滚动改为垂直堆叠
- 时间框架选择器 → 触摸友好大按钮
- K 线图 → 合理默认高度

### 2.3 设置页表单优化
- 密码/Token 输入 → iOS Safari 兼容
- 保存按钮固定到底部

### 2.4 持仓/回测页面
- 数据表支持横向触摸滚动
- 统计卡片 4 列 → 2 列 → 1 列
- 回测参数面板 → 可折叠移动端

### 2.5 全局 UI 改进
- 添加 viewport meta
- 触摸事件优化（300ms tap delay）
- 添加加载骨架屏
- Chrome 插件级别的数字格式化

## Phase 3: 量化策略 + 参数寻优

### 3.1 Strategy Engine (src/lib/strategy/)
- `indicators.ts` — 共享指标计算（从Phase 1扩展）
- `backtest.ts` — 回测引擎（从backtest/page.tsx提取）
- `optimizer.ts` — 参数优化器（网格搜索、遗传算法）
- `strategy.ts` — 策略定义接口

关键策略改进：
- 添加多时间框架确认
- 添加成交量确认
- 添加波动率过滤器（ATR比例化）
- 优化MACD交叉信号延迟/提前

### 3.2 参数优化页面 (`/optimize`)
- 参数范围配置UI（滑动条、步进）
- 优化指标选择器（Sharpe、Calmar、Profit Factor）
- 优化结果热力图 / 折线图
- 最优参数一键应用到设置

### 3.3 API端 `/api/optimize`
- 接收参数网格配置
- 服务器端执行批量回测
- 返回优化结果

## Phase 4: QA 测试

### 4.1 API 测试 (`tests/api/`)
- balance API 响应格式测试
- monitor API 策略逻辑测试
- execute API 下单模拟测试
- settings API 读写测试
- trades/positions API 测试

### 4.2 前端 E2E 测试
- 页面渲染不报错
- 路由跳转正常
- 移动端布局无崩坏

### 4.3 pre-push hook
- 检测代码格式
- 运行指定测试
- 拒绝违规提交

## Phase 5: TG PDF 报告

### 5.1 PDF 报告生成
- 使用 `puppeteer` 或 `html2canvas` 生成报告
- 报告内容：当前持仓、最新回测结果、策略状态、余额快照
- 报告模板设计

### 5.2 Git Post-Push Hook
- 每次 push 后自动触发
- 生成 PDF → 发送到 TG 群

### 5.3 Cron 定时报告（可选）
- 每日/每周自动发送 report 到 TG
