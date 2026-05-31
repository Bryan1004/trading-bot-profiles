/**
 * 统一回测引擎 v2
 *
 * 完全对齐实盘执行逻辑 (/api/execute)，包含：
 * - 金字塔加仓（盈利中 + 同方向信号 + 距均价 > 0.5%）
 * - 信号反转平仓 + 反手开仓
 * - 部分止盈（TP）后启动移动止损（Trailing Stop）
 * - 移动止损需 activePrice 触发（与 Bybit 行为一致）
 * - ATR 动态止损（可选）
 * - ADX 趋势强度过滤 + 成交量确认
 */

import { computeEMA, computeRSI, computeMACD, computeADX, isMACDGoldenCross, isMACDDeathCross, computeATR } from '@/lib/indicators';
import type { CandlePoint, LinePoint, HistPoint, TradeMarker } from '@/components/BacktestCharts';

// ── 类型定义 ──────────────────────────────────────────────────────────────────

export interface BacktestParams {
  symbol: string;
  interval: string;
  limit: number;           // "最近N根" 模式使用
  ema1: number;
  ema2: number;
  rsiP: number;
  tpPct: number;
  tpQtyPct: number;
  tsPct: number;
  slPct: number;
  riskPct: number;
  cooldown: number;
  capital: number;
  adxPeriod: number;
  adxMin: number;
  useAtrSl: boolean;       // true: ATR动态止损, false: 固定%
  atrMult: number;          // ATR倍数（如 2 = 2x ATR）
  useVolume: boolean;       // 成交量确认
  volThreshold: number;     // 成交量倍数阈值（如 1.2 = 需大于平均量的120%）
  startTime?: string;      // "日期范围" 模式使用 (YYYY-MM-DD)
  endTime?: string;        // "日期范围" 模式使用 (YYYY-MM-DD)
}

export interface TradeLog {
  entryTime: string; exitTime: string;
  entryTs: number; exitTs: number;
  side: 'LONG' | 'SHORT';
  entryPrice: number; exitPrice: number;
  pnlPct: number; exitReason: string;
}

export interface BacktestChartData {
  candles: CandlePoint[]; ema20: LinePoint[]; ema55: LinePoint[];
  rsi: LinePoint[]; macdHist: HistPoint[]; macdDif: LinePoint[]; macdDea: LinePoint[];
  markers: TradeMarker[];
}

export interface BacktestResult {
  totalReturn: number;
  winRate: number;
  totalTrades: number;
  profitFactor: number;
  maxDrawdown: number;
  calmar: number;
  sharpe: number;
  avgTrade: number;
  avgWin: number;
  avgLoss: number;
  maxWin: number;
  maxLoss: number;
  consecutiveWins: number;
  consecutiveLosses: number;
  trades: TradeLog[];
  chartData: BacktestChartData;
  params: BacktestParams;
}

// ── 默认参数 ──────────────────────────────────────────────────────────────────

export const DEFAULT_PARAMS: BacktestParams = {
  symbol: 'BTCUSDT', interval: '4h', limit: 1000,
  ema1: 20, ema2: 55, rsiP: 14,
  tpPct: 3, tpQtyPct: 50, tsPct: 1.5,
  slPct: 2, riskPct: 1, cooldown: 3, capital: 10000,
  adxPeriod: 14, adxMin: 20,
  useAtrSl: false, atrMult: 2,
  useVolume: false, volThreshold: 1.2,
  startTime: '', endTime: '',
};

// ── 仓位结构（支持加仓） ──────────────────────────────────────────────────────

interface Position {
  side: 'LONG' | 'SHORT';
  avgPrice: number;        // 持仓均价（加仓后重新计算）
  qty: number;             // 总数量
  sl: number;              // 止损价（加仓后基于新均价重算）
  entryTs: number;         // 首次入场时间
  entryIdx: number;        // 首次入场K线索引
  highestPrice: number;    // 持仓期间最高价（LONG用）
  lowestPrice: number;     // 持仓期间最低价（SHORT用）
  tpActive: boolean;       // 是否已触发部分止盈
  tpPrice: number;         // 止盈触发价（也是移动止损的 activePrice）
  pyramidCount: number;    // 加仓次数
}

// ── 辅助：平仓记录函数 ───────────────────────────────────────────────────────

function closeTrade(
  pos: Position, exitPrice: number, exitReason: string,
  exitTs: number, trades: TradeLog[], markers: TradeMarker[],
): number {
  const pnl = pos.side === 'LONG'
    ? (exitPrice - pos.avgPrice) * pos.qty
    : (pos.avgPrice - exitPrice) * pos.qty;
  const pnlPct = pos.side === 'LONG'
    ? (exitPrice - pos.avgPrice) / pos.avgPrice * 100
    : (pos.avgPrice - exitPrice) / pos.avgPrice * 100;

  trades.push({
    entryTime: new Date(pos.entryTs * 1000).toLocaleString('zh-CN'),
    exitTime:  new Date(exitTs * 1000).toLocaleString('zh-CN'),
    entryTs: pos.entryTs, exitTs,
    side: pos.side, entryPrice: pos.avgPrice, exitPrice, pnlPct, exitReason,
  });
  markers.push({
    time: exitTs,
    position: pos.side === 'LONG' ? 'aboveBar' : 'belowBar',
    shape:    pos.side === 'LONG' ? 'arrowDown' : 'arrowUp',
    color: pnlPct >= 0 ? '#3b82f6' : '#9ca3af',
    text: `${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(1)}%`,
    size: 1,
  });

  return pnl;
}

// ── 回测主函数 ────────────────────────────────────────────────────────────────

export function runBacktest(raw: number[][], p: BacktestParams): BacktestResult {
  const ts     = raw.map(k => Math.floor(k[0] / 1000));
  const closes = raw.map(k => k[4]);
  const highs  = raw.map(k => k[2]);
  const lows   = raw.map(k => k[3]);
  const volumes = raw.map(k => k[5] || 0);

  const e20 = computeEMA(closes, p.ema1);
  const e55 = computeEMA(closes, p.ema2);
  const rv  = computeRSI(closes, p.rsiP);
  const { dif, dea, hist } = computeMACD(closes);
  const adxArr = computeADX(highs, lows, closes, p.adxPeriod);
  const atrArr = computeATR(highs, lows, closes, 14);

  // 成交量均值（20周期 SMA）
  const volSMA: number[] = [];
  for (let i = 0; i < volumes.length; i++) {
    if (i < 20) { volSMA.push(volumes[i]); continue; }
    let sum = 0;
    for (let j = i - 20; j < i; j++) sum += volumes[j];
    volSMA.push(sum / 20);
  }

  // ── Chart 数据 ──
  const candles:  CandlePoint[] = raw.map((k, i) => ({ time: ts[i], open: k[1], high: k[2], low: k[3], close: k[4] }));
  const ema20s:   LinePoint[]   = e20.map((v, i)  => ({ time: ts[i], value: v }));
  const ema55s:   LinePoint[]   = e55.map((v, i)  => ({ time: ts[i], value: v }));
  const rsiS:     LinePoint[]   = rv.map((v, i)   => ({ time: ts[i], value: v }));
  const macdHist: HistPoint[]   = hist.map((v, i) => ({ time: ts[i], value: v, color: v >= 0 ? 'rgba(34,197,94,0.8)' : 'rgba(239,68,68,0.8)' }));
  const macdDif:  LinePoint[]   = dif.map((v, i)  => ({ time: ts[i], value: v }));
  const macdDea:  LinePoint[]   = dea.map((v, i)  => ({ time: ts[i], value: v }));
  const markers:  TradeMarker[] = [];

  let capital = p.capital;
  let pos: Position | null = null;
  const trades: TradeLog[] = [];
  let cool = 0;
  const equity: number[] = [capital];

  // 加仓最低间距（与实盘一致：0.5%）
  const PYRAMID_MIN_DIST = 0.005;
  // 加仓上限（防止无限加仓）
  const MAX_PYRAMID = 3;

  for (let i = Math.max(30, p.cooldown + 5); i < closes.length; i++) {
    const price = closes[i];
    const unreal = pos ? (price - pos.avgPrice) * pos.qty * (pos.side === 'LONG' ? 1 : -1) : 0;

    if (cool > 0) { cool--; equity.push(capital + unreal); continue; }

    const bullTrend = e20[i] > e55[i];
    const bearTrend = e20[i] < e55[i];

    // 当前bar是否出现MACD交叉
    const macdCrossUp   = isMACDGoldenCross(dif, dea, i);
    const macdCrossDown = isMACDDeathCross(dif, dea, i);

    // 当前MACD状态（持续性，用于加仓判定，与实盘一致）
    const macdBullish = dif[i] > dea[i];
    const macdBearish = dif[i] < dea[i];

    // ADX 强度
    const adxOk = adxArr[i] >= p.adxMin;

    // 成交量确认
    let volOk = true;
    if (p.useVolume && i >= 20) {
      volOk = volumes[i] >= volSMA[i] * p.volThreshold;
    }

    // 当前信号（对齐实盘 signals.ts 逻辑）
    const longSignal  = bullTrend && macdBullish && adxOk && volOk;
    const shortSignal = bearTrend && macdBearish && adxOk && volOk;

    // ══════════════════════════════════════════════════════════════════════════
    // ── 有持仓时的逻辑 ──
    // ══════════════════════════════════════════════════════════════════════════
    if (pos) {
      let exitReason = '';
      let exitPrice  = price;

      // ── 1. 信号反转 → 先平仓再反手（对齐实盘 Reversal 逻辑）──
      const reversal = (pos.side === 'LONG' && shortSignal && macdCrossDown)
                    || (pos.side === 'SHORT' && longSignal && macdCrossUp);

      if (reversal) {
        // 平掉当前仓位（含已部分止盈的剩余）
        const pnl = closeTrade(pos, price, '信号反转', ts[i], trades, markers);
        capital += pnl;
        pos = null;
        // 不设 cooldown，直接反手开仓（下面开仓逻辑会处理）
      }

      // ── 2. 正常平仓逻辑（未反转时）──
      if (pos) {
        if (pos.side === 'LONG') {
          pos.highestPrice = Math.max(pos.highestPrice, price);

          // 部分止盈：价格达到 tpPrice
          if (!pos.tpActive && price >= pos.tpPrice) {
            const sellQty = pos.qty * (p.tpQtyPct / 100);
            const tpPnl = (pos.tpPrice - pos.avgPrice) * sellQty;
            capital += tpPnl;
            const tpPnlPct = (pos.tpPrice - pos.avgPrice) / pos.avgPrice * 100;
            trades.push({
              entryTime: new Date(pos.entryTs * 1000).toLocaleString('zh-CN'),
              exitTime:  new Date(ts[i] * 1000).toLocaleString('zh-CN'),
              entryTs: pos.entryTs, exitTs: ts[i], side: pos.side,
              entryPrice: pos.avgPrice, exitPrice: pos.tpPrice,
              pnlPct: tpPnlPct, exitReason: '部分止盈'
            });
            markers.push({ time: ts[i], position: 'aboveBar', shape: 'arrowDown', color: '#3b82f6', text: `TP ${tpPnlPct.toFixed(1)}%`, size: 1 });
            pos.qty -= sellQty;
            pos.tpActive = true;
            // 重置 highestPrice 为当前价（移动止损从此刻开始跟踪）
            pos.highestPrice = price;
          }

          // 移动止损（仅在 tpActive 后生效，对齐 Bybit activePrice 逻辑）
          if (pos.tpActive && price <= pos.highestPrice * (1 - p.tsPct / 100)) {
            exitReason = '移动止损';
          }
          // 硬止损
          else if (price <= pos.sl) { exitReason = '硬止损'; exitPrice = pos.sl; }
          // MACD 死叉
          else if (macdCrossDown) { exitReason = 'MACD 死叉'; }
          // EMA 趋势破坏
          else if (!bullTrend) { exitReason = 'EMA 空头排列'; }

        } else { // SHORT
          pos.lowestPrice = Math.min(pos.lowestPrice, price);

          // 部分止盈
          if (!pos.tpActive && price <= pos.tpPrice) {
            const sellQty = pos.qty * (p.tpQtyPct / 100);
            const tpPnl = (pos.avgPrice - pos.tpPrice) * sellQty;
            capital += tpPnl;
            const tpPnlPct = (pos.avgPrice - pos.tpPrice) / pos.avgPrice * 100;
            trades.push({
              entryTime: new Date(pos.entryTs * 1000).toLocaleString('zh-CN'),
              exitTime:  new Date(ts[i] * 1000).toLocaleString('zh-CN'),
              entryTs: pos.entryTs, exitTs: ts[i], side: pos.side,
              entryPrice: pos.avgPrice, exitPrice: pos.tpPrice,
              pnlPct: tpPnlPct, exitReason: '部分止盈'
            });
            markers.push({ time: ts[i], position: 'belowBar', shape: 'arrowUp', color: '#3b82f6', text: `TP ${tpPnlPct.toFixed(1)}%`, size: 1 });
            pos.qty -= sellQty;
            pos.tpActive = true;
            pos.lowestPrice = price;
          }

          // 移动止损
          if (pos.tpActive && price >= pos.lowestPrice * (1 + p.tsPct / 100)) {
            exitReason = '移动止损';
          }
          else if (price >= pos.sl) { exitReason = '硬止损'; exitPrice = pos.sl; }
          else if (macdCrossUp) { exitReason = 'MACD 金叉'; }
          else if (!bearTrend) { exitReason = 'EMA 多头排列'; }
        }

        // 执行平仓
        if (exitReason) {
          const pnl = closeTrade(pos, exitPrice, exitReason, ts[i], trades, markers);
          capital += pnl;
          pos = null;
          cool = p.cooldown;
        }
      }

      // ── 3. 顺势加仓（对齐实盘 Pyramiding 逻辑）──
      // 条件：持仓中 + 同方向信号 + 盈利中 + 距均价 > 0.5% + 未超加仓上限 + 未触发TP
      if (pos && !pos.tpActive && pos.pyramidCount < MAX_PYRAMID) {
        const sameSideSignal = (pos.side === 'LONG' && longSignal && macdCrossUp)
                            || (pos.side === 'SHORT' && shortSignal && macdCrossDown);

        if (sameSideSignal) {
          // 检查：盈利中
          const unrealPnl = pos.side === 'LONG'
            ? (price - pos.avgPrice) * pos.qty
            : (pos.avgPrice - price) * pos.qty;

          // 检查：距均价 > 0.5%
          const distPct = Math.abs(price - pos.avgPrice) / pos.avgPrice;

          if (unrealPnl > 0 && distPct >= PYRAMID_MIN_DIST) {
            // 计算加仓数量（对齐实盘：预估新均价 → 算止损距离 → 算qty）
            const riskAmount = capital * (p.riskPct / 100);
            const approxQty = riskAmount / (price * p.slPct / 100);
            const estAvg = (pos.avgPrice * pos.qty + price * approxQty) / (pos.qty + approxQty);
            const newSl = pos.side === 'LONG'
              ? estAvg * (1 - p.slPct / 100)
              : estAvg * (1 + p.slPct / 100);
            const slDist = Math.abs(price - newSl);

            if (slDist > 0) {
              const addQty = riskAmount / slDist;

              // 更新仓位：加权均价 + 新止损 + 新止盈价
              const totalQty = pos.qty + addQty;
              pos.avgPrice = (pos.avgPrice * pos.qty + price * addQty) / totalQty;
              pos.qty = totalQty;
              pos.sl = pos.side === 'LONG'
                ? pos.avgPrice * (1 - p.slPct / 100)
                : pos.avgPrice * (1 + p.slPct / 100);
              pos.tpPrice = pos.side === 'LONG'
                ? pos.avgPrice * (1 + p.tpPct / 100)
                : pos.avgPrice * (1 - p.tpPct / 100);
              pos.pyramidCount++;

              markers.push({
                time: ts[i],
                position: pos.side === 'LONG' ? 'belowBar' : 'aboveBar',
                shape: pos.side === 'LONG' ? 'arrowUp' : 'arrowDown',
                color: '#f59e0b',
                text: `+仓${pos.pyramidCount}`,
                size: 1,
              });
            }
          }
        }
      }
    }

    // ══════════════════════════════════════════════════════════════════════════
    // ── 无持仓时：新开仓 ──
    // ══════════════════════════════════════════════════════════════════════════
    if (!pos) {
      if (bullTrend && macdCrossUp && adxOk && volOk) {
        let sl: number;
        if (p.useAtrSl && atrArr[i] > 0) {
          sl = price - atrArr[i] * p.atrMult;
        } else {
          sl = price * (1 - p.slPct / 100);
        }
        const slDist = Math.abs(price - sl);
        if (slDist <= 0) { equity.push(capital); continue; }
        const qty = (capital * p.riskPct / 100) / slDist;
        pos = {
          side: 'LONG', avgPrice: price, qty, sl,
          entryTs: ts[i], entryIdx: i,
          highestPrice: price, lowestPrice: price,
          tpActive: false, tpPrice: price * (1 + p.tpPct / 100),
          pyramidCount: 0,
        };
        markers.push({ time: ts[i], position: 'belowBar', shape: 'arrowUp', color: '#22c55e', text: `L↑ ADX${adxArr[i].toFixed(0)}`, size: 1 });
      } else if (bearTrend && macdCrossDown && adxOk && volOk) {
        let sl: number;
        if (p.useAtrSl && atrArr[i] > 0) {
          sl = price + atrArr[i] * p.atrMult;
        } else {
          sl = price * (1 + p.slPct / 100);
        }
        const slDist = Math.abs(sl - price);
        if (slDist <= 0) { equity.push(capital); continue; }
        const qty = (capital * p.riskPct / 100) / slDist;
        pos = {
          side: 'SHORT', avgPrice: price, qty, sl,
          entryTs: ts[i], entryIdx: i,
          highestPrice: price, lowestPrice: price,
          tpActive: false, tpPrice: price * (1 - p.tpPct / 100),
          pyramidCount: 0,
        };
        markers.push({ time: ts[i], position: 'aboveBar', shape: 'arrowDown', color: '#ef4444', text: `S↓ ADX${adxArr[i].toFixed(0)}`, size: 1 });
      }
    }

    // 权益曲线
    const curEquity = capital + (pos ? (price - pos.avgPrice) * pos.qty * (pos.side === 'LONG' ? 1 : -1) : 0);
    equity.push(curEquity);
  }

  // ── 统计 ──────────────────────────────────────────────────────────────────
  const wins = trades.filter(t => t.pnlPct > 0);
  const loss = trades.filter(t => t.pnlPct <= 0);
  const gp   = wins.reduce((s, t) => s + t.pnlPct, 0);
  const gl   = Math.abs(loss.reduce((s, t) => s + t.pnlPct, 0));

  let peak = equity[0], maxDD = 0;
  equity.forEach(e => { if (e > peak) peak = e; const d = (peak - e) / peak * 100; if (d > maxDD) maxDD = d; });
  const totalReturn = (capital - p.capital) / p.capital * 100;
  const calmar = totalReturn / (maxDD || 1);
  const avgTrade = trades.length ? trades.reduce((a, b) => a + b.pnlPct, 0) / trades.length : 0;
  const avgWin = wins.length ? gp / wins.length : 0;
  const avgLoss = loss.length ? gl / loss.length : 0;
  const maxWin = wins.length ? Math.max(...wins.map(t => t.pnlPct)) : 0;
  const maxLoss = loss.length ? Math.min(...loss.map(t => t.pnlPct)) : 0;

  // 连续盈亏
  let consecWins = 0, consecLoss = 0, maxCW = 0, maxCL = 0;
  for (const t of trades) {
    if (t.pnlPct > 0) { consecWins++; consecLoss = 0; maxCW = Math.max(maxCW, consecWins); }
    else { consecLoss++; consecWins = 0; maxCL = Math.max(maxCL, consecLoss); }
  }

  // Sharpe Ratio
  let sharpeRatio = 0;
  if (equity.length > 1) {
    const returns: number[] = [];
    for (let i = 1; i < equity.length; i++) {
      returns.push(equity[i - 1] > 0 ? (equity[i] - equity[i - 1]) / equity[i - 1] : 0);
    }
    const avgReturn = returns.reduce((a, b) => a + b, 0) / returns.length;
    const stdDevReturn = Math.sqrt(returns.reduce((a, b) => a + Math.pow(b - avgReturn, 2), 0) / returns.length);
    let barsPerYear = 365;
    if (p.interval.endsWith('m')) barsPerYear = 365 * 24 * 60 / parseInt(p.interval);
    else if (p.interval.endsWith('h')) barsPerYear = 365 * 24 / parseInt(p.interval);
    else if (p.interval.endsWith('d')) barsPerYear = 365 / parseInt(p.interval);
    if (stdDevReturn > 0) sharpeRatio = (avgReturn / stdDevReturn) * Math.sqrt(barsPerYear);
  }

  return {
    totalReturn, winRate: trades.length ? wins.length / trades.length * 100 : 0,
    totalTrades: trades.length, profitFactor: gl === 0 ? 999 : gp / gl,
    maxDrawdown: maxDD, calmar, sharpe: sharpeRatio, avgTrade,
    avgWin, avgLoss, maxWin, maxLoss,
    consecutiveWins: maxCW, consecutiveLosses: maxCL,
    trades, chartData: { candles, ema20: ema20s, ema55: ema55s, rsi: rsiS, macdHist, macdDif, macdDea, markers },
    params: { ...p },
  };
}
