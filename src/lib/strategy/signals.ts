/**
 * 共享信号计算模块 — 唯一信号判定源
 *
 * 所有策略/回测/前端/后端统一调用此模块。
 *
 * 提供两种模式：
 *   1. computeSignal()  — Monitor/Overview 用，只看最后一根K线的持续状态
 *   2. computeSignalAt() — 回测用，逐 bar 判定，要求 MACD 交叉(Crossover)
 *
 * 信号分层：
 *   - 入场信号（signal）：MACD 交叉 + EMA 排列 + 偏离度 + RSI + ADX（全量过滤）
 *   - 持续状态（continuousSignal）：仅 EMA 排列 + MACD 状态 + ADX
 *     持续状态不检查偏离度和 RSI，因为一旦入场，这些条件不再影响持仓。
 *     如果持续状态也要求偏离度≤1.5%，强趋势中价格远离 EMA20 后会误判平仓。
 */

import { computeEMA, computeRSI, computeMACD, computeADX, isMACDGoldenCross, isMACDDeathCross } from '@/lib/indicators';

// ── 类型定义 ──────────────────────────────────────────────────────────────────

export type Signal = 'LONG' | 'SHORT' | 'NONE';

export interface SignalCondition {
  label: string;
  met: boolean | 'partial';
}

export interface SignalResult {
  signal: Signal;
  signalReason: string;
  conditions: SignalCondition[];

  // 原始指标（供外部使用）
  price: number;
  ema20: number;
  ema55: number;
  rsi: number;
  macdDif: number;
  macdDea: number;
  macdHist: number;
  deviationPct: number;

  // 判定细节
  bullTrend: boolean;
  bearTrend: boolean;
  macdGolden: boolean;
  macdDeath: boolean;
  safeDeviation: boolean;
  rsiSafe: boolean;
}

// ── 信号策略配置 ──────────────────────────────────────────────────────────────

export interface SignalConfig {
  /** EMA 快线周期 */
  emaFast: number;
  /** EMA 慢线周期 */
  emaSlow: number;
  /** 防追高：最大偏离度（%） */
  maxDeviationPct: number;
  /** RSI 超买阈值 */
  rsiOverbought: number;
  /** RSI 超卖阈值 */
  rsiOversold: number;
  /** ADX 周期（回测用） */
  adxPeriod?: number;
  /** ADX 最低阈值（回测用，0=不检查） */
  adxMin?: number;
}

export const DEFAULT_SIGNAL_CONFIG: SignalConfig = {
  emaFast: 20,
  emaSlow: 55,
  maxDeviationPct: 1.5,
  rsiOverbought: 65,
  rsiOversold: 35,
  adxPeriod: 14,
  adxMin: 20,
};

// ── 预计算指标缓存（供回测逐 bar 调用） ───────────────────────────────────────

export interface PrecomputedIndicators {
  closes: number[];
  highs: number[];
  lows: number[];
  ema20: number[];
  ema55: number[];
  rsi: number[];
  dif: number[];
  dea: number[];
  hist: number[];
  adx: number[];
}

/**
 * 预计算所有指标（回测开始前调用一次）
 */
export function precomputeIndicators(
  klines: number[][],
  config: SignalConfig = DEFAULT_SIGNAL_CONFIG,
): PrecomputedIndicators {
  const closes = klines.map(k => k[4]);
  const highs  = klines.map(k => k[2]);
  const lows   = klines.map(k => k[3]);

  const ema20 = computeEMA(closes, config.emaFast);
  const ema55 = computeEMA(closes, config.emaSlow);
  const rsi   = computeRSI(closes);
  const { dif, dea, hist } = computeMACD(closes);
  const adx = computeADX(highs, lows, closes, config.adxPeriod || 14);

  return { closes, highs, lows, ema20, ema55, rsi, dif, dea, hist, adx };
}

// ── 逐 Bar 信号判定（回测专用） ───────────────────────────────────────────────

export interface SignalAtResult {
  signal: Signal;
  /** 持续状态信号（加仓判定用）：不要求交叉，只要趋势+MACD状态一致 */
  continuousSignal: Signal;
  /** 是否出现 MACD 交叉 */
  macdCrossUp: boolean;
  macdCrossDown: boolean;
  // 指标值
  price: number;
  ema20: number;
  ema55: number;
  rsi: number;
  macdDif: number;
  macdDea: number;
  deviationPct: number;
  adx: number;
  bullTrend: boolean;
  bearTrend: boolean;
}

/**
 * 在预计算指标上，对第 i 根 K 线计算信号
 * 
 * 入场信号（signal）：需要 MACD 交叉 + EMA 趋势 + 偏离度 + RSI + ADX
 * 持续信号（continuousSignal）：只需要 EMA 趋势 + MACD 状态 + ADX（用于加仓/反转/持有判定）
 *   刻意不检查偏离度和 RSI，与实盘行为一致：入场后不因偏离度或 RSI 变化而强制平仓
 */
export function computeSignalAt(
  ind: PrecomputedIndicators,
  i: number,
  config: SignalConfig = DEFAULT_SIGNAL_CONFIG,
): SignalAtResult {
  const price = ind.closes[i];
  const ema20 = ind.ema20[i];
  const ema55 = ind.ema55[i];
  const rsi   = ind.rsi[i];
  const macdDif = ind.dif[i];
  const macdDea = ind.dea[i];
  const adx   = ind.adx[i];

  const bullTrend = ema20 > ema55;
  const bearTrend = ema20 < ema55;

  const macdCrossUp   = isMACDGoldenCross(ind.dif, ind.dea, i);
  const macdCrossDown = isMACDDeathCross(ind.dif, ind.dea, i);

  const macdBullish = macdDif > macdDea;
  const macdBearish = macdDif < macdDea;

  const deviationPct  = ema20 > 0 ? (Math.abs(price - ema20) / ema20) * 100 : 0;
  const safeDeviation = deviationPct <= config.maxDeviationPct;
  const rsiSafeForLong  = rsi < config.rsiOverbought;
  const rsiSafeForShort = rsi > config.rsiOversold;
  const adxOk = (config.adxMin || 0) <= 0 || adx >= (config.adxMin || 0);

  // ── 入场信号（需要交叉 + 全部过滤通过）──
  let signal: Signal = 'NONE';
  if (bullTrend && macdCrossUp && safeDeviation && rsiSafeForLong && adxOk) {
    signal = 'LONG';
  } else if (bearTrend && macdCrossDown && safeDeviation && rsiSafeForShort && adxOk) {
    signal = 'SHORT';
  }

  // ── 持续状态信号（加仓/反转判定用，不要求交叉）
  //     不检查偏离度和 RSI — 入场后才算的安全边际不应影响持仓持有
  let continuousSignal: Signal = 'NONE';
  if (bullTrend && macdBullish && adxOk) {
    continuousSignal = 'LONG';
  } else if (bearTrend && macdBearish && adxOk) {
    continuousSignal = 'SHORT';
  }

  return {
    signal, continuousSignal,
    macdCrossUp, macdCrossDown,
    price, ema20, ema55, rsi, macdDif, macdDea, deviationPct, adx,
    bullTrend, bearTrend,
  };
}

// ── Monitor/Overview 用：只看最后一根K线（向后兼容） ────────────────────────────

/**
 * 从 K 线数据计算信号（Monitor/Overview 用）
 * 
 * 检查最后一根 K 线的 MACD **持续状态**（DIF > DEA），不要求交叉。
 * 因为 monitor 是轮询模式，信号可能在任何时刻被检测到。
 * 
 * @param klines 每行 [time, open, high, low, close, volume]
 * @param config 可选策略参数
 */
export function computeSignal(
  klines: number[][],
  config: SignalConfig = DEFAULT_SIGNAL_CONFIG,
): SignalResult {
  const closes: number[] = klines.map(k => k[4]);
  const highs: number[]  = klines.map(k => k[2]);
  const lows: number[]   = klines.map(k => k[3]);
  const last = closes.length - 1;

  const e20Arr = computeEMA(closes, config.emaFast);
  const e55Arr = computeEMA(closes, config.emaSlow);
  const rsiArr = computeRSI(closes);
  const { dif, dea, hist } = computeMACD(closes);
  const adxArr = computeADX(highs, lows, closes, config.adxPeriod || 14);

  const price    = closes[last];
  const ema20    = e20Arr[last];
  const ema55    = e55Arr[last];
  const rsi      = rsiArr[last];
  const macdDif  = dif[last];
  const macdDea  = dea[last];
  const macdHist = hist[last];
  const adx      = adxArr[last] || 0;

  const bullTrend   = ema20 > ema55;
  const bearTrend   = ema20 < ema55;
  const macdGolden  = macdDif > macdDea;
  const macdDeath   = macdDif < macdDea;

  const deviationPct  = (Math.abs(price - ema20) / ema20) * 100;
  const safeDeviation = deviationPct <= config.maxDeviationPct;
  const rsiSafeForLong  = rsi < config.rsiOverbought;
  const rsiSafeForShort = rsi > config.rsiOversold;
  const adxOk = (config.adxMin || 0) <= 0 || adx >= (config.adxMin || 0);

  let signal: Signal = 'NONE';
  let signalReason = '无信号：趋势与MACD状态不匹配';

  if (bullTrend && macdGolden) {
    if (!adxOk) {
      signalReason = `拒绝做多：ADX ${adx.toFixed(1)} < ${config.adxMin || 20}，趋势强度不足`;
    } else if (!safeDeviation) {
      signalReason = `拒绝做多：当前价偏离均线过远 (${deviationPct.toFixed(2)}% > ${config.maxDeviationPct}%)，防止追高`;
    } else if (!rsiSafeForLong) {
      signalReason = `拒绝做多：RSI 已超买 (${rsi.toFixed(1)} > ${config.rsiOverbought})，等待回调`;
    } else {
      signal = 'LONG';
      signalReason = '安全捕捉：EMA多头 + MACD多头 + ADX趋势确认 + 乖离正常 + RSI健康';
    }
  } else if (bearTrend && macdDeath) {
    if (!adxOk) {
      signalReason = `拒绝做空：ADX ${adx.toFixed(1)} < ${config.adxMin || 20}，趋势强度不足`;
    } else if (!safeDeviation) {
      signalReason = `拒绝做空：当前价偏离均线过远 (${deviationPct.toFixed(2)}% > ${config.maxDeviationPct}%)，防止追跌`;
    } else if (!rsiSafeForShort) {
      signalReason = `拒绝做空：RSI 已超卖 (${rsi.toFixed(1)} < ${config.rsiOversold})，等待反弹`;
    } else {
      signal = 'SHORT';
      signalReason = '安全捕捉：EMA空头 + MACD空头 + ADX趋势确认 + 乖离正常 + RSI健康';
    }
  }

  const conditions: SignalCondition[] = [
    { label: `EMA${config.emaFast} (${ema20.toFixed(0)}) > EMA${config.emaSlow} (${ema55.toFixed(0)}) — 多头排列`, met: bullTrend },
    { label: `EMA20 < EMA55 — 空头排列（做空用）`, met: bearTrend },
    { label: `MACD 处于多头状态：DIF > DEA`, met: macdGolden },
    { label: `MACD 处于空头状态：DIF < DEA`, met: macdDeath },
    { label: `ADX 趋势强度 ${adx.toFixed(1)} ≥ ${config.adxMin || 20}`, met: adxOk },
    { label: `防追高保护：偏离度 ${deviationPct.toFixed(2)}% ≤ ${config.maxDeviationPct}%`, met: safeDeviation },
    { label: `RSI 安全范围 (当前 ${rsi.toFixed(1)})`, met: bearTrend ? rsiSafeForShort : rsiSafeForLong },
  ];

  return {
    signal, signalReason, conditions,
    price, ema20, ema55, rsi, macdDif, macdDea, macdHist, deviationPct,
    bullTrend, bearTrend, macdGolden, macdDeath,
    safeDeviation,
    rsiSafe: bearTrend ? rsiSafeForShort : rsiSafeForLong,
  };
}
