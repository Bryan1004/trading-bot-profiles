/**
 * 策略参数优化器
 *
 * 支持：
 * - 网格搜索（Grid Search）：穷举所有参数组合
 * - 智能采样：对连续参数使用步进采样
 *
 * 优化指标可选：Sharpe, Calmar, ProfitFactor, TotalReturn, WinRate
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
  minTrades: number;       // 最少交易数，低于此值过滤
  sortAsc: boolean;        // true: 升序, false: 降序
  topN: number;            // 返回前 N 个结果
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

// ── 生成参数组合 ──────────────────────────────────────────────────────────────

function generateCombinations(ranges: ParamRange[]): Partial<BacktestParams>[] {
  if (ranges.length === 0) return [{}];

  const [first, ...rest] = ranges;
  const subCombos = generateCombinations(rest);
  const results: Partial<BacktestParams>[] = [];

  for (let v = first.min; v <= first.max + first.step / 2; v = Math.round((v + first.step) * 10000) / 10000) {
    // Clamp to max
    const val = Math.min(v, first.max);
    for (const sub of subCombos) {
      results.push({ ...sub, [first.key]: val });
    }
  }

  return results;
}

// ── 运行优化 ──────────────────────────────────────────────────────────────────

export function runOptimization(
  klines: number[][],
  baseParams: BacktestParams,
  config: OptimizeConfig
): OptimizeSummary {
  const startTime = Date.now();
  const combinations = generateCombinations(config.params);
  const totalCombos = combinations.length;

  const results: OptimizeResult[] = [];

  for (let i = 0; i < combinations.length; i++) {
    const combo = combinations[i];
    const params: BacktestParams = { ...baseParams, ...combo };
    const result = runBacktest(klines, params);

    if (result.totalTrades < config.minTrades) continue;

    const score = getScore(result, config.target);

    results.push({
      params: combo,
      result,
      score,
      rank: 0,
    });
  }

  // 排序
  results.sort((a, b) => config.sortAsc ? a.score - b.score : b.score - a.score);

  // 赋排名
  results.forEach((r, i) => { r.rank = i + 1; });

  const elapsedMs = Date.now() - startTime;

  return {
    config,
    totalCombinations: totalCombos,
    completedCombinations: combinations.length,
    elapsedMs,
    results: results.slice(0, config.topN),
    best: results[0] || null,
    worst: results[results.length - 1] || null,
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
