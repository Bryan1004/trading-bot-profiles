/**
 * 统一回测引擎 v3.1
 *
 * 信号判定完全由 signals.ts 的 computeSignalAt() 提供（唯一信号源）
 * 仓位管理完全对齐实盘 /api/execute 逻辑
 *
 * 统一后的信号条件：
 *   开仓：MACD 交叉 + EMA 排列 + 偏离度 ≤ 1.5% + RSI 安全 + ADX ≥ 20
 *   加仓：MACD 交叉 + 持续趋势 + 盈利 + 距均价 > 0.5%
 *   反转：持续趋势相反 + MACD 交叉（持续趋势只检查 EMA 排列 + MACD 状态 + ADX，
 *         不检查偏离度和 RSI — 入场后这些条件不影响仓位持有）
 *   持有中平仓：TP / 移动止损 / MACD 交叉 / EMA 趋势破坏
 */

import { computeATR } from '@/lib/indicators';
import { precomputeIndicators, computeSignalAt, type SignalConfig, type PrecomputedIndicators, DEFAULT_SIGNAL_CONFIG } from '@/lib/strategy/signals';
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
  useVolume: boolean;       // 成交量确认（额外过滤）
  volThreshold: number;     // 成交量倍数阈值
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
  avgPrice: number;
  qty: number;
  sl: number;
  entryTs: number;
  entryIdx: number;
  highestPrice: number;
  lowestPrice: number;
  tpActive: boolean;
  tpPrice: number;
  pyramidCount: number;
}

// ── 辅助：平仓记录 ───────────────────────────────────────────────────────────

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
  const ts = raw.map(k => Math.floor(k[0] / 1000));
  const highs  = raw.map(k => k[2]);
  const lows   = raw.map(k => k[3]);
  const volumes = raw.map(k => k[5] || 0);

  // ── 使用统一信号模块预计算指标 ──
  const signalConfig: SignalConfig = {
    emaFast: p.ema1,
    emaSlow: p.ema2,
    maxDeviationPct: 1.5,
    rsiOverbought: 65,
    rsiOversold: 35,
    adxPeriod: p.adxPeriod,
    adxMin: p.adxMin,
  };
  const ind = precomputeIndicators(raw, signalConfig);
  const atrArr = computeATR(highs, lows, ind.closes, 14);

  // 成交量均值（额外过滤，可选）
  const volSMA: number[] = [];
  for (let i = 0; i < volumes.length; i++) {
    if (i < 20) { volSMA.push(volumes[i]); continue; }
    let sum = 0;
    for (let j = i - 20; j < i; j++) sum += volumes[j];
    volSMA.push(sum / 20);
  }

  // ── Chart 数据 ──
  const candles:  CandlePoint[] = raw.map((k, i) => ({ time: ts[i], open: k[1], high: k[2], low: k[3], close: k[4] }));
  const ema20s:   LinePoint[]   = ind.ema20.map((v, i) => ({ time: ts[i], value: v }));
  const ema55s:   LinePoint[]   = ind.ema55.map((v, i) => ({ time: ts[i], value: v }));
  const rsiS:     LinePoint[]   = ind.rsi.map((v, i) => ({ time: ts[i], value: v }));
  const macdHist: HistPoint[]   = ind.hist.map((v, i) => ({ time: ts[i], value: v, color: v >= 0 ? 'rgba(34,197,94,0.8)' : 'rgba(239,68,68,0.8)' }));
  const macdDif:  LinePoint[]   = ind.dif.map((v, i) => ({ time: ts[i], value: v }));
  const macdDea:  LinePoint[]   = ind.dea.map((v, i) => ({ time: ts[i], value: v }));
  const markers:  TradeMarker[] = [];

  let capital = p.capital;
  let pos: Position | null = null;
  const trades: TradeLog[] = [];
  let cool = 0;
  const equity: number[] = [capital];

  const PYRAMID_MIN_DIST = 0.005; // 加仓最低间距 0.5%
  const MAX_PYRAMID = 3;          // 最多加仓 3 次

  for (let i = Math.max(30, p.cooldown + 5); i < ind.closes.length; i++) {
    const price = ind.closes[i];
    const unreal = pos ? (price - pos.avgPrice) * pos.qty * (pos.side === 'LONG' ? 1 : -1) : 0;

    if (cool > 0) { cool--; equity.push(capital + unreal); continue; }

    // ══ 使用统一信号模块计算当前 bar 的信号 ══
    const sig = computeSignalAt(ind, i, signalConfig);

    // 额外成交量过滤（signals.ts 不含此逻辑，作为回测可选增强）
    let volOk = true;
    if (p.useVolume && i >= 20) {
      volOk = volumes[i] >= volSMA[i] * p.volThreshold;
    }

    // 最终入场信号（统一信号 + 可选成交量过滤）
    const entryLong  = sig.signal === 'LONG' && volOk;
    const entryShort = sig.signal === 'SHORT' && volOk;

    // 持续状态（加仓/反转判定）
    const continuousLong  = sig.continuousSignal === 'LONG' && volOk;
    const continuousShort = sig.continuousSignal === 'SHORT' && volOk;

    // ══════════════════════════════════════════════════════════════════════════
    // ── 有持仓时的逻辑 ──
    // ══════════════════════════════════════════════════════════════════════════
    if (pos) {
      let exitReason = '';
      let exitPrice  = price;

      // ── 1. 信号反转 → 平仓 + 反手（对齐实盘：用持续状态判定，不要求交叉）──
      const reversal = (pos.side === 'LONG' && continuousShort && sig.macdCrossDown)
                    || (pos.side === 'SHORT' && continuousLong && sig.macdCrossUp);

      if (reversal) {
        const pnl = closeTrade(pos, price, '信号反转', ts[i], trades, markers);
        capital += pnl;
        pos = null;
        // 不设 cooldown，下面开仓逻辑会立即反手
      }

      // ── 2. 正常平仓逻辑 ──
      if (pos) {
        if (pos.side === 'LONG') {
          pos.highestPrice = Math.max(pos.highestPrice, price);

          // 部分止盈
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
            pos.highestPrice = price;
          }

          // 出场判断
          if (pos.tpActive && price <= pos.highestPrice * (1 - p.tsPct / 100)) {
            exitReason = '移动止损';
          } else if (price <= pos.sl) {
            exitReason = '硬止损'; exitPrice = pos.sl;
          } else if (sig.macdCrossDown) {
            exitReason = 'MACD 死叉';
          } else if (!sig.bullTrend) {
            exitReason = 'EMA 空头排列';
          }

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

          // 出场判断
          if (pos.tpActive && price >= pos.lowestPrice * (1 + p.tsPct / 100)) {
            exitReason = '移动止损';
          } else if (price >= pos.sl) {
            exitReason = '硬止损'; exitPrice = pos.sl;
          } else if (sig.macdCrossUp) {
            exitReason = 'MACD 金叉';
          } else if (!sig.bearTrend) {
            exitReason = 'EMA 多头排列';
          }
        }

        // 执行平仓
        if (exitReason) {
          const pnl = closeTrade(pos, exitPrice, exitReason, ts[i], trades, markers);
          capital += pnl;
          pos = null;
          cool = p.cooldown;
        }
      }

      // ── 3. 顺势加仓 ──
      if (pos && !pos.tpActive && pos.pyramidCount < MAX_PYRAMID) {
        const sameSideEntry = (pos.side === 'LONG' && entryLong)
                           || (pos.side === 'SHORT' && entryShort);

        if (sameSideEntry) {
          const unrealPnl = pos.side === 'LONG'
            ? (price - pos.avgPrice) * pos.qty
            : (pos.avgPrice - price) * pos.qty;
          const distPct = Math.abs(price - pos.avgPrice) / pos.avgPrice;

          if (unrealPnl > 0 && distPct >= PYRAMID_MIN_DIST) {
            const riskAmount = capital * (p.riskPct / 100);
            const approxQty = riskAmount / (price * p.slPct / 100);
            const estAvg = (pos.avgPrice * pos.qty + price * approxQty) / (pos.qty + approxQty);
            const newSl = pos.side === 'LONG'
              ? estAvg * (1 - p.slPct / 100)
              : estAvg * (1 + p.slPct / 100);
            const slDist = Math.abs(price - newSl);

            if (slDist > 0) {
              const addQty = riskAmount / slDist;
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
      if (entryLong) {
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
        markers.push({ time: ts[i], position: 'belowBar', shape: 'arrowUp', color: '#22c55e', text: `L↑ ADX${sig.adx.toFixed(0)}`, size: 1 });
      } else if (entryShort) {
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
        markers.push({ time: ts[i], position: 'aboveBar', shape: 'arrowDown', color: '#ef4444', text: `S↓ ADX${sig.adx.toFixed(0)}`, size: 1 });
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
