## 📊 量化交易团队 · 角色谱系与工作流

> 节奏解耦架构 | 每日监控 vs 双周优化 | Bybit DEMO · 12:00 CST
> 生成日期: 2026-05-28 | 版本: v2.0

---

## 🏛️ 11 个团队角色总览

### 核心成员（按 Pipeline 顺序）

| # | 角色 | 缩写 | 职责 | 所属阶段 |
|---|------|------|------|----------|
| 1 | **Data Engineer**（数据工程师） | DE | K线完整度/新鲜度/跨币种一致性/来源标注检查 | 0 — 数据质检 |
| 2 | **Quant Researcher**（策略研究员） | QR | 策略研究 → 编写 SDD（策略定义文档） | 1 — 策略研发 |
| 3 | **Backtesting Specialist**（回测专家） | BS | SDD → 回测验证 + 参数寻优 + 样本外测试 | 2 — 回测验证 |
| 4 | **Risk Manager**（风控经理） | RM | 浮亏/杠杆/熔断/RSI背离/总回撤监控 | 3a — 风控评估 |
| 5 | **Execution Specialist**（交易执行分析） | ES | 滑点分析/订单延迟/交易所健康度/系统暂停监控 | 3b — 执行分析 |
| 6 | **Performance Analyst**（绩效分析师） | PA | 归因分析/夏普比/策略衰减/连败模式/恢复确认 | 3c — 绩效分析 |
| 7 | **Frontend UI Architect**（前端架构师） | UI | 仪表盘/数据可视化界面（按需） | 4a — UI开发 |
| 8 | **QA/UX Tester**（质量测试） | QA | 功能性+UX测试/信号不一致排查（按需） | 4b — 质量验证 |
| 9 | **DevOps / Report Specialist**（报告专员） | DO | 汇总所有分析 → daily_report.md + DOCX 生成 | 5 — 报告输出 |
| 10 | **Quant Tutor**（量化导师） | QT | 中文概念讲解/每天轮换不同术语/记录到追踪文件 | 6 — 教学赋能 |
| 11 | **System/Product Architect**（架构师） | SA | 最终审阅/压力评级/优化触发决策/Paper Trading判断 | 7 — 最终决策 |

### 辅助文档

| 文档 | 用途 |
|------|------|
| `sdd-template.md` | 策略定义文档模板（Quant Researcher 使用） |
| `concepts_explained.json` | 已讲解概念追踪（Quant Tutor 使用） |
| `corrections.json` | 历史分析错误标注（所有角色） |
| `strategy_history.json` | 累计绩效追踪（DevOps 使用） |
| `gen_docx_report.py` | DOCX 报告生成脚本（DevOps 使用） |
| `bybit_data_fetcher.py` | Bybit 数据注入脚本（cron job 前置脚本） |

---

## 🌊 完整工作流

### 数据源

```
┌─────────────────────────────────────────────────────────────┐
│         Bybit DEMO 数据注入 (bybit_data_fetcher.py)          │
│          脚本 → 快照 → cron job subagent context             │
└─────────────────────────────────────────┬───────────────────┘
                                          │
                                          ▼
```

### 模式 A：每日监控（除 1 日/15 日外的每一天）

每天 12:00 CST 自动执行，总耗时 ~3-5 分钟。

```
┌─ Phase 0 ───────────────────────────────────────────────┐
│  Data Engineer（数据工程师）【串行先行】                     │
│  K线完整度 / 新鲜度 / 跨币种一致性 / 来源标注 / 账户算术     │
└────────────────────┬─────────────────────────────────────┘
                     │
                     ▼
┌─ Phase 1a ──────┐ ┌─ Phase 1b ───────┐ ┌─ Phase 1c ────────┐
│  Risk Manager    │ │ Execution Spec   │ │ Performance Anal  │
│  【并行】         │ │ 【并行】          │ │ 【并行】            │
│  • 浮亏/杠杆监控  │ │ • 滑点分析       │ │ • 归因分析          │
│  • 熔断检测       │ │ • 订单延迟       │ │ • 夏普比           │
│  • RSI背离警报    │ │ • 交易所健康度   │ │ • 策略衰减         │
│  • 总回撤追踪     │ │ • 交易频率统计   │ │ • 连败模式         │
└────────┬─────────┘ └────────┬─────────┘ └────────┬─────────┘
         │                    │                     │
         └────────┬───────────┴──────────┬──────────┘
                  │                      │
                  ▼                      ▼
┌─ Phase 2 ───────────────────────────────────────────────┐
│  DevOps / Report Specialist（汇总报告）【串行】               │
│  汇总 4 份摘要 → daily_report.md + Daily_Report.docx      │
└────────────────────┬─────────────────────────────────────┘
                     │
                     ▼
┌─ Phase 3 ───────────────────────────────────────────────┐
│  Quant Tutor（量化导师）【串行】                             │
│  追加中文概念讲解（每天轮换不同术语）                          │
│  → 更新 concepts_explained.json                           │
└────────────────────┬─────────────────────────────────────┘
                     │
                     ▼
┌─ Phase 4 ───────────────────────────────────────────────┐
│  System Architect（架构师审阅）【串行】                       │
│  策略审阅 / 压力评级 / 是否触发优化模式                       │
└────────────────────┬─────────────────────────────────────┘
                     │
                     ▼
┌─ Phase 4.5 ────────────────────────────────────────────┐
│  DOCX 再生成 + MEDIA 输送                                │
│  重新运行 gen_docx_report.py                            │
│  → 输出最后一行: MEDIA:/path/to/daily-report.docx       │
└────────────────────┬─────────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────────┐
│              📤 Telegram 输送                             │
│    文字报告概要 + MEDIA:Daily_Report_YYYY-MM-DD.docx      │
└─────────────────────────────────────────────────────────┘
```

### 模式 B：双周优化（每月 1 日 & 15 日）

总耗时 ~8-15 分钟（含回测+参数寻优）。调用全部 11 个角色。

```
┌───────────────────────────────────────────────────────────┐
│   📥 监控积累注入                                          │
│   collect_monitoring_context(14d)                         │
│   读取最近14天 summaries → 注入 Quant Researcher 上下文    │
└──────────────────────────┬────────────────────────────────┘
                           │
                           ▼
┌─ Phase 0 ──────────────────────────────────────────────┐
│  Data Engineer（数据工程师）【串行先行】                     │
│  数据质量检查 + 读取 corrections.json                    │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼
┌─ Phase 1 ──────────────────────────────────────────────┐
│  Quant Researcher（策略研究员）【串行】                      │
│  策略研究 → 写 SDD（Strategy Definition Doc）             │
│  参考 14 天监控历史 + corrections 避免重复错误             │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼
┌─ Phase 2 ──────────────────────────────────────────────┐
│  Backtesting Specialist（回测专家）【串行】                   │
│  SDD → 回测验证 + 参数寻优 + 样本外测试                    │
│  生成器中限 maxCombos=2000 防OOM                         │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼
┌─ Phase 3a ───────┐ ┌─ Phase 3b ──────┐ ┌─ Phase 3c ─────────┐
│  Risk Manager    │ │ Execution Spec  │ │ Performance Analyst │
│  【并行】         │ │ 【并行】          │ │ 【并行】              │
│  评估新参数       │ │ 评估执行可行性   │ │ 评估预期绩效          │
│  风控合规性       │ │ 滑点/延迟影响   │ │ 夏普比/回撤估算       │
└────────┬─────────┘ └────────┬─────────┘ └─────────┬──────────┘
         │                    │                     │
         └────────┬───────────┴──────────┬──────────┘
                  │                      │
                  ▼                      ▼
┌─ Phase 4a ──────────────┐ ┌─ Phase 4b ──────────────┐
│  UI Architect（按需）    │ │  QA/UX Tester（按需）     │
│  更新前端/仪表盘         │ │  功能性+UX测试            │
└───────────┬─────────────┘ └───────────┬──────────────┘
            │                           │
            └───────────┬───────────────┘
                        │
                        ▼
┌─ Phase 5 ───────────────────────────────────────────────┐
│  DevOps（汇总报告）【串行】                                  │
│  整合所有摘要 → MD + DOCX                                │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼
┌─ Phase 6 ───────────────────────────────────────────────┐
│  Quant Tutor（量化导师）【串行】                             │
│  追加概念讲解 → concepts_explained.json                   │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼
┌─ Phase 7 ───────────────────────────────────────────────┐
│  System Architect（架构师审阅）【串行】                       │
│  审阅 → 决定是否进入 Paper Trading 观察期                    │
│  新参数需 ≥5 个交易日静默观察后才可实盘                       │
└──────────────────────┬──────────────────────────────────┘
                       │
                    ┌──┴──┐
                    │ 通过?│
                    └──┬──┘
               ┌───────┴───────┐
               ✅               ❌
               ▼               ▼
┌──────────────────┐  ┌──────────────────────────────┐
│ Paper Trading    │  │ 返回 Quant Researcher 重做    │
│ 观察期 ≥5 交易日  │  │ 附带架构师驳回理由             │
└────────┬─────────┘  └──────────────────────────────┘
         │
         ▼
┌──────────────────┐
│ 🚀 实盘部署       │
│ 自动化注入        │
│ settings.json     │
└──────────────────┘
```

---

## 📊 两种模式的角色调用对比

| 角色 | 模式 A · 每日监控 | 模式 B · 双周优化 |
|------|:-----------------:|:-----------------:|
| Data Engineer | ✅ Phase 0 — 串行先行 | ✅ Phase 0 — 串行先行 |
| Quant Researcher | ❌ 不参与 | ✅ Phase 1 — 写 SDD |
| Backtesting Specialist | ❌ 不参与 | ✅ Phase 2 — 回测+寻优 |
| Risk Manager | ✅ Phase 1a — 并行 | ✅ Phase 3a — 评估新参数 |
| Execution Specialist | ✅ Phase 1b — 并行 | ✅ Phase 3b — 评估新参数 |
| Performance Analyst | ✅ Phase 1c — 并行 | ✅ Phase 3c — 评估新参数 |
| UI Architect + QA/Tester | ❌ 不参与 | ✅ Phase 4a/4b — 按需 |
| DevOps / Report Specialist | ✅ Phase 2 — 汇总报告 | ✅ Phase 5 — 汇总报告 |
| Quant Tutor | ✅ Phase 3 | ✅ Phase 6 |
| System Architect | ✅ Phase 4 | ✅ Phase 7 — 含 Paper Trading 决策 |

---

## ⚙️ 关键设计原则

### 1. 节奏解耦
- **每日监控**：仅数据+风控+执行+绩效+报告+教学+审阅，不做策略研究
- **双周优化**：全量 Pipeline，含策略研究+回测+参数寻优

### 2. 数据源铁律
- 所有数据来自 Bybit DEMO 注入（bybit_data_fetcher.py）
- 禁止编造模拟盈亏数据
- 所有数字必须有来源标记

### 3. 输送规则
- 最终输出最后一行必须是 `MEDIA:<docx文件路径>`
- 报告文字用中文纯 UTF-8，无 emoji 表格
- 如果无变化可输出 `[SILENT]` 静默跳过

### 4. Profile 注入
- 每个 subagent 使用 `read_file('~/.hermes/profiles/{role}/SOUL.md')` 注入人格
- 产出到 `~/.hermes/cron/output/{date}/` 共享目录

### 5. DOCX 再生成
- DevOps Phase 生成初版 DOCX
- Quant Tutor 和 Architect 修改报告后，必须重新运行 `gen_docx_report.py`
- 过期模板问题：每次从 skill template 重新复制 `/tmp/gen_docx_report.py`

---

## 📁 输出文件结构

```
~/.hermes/cron/output/{YYYY-MM-DD}/
├── summaries/
│   ├── 01-data-engineer.md
│   ├── 02-risk-manager.md
│   ├── 03-execution-specialist.md
│   ├── 04-performance-analyst.md
│   ├── 05-quant-tutor.md
│   └── 06-architect-review.md
├── reports/
│   ├── daily_report_{YYYY-MM-DD}.md
│   └── Daily_Report_{YYYY-MM-DD}.docx
├── daily-report.md          (同为汇总报告)
└── daily-report-{YYYY-MM-DD}.docx (同为DOCX)
```

### 持久化数据文件

```
~/.hermes/cron/output/
├── reports/
│   ├── strategy_history.json      # 累计绩效追踪
│   ├── corrections.json           # 历史分析错误标注
│   └── heartbeat.log              # 心跳日志
├── tutor/
│   └── concepts_explained.json    # 已讲解概念追踪
└── papertrading/
    └── ...                         # Paper Trading 观察记录
```

---

## 🔄 持续改进机制

### 监控积累（Mode B 启动时）
```python
def collect_monitoring_context(days=14):
    # 读取最近14天 summaries 文件夹
    # 注入 Quant Researcher 作为历史上下文
    pass
```

### 修正机制（corrections.json）
当分析错误被发现时，记录到 `corrections.json`，避免重复标记同一问题。

| 错误编码 | 问题 | 修正 | 状态 |
|----------|------|------|------|
| DQ-001 | Buy-on-Short 标记为异常 | Buy-to-Close 正常部分平仓 | ✅ 已关闭 |
| DQ-002 | 等入场价 = 异常 | Pyramid 空头部分平仓 | ✅ 已关闭 |

---

## ⚠️ 已知差距

| 差距 | 描述 | 优先级 |
|------|------|--------|
| A | 监控数据未自动注入优化模式（需手动 collect_monitoring_context） | 🟡 中 |
| C | 无连续日追踪（strategy_history.json 只记录有交易的日） | 🟢 低 |
| D | 执行遥测不可用（缺少逐笔成交级数据） | 🟡 中 |
| E | Corrections 未导出到 DOCX | 🟢 低 |

---

## 🗺️ 后端实时监控集成

```mermaid
flowchart LR
    HB[Heartbeat 每30s] --> MON[/api/monitor]
    MON --> SIG{信号判定}
    SIG -->|有信号| EXEC[/api/execute]
    SIG -->|无信号| IDLE[继续扫描]
    EXEC --> POS[开仓 → last_positions.json]
    MON --> EXIT{平仓检测}
    EXIT -->|有平仓| TG[TG 通知+卡片图片]
    EXIT -->|无变化| SKIP[跳过]
```

信号判定条件（以 LONG 为例）：
- `bullTrend` = EMA20 > EMA55
- `macdGolden` = DIF > DEA
- `safeDeviation` = |price - EMA20| / EMA20 ≤ 1.5%
- `rsiSafeForLong` = RSI < 65

---

*Pipeline v2.0 · 2026-05-28 · 本文件作为团队架构参考，存放于 quantitative-trading profile workspace*
