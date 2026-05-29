/**
 * 共享信号计算模块 — 唯一信号判定源
 *
 * 所有策略/回测/前端/后端统一调用此模块，
 * 消除 page.tsx / monitor / signal-overview / backtest 四处重复逻辑。
 *
 * 策略规则（与回测一致）：
 *   做多信号：EMA20 > EMA55（多头排列）+ MACD 金叉（DIF > DEA）
 *   做空信号：EMA20 < EMA55（空头排列）+ MACD 死叉（DIF < DEA）
 *   无信号：以上条件不满足
 *   安全过滤：偏离度 ≤ 1.5% + RSI 不极端
 */

import { computeEMA, computeRSI, computeMACD } from '@/lib/indicators';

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
  /** EMA 周期 */
  emaFast: number;
  emaSlow: number;
  /** 防追高：最大偏离度（%） */
  maxDeviationPct: number;
  /** RSI 超买阈值 */
  rsiOverbought: number;
  /** RSI 超卖阈值 */
  rsiOversold: number;
}

export const DEFAULT_SIGNAL_CONFIG: SignalConfig = {
  emaFast: 20,
  emaSlow: 55,
  maxDeviationPct: 1.5,
  rsiOverbought: 65,
  rsiOversold: 35,
};

// ── 核心信号函数 ──────────────────────────────────────────────────────────────

/**
 * 从 K 线数据计算信号
 * @param klines 每行 [time, open, high, low, close, volume]
 * @param config 可选策略参数（默认值见 DEFAULT_SIGNAL_CONFIG）
 */
export function computeSignal(
  klines: number[][],
  config: SignalConfig = DEFAULT_SIGNAL_CONFIG,
): SignalResult {
  const closes: number[] = klines.map(k => k[4]);
  const last = closes.length - 1;

  const e20Arr = computeEMA(closes, config.emaFast);
  const e55Arr = computeEMA(closes, config.emaSlow);
  const rsiArr = computeRSI(closes);
  const { dif, dea, hist } = computeMACD(closes);

  const price    = closes[last];
  const ema20    = e20Arr[last];
  const ema55    = e55Arr[last];
  const rsi      = rsiArr[last];
  const macdDif  = dif[last];
  const macdDea  = dea[last];
  const macdHist = hist[last];

  const bullTrend   = ema20 > ema55;
  const bearTrend   = ema20 < ema55;
  const macdGolden  = macdDif > macdDea;
  const macdDeath   = macdDif < macdDea;

  const deviationPct  = (Math.abs(price - ema20) / ema20) * 100;
  const safeDeviation = deviationPct <= config.maxDeviationPct;
  const rsiSafeForLong  = rsi < config.rsiOverbought;
  const rsiSafeForShort = rsi > config.rsiOversold;

  let signal: Signal = 'NONE';
  let signalReason = '无信号：趋势与MACD状态不匹配';

  if (bullTrend && macdGolden) {
    if (!safeDeviation) {
      signalReason = `拒绝做多：当前价偏离均线过远 (${deviationPct.toFixed(2)}% > ${config.maxDeviationPct}%)，防止追高`;
    } else if (!rsiSafeForLong) {
      signalReason = `拒绝做多：RSI 已超买 (${rsi.toFixed(1)} > ${config.rsiOverbought})，等待回调`;
    } else {
      signal = 'LONG';
      signalReason = '安全捕捉：EMA多头 + MACD多头 + 乖离正常 + RSI健康';
    }
  } else if (bearTrend && macdDeath) {
    if (!safeDeviation) {
      signalReason = `拒绝做空：当前价偏离均线过远 (${deviationPct.toFixed(2)}% > ${config.maxDeviationPct}%)，防止追跌`;
    } else if (!rsiSafeForShort) {
      signalReason = `拒绝做空：RSI 已超卖 (${rsi.toFixed(1)} < ${config.rsiOversold})，等待反弹`;
    } else {
      signal = 'SHORT';
      signalReason = '安全捕捉：EMA空头 + MACD空头 + 乖离正常 + RSI健康';
    }
  }

  const conditions: SignalCondition[] = [
    { label: `EMA${config.emaFast} (${ema20.toFixed(0)}) > EMA${config.emaSlow} (${ema55.toFixed(0)}) — 多头排列`, met: bullTrend },
    { label: `EMA20 < EMA55 — 空头排列（做空用）`, met: bearTrend },
    { label: `MACD 处于多头状态：DIF > DEA`, met: macdGolden },
    { label: `MACD 处于空头状态：DIF < DEA`, met: macdDeath },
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
