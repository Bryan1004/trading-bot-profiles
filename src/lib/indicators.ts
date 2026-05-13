/**
 * 共享技术指标计算模块
 * 
 * 统一所有策略/回测/前端共用指标，消除 4 处重复代码
 * 
 * 包含：EMA, SMA, RSI, MACD, ATR, ADX, Bollinger Bands, StochRSI
 */

// ── 类型 ──────────────────────────────────────────────────────────────────────

export interface MACDResult {
  dif: number[];
  dea: number[];
  hist: number[];
}

// ── 移动平均 ───────────────────────────────────────────────────────────────────

/** 简单移动平均 */
export function computeSMA(data: number[], period: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < data.length; i++) {
    if (i < period - 1) { out.push(NaN); continue; }
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += data[j];
    out.push(sum / period);
  }
  return out;
}

/** 指数移动平均 (EMA) */
export function computeEMA(data: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out = [data[0]];
  for (let i = 1; i < data.length; i++) {
    out.push(data[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

// ── RSI ────────────────────────────────────────────────────────────────────────

/** 相对强弱指标 (RSI) — Wilder 平滑法 */
export function computeRSI(data: number[], period = 14): number[] {
  const out: number[] = Array(period).fill(50);
  for (let i = period; i < data.length; i++) {
    let g = 0, l = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = data[j] - data[j - 1];
      d > 0 ? (g += d) : (l -= d);
    }
    out.push(100 - 100 / (1 + (l === 0 ? 999 : g / l)));
  }
  return out;
}

// ── MACD ──────────────────────────────────────────────────────────────────────

/** MACD 指标 */
export function computeMACD(data: number[], fast = 12, slow = 26, signal = 9): MACDResult {
  const dif = computeEMA(data, fast).map((v, i) => v - computeEMA(data, slow)[i]);
  const dea = computeEMA(dif, signal);
  return { dif, dea, hist: dif.map((v, i) => v - dea[i]) };
}

/** 检查 MACD 金叉（DIF 上穿 DEA） */
export function isMACDGoldenCross(dif: number[], dea: number[], i: number): boolean {
  return dif[i] > dea[i] && dif[i - 1] <= dea[i - 1];
}

/** 检查 MACD 死叉（DIF 下穿 DEA） */
export function isMACDDeathCross(dif: number[], dea: number[], i: number): boolean {
  return dif[i] < dea[i] && dif[i - 1] >= dea[i - 1];
}

// ── ATR ────────────────────────────────────────────────────────────────────────

/** 真实波幅 (ATR) — Wilder 平滑法 */
export function computeATR(highs: number[], lows: number[], closes: number[], period = 14): number[] {
  const n = closes.length;
  const atr: number[] = Array(period).fill(0);

  // 第一个 ATR 用简单平均
  let sum = 0;
  for (let i = 1; i <= period && i < n; i++) {
    const tr = Math.max(
      highs[i] - lows[i],
      Math.abs(highs[i] - closes[i - 1]),
      Math.abs(lows[i] - closes[i - 1])
    );
    sum += tr;
  }
  atr[period - 1] = sum / period;

  // Wilder 平滑
  for (let i = period; i < n; i++) {
    const tr = Math.max(
      highs[i] - lows[i],
      Math.abs(highs[i] - closes[i - 1]),
      Math.abs(lows[i] - closes[i - 1])
    );
    atr.push((atr[atr.length - 1] * (period - 1) + tr) / period);
  }

  return atr;
}

// ── ADX ────────────────────────────────────────────────────────────────────────

/** 平均趋向指数 (ADX) — Wilder 正版平滑法 */
export function computeADX(highs: number[], lows: number[], closes: number[], period = 14): number[] {
  const n = closes.length;
  const adx: number[] = Array(period + 1).fill(20);

  let smoothATR = 0, smoothDMp = 0, smoothDMm = 0;
  for (let i = 1; i <= period && i < n; i++) {
    const tr = Math.max(highs[i] - lows[i], Math.abs(highs[i] - closes[i - 1]), Math.abs(lows[i] - closes[i - 1]));
    const up = highs[i] - highs[i - 1];
    const dn = lows[i - 1] - lows[i];
    smoothATR += tr;
    smoothDMp += (up > dn && up > 0) ? up : 0;
    smoothDMm += (dn > up && dn > 0) ? dn : 0;
  }

  let smoothDX = 0;
  for (let i = period + 1; i < n; i++) {
    const tr = Math.max(highs[i] - lows[i], Math.abs(highs[i] - closes[i - 1]), Math.abs(lows[i] - closes[i - 1]));
    const up = highs[i] - highs[i - 1];
    const dn = lows[i - 1] - lows[i];
    smoothATR = smoothATR - smoothATR / period + tr;
    smoothDMp = smoothDMp - smoothDMp / period + ((up > dn && up > 0) ? up : 0);
    smoothDMm = smoothDMm - smoothDMm / period + ((dn > up && dn > 0) ? dn : 0);
    if (smoothATR === 0) { adx.push(adx[adx.length - 1]); continue; }
    const diP = (smoothDMp / smoothATR) * 100;
    const diM = (smoothDMm / smoothATR) * 100;
    const diSum = diP + diM;
    const dx = diSum === 0 ? 0 : Math.abs(diP - diM) / diSum * 100;
    smoothDX = adx.length <= period + 1
      ? dx
      : adx[adx.length - 1] * (period - 1) / period + dx / period;
    adx.push(smoothDX);
  }
  return adx;
}

// ── Bollinger Bands ────────────────────────────────────────────────────────────

export interface BBResult {
  upper: number[];
  middle: number[];
  lower: number[];
}

/** 布林带 */
export function computeBB(data: number[], period = 20, stdDev = 2): BBResult {
  const middle = computeSMA(data, period);
  const upper: number[] = [];
  const lower: number[] = [];

  for (let i = 0; i < data.length; i++) {
    if (i < period - 1 || isNaN(middle[i])) {
      upper.push(NaN);
      lower.push(NaN);
      continue;
    }
    let sumSq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      sumSq += Math.pow(data[j] - middle[i], 2);
    }
    const std = Math.sqrt(sumSq / period);
    upper.push(middle[i] + stdDev * std);
    lower.push(middle[i] - stdDev * std);
  }

  return { upper, middle, lower };
}

// ── StochRSI ──────────────────────────────────────────────────────────────────

/** 随机 RSI */
export function computeStochRSI(data: number[], rsiPeriod = 14, stochPeriod = 14): number[] {
  const rsiVals = computeRSI(data, rsiPeriod);
  const out: number[] = Array(stochPeriod + rsiPeriod - 1).fill(50);

  for (let i = stochPeriod + rsiPeriod - 1; i < rsiVals.length; i++) {
    let min = rsiVals[i], max = rsiVals[i];
    for (let j = i - stochPeriod + 1; j <= i; j++) {
      if (rsiVals[j] < min) min = rsiVals[j];
      if (rsiVals[j] > max) max = rsiVals[j];
    }
    out.push(max === min ? 50 : ((rsiVals[i] - min) / (max - min)) * 100);
  }

  return out;
}

// ── 交叉检测工具 ──────────────────────────────────────────────────────────────

/** 检测上穿：val1 从 ≤ val2 变为 > val2 */
export function crossAbove(val1: number[], val2: number[], i: number): boolean {
  if (i < 1) return false;
  return val1[i] > val2[i] && val1[i - 1] <= val2[i - 1];
}

/** 检测下穿：val1 从 ≥ val2 变为 < val2 */
export function crossBelow(val1: number[], val2: number[], i: number): boolean {
  if (i < 1) return false;
  return val1[i] < val2[i] && val1[i - 1] >= val2[i - 1];
}
