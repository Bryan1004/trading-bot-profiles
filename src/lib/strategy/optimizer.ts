/**
 * 策略参数优化器（内存安全版）
 *
 * 改进：
 * - 组合惰性生成（不预生成全部组合到内存）
 * - 支持 AbortSignal 中断
 * - 硬上限 maxCombos 防止溢出
 * - 分批处理，每批后检查中断
 */
import { runBacktest, type BacktestParams, type BacktestResult } from './backtest';

// ── 类型 ──────────────────────────────────────────────────────────────────────

export interface ParamRange {
  key: keyof BacktestParams;
  label: string;
  min: number;
  max: number;
  step: number;
}

export type OptimizeTarget = 'sharpe' | 'calmar' | 'profitFactor' | 'totalReturn' | 'winRate' | 'avgTrade';

export interface OptimizeConfig {
  params: ParamRange[];
  target: OptimizeTarget;
  minTrades: number;
  sortAsc: boolean;
  topN: number;
  maxCombos?: number; // 硬上限，默认 2000
}

export interface OptimizeResult {
  params: Partial<BacktestParams>;
  result: BacktestResult;
  score: number;
  rank: number;
}

export interface OptimizeSummary {
  config: OptimizeConfig;
  totalCombinations: number;
  completedCombinations: number;
  elapsedMs: number;
  results: OptimizeResult[];
  best: OptimizeResult | null;
  worst: OptimizeResult | null;
  aborted: boolean;
}

// ── 指标提取 ──────────────────────────────────────────────────────────────────

function getScore(result: BacktestResult, target: OptimizeTarget): number {
  switch (target) {
    case 'sharpe':       return result.sharpe;
    case 'calmar':       return result.calmar;
    case 'profitFactor': return result.profitFactor === 999 ? 0 : result.profitFactor;
    case 'totalReturn':  return result.totalReturn;
    case 'winRate':      return result.winRate;
    case 'avgTrade':     return result.avgTrade;
    default:             return result.sharpe;
  }
}

// ── 惰性组合生成器 ────────────────────────────────────────────────────────────
// 不预生成所有组合，而是按需 yield，避免 OOM

function* combineRanges(ranges: ParamRange[], maxCombos: number): Generator<Partial<BacktestParams>> {
  if (ranges.length === 0) {
    yield {};
    return;
  }

  const [first, ...rest] = ranges;
  const subGen = combineRanges(rest, maxCombos);
  const subCombos: Partial<BacktestParams>[] = [];

  // 缓存子组合（最多 10000 个）
  let subCount = 0;
  let next = subGen.next();
  while (!next.done && subCount < 10000) {
    subCombos.push(next.value);
    subCount++;
    next = subGen.next();
  }
  if (subCombos.length === 0) return;

  let total = 0;
  for (let v = first.min; v <= first.max + first.step / 2; v = Math.round((v + first.step) * 10000) / 10000) {
    const val = Math.min(v, first.max);
    for (const sub of subCombos) {
      if (total >= maxCombos) return;
      yield { ...sub, [first.key]: val };
      total++;
    }
  }
}

// ── 运行优化 ──────────────────────────────────────────────────────────────────

export function runOptimization(
  klines: number[][],
  baseParams: BacktestParams,
  config: OptimizeConfig,
  signal?: AbortSignal
): OptimizeSummary {
  const startTime = Date.now();
  const maxCombos = config.maxCombos ?? 2000;

  // 用生成器惰性遍历，不预存全部组合
  const gen = combineRanges(config.params, maxCombos);

  // 先取第一组估算总数（实际总数以遍历完为准）
  const results: OptimizeResult[] = [];
  let completed = 0;

  let nextCombo = gen.next();
  while (!nextCombo.done) {
    // 检查中断
    if (signal?.aborted) {
      break;
    }

    const combo = nextCombo.value;
    const params: BacktestParams = { ...baseParams, ...combo };
    const result = runBacktest(klines, params);
    completed++;

    if (result.totalTrades >= config.minTrades) {
      const score = getScore(result, config.target);
      results.push({ params: combo, result, score, rank: 0 });
    }

    nextCombo = gen.next(); // advance generator
  }

  const elapsedMs = Date.now() - startTime;
  const aborted = signal?.aborted ?? false;

  // 排序 + 截取 topN
  results.sort((a, b) => config.sortAsc ? a.score - b.score : b.score - a.score);
  results.forEach((r, i) => { r.rank = i + 1; });
  const top = results.slice(0, config.topN);

  return {
    config,
    totalCombinations: completed,
    completedCombinations: completed,
    elapsedMs,
    results: top,
    best: top[0] || null,
    worst: top[top.length - 1] || null,
    aborted,
  };
}

// ── 常用参数范围预设 ──────────────────────────────────────────────────────────

export const PRESET_RANGES: Record<string, ParamRange[]> = {
  'EMA核心参数': [
    { key: 'ema1', label: 'EMA快线', min: 5, max: 30, step: 5 },
    { key: 'ema2', label: 'EMA慢线', min: 30, max: 100, step: 10 },
  ],
  '风控参数': [
    { key: 'slPct', label: '止损%', min: 1, max: 5, step: 0.5 },
    { key: 'tpPct', label: '止盈%', min: 1, max: 5, step: 0.5 },
    { key: 'tsPct', label: '移动回撤%', min: 0.5, max: 3, step: 0.5 },
  ],
  'ADX参数': [
    { key: 'adxPeriod', label: 'ADX周期', min: 7, max: 21, step: 7 },
    { key: 'adxMin', label: 'ADX阈值', min: 15, max: 30, step: 5 },
  ],
  'RSI参数': [
    { key: 'rsiP', label: 'RSI周期', min: 7, max: 21, step: 7 },
  ],
  '仓位参数': [
    { key: 'riskPct', label: '风险%', min: 0.5, max: 3, step: 0.5 },
    { key: 'tpQtyPct', label: '首屏止盈比例%', min: 25, max: 75, step: 25 },
  ],
  'ATR动态止损': [
    { key: 'atrMult', label: 'ATR倍数', min: 1, max: 4, step: 0.5 },
  ],
};
