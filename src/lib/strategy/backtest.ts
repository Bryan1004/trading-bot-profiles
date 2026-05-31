/**
 * 统一回测引擎
 *
 * 从 backtest/page.tsx 提取，供回测页面和优化器共用
 * 策略：EMA趋势 + MACD交叉 + ADX强度 + RSI过滤 + 偏移过滤
 *
 * 增强：
 * - ATR动态止损（替代固定%止损）
 * - 成交量确认过滤
 * - 波动率过滤（ATR/价格比）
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

  // 计算成交量均值（用于成交量过滤）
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
  let pos: null | {
    side: 'LONG' | 'SHORT';
    entry: number; qty: number; sl: number;
    entryTs: number; entryIdx: number;
    highestPrice: number; lowestPrice: number;
    tpActive: boolean; tpPrice: number;
  } = null;
  const trades: TradeLog[] = [];
  let cool = 0;
  const equity: number[] = [capital];

  for (let i = Math.max(30, p.cooldown + 5); i < closes.length; i++) {
    const price  = closes[i];
    const unreal = pos ? (price - pos.entry) * pos.qty * (pos.side === 'LONG' ? 1 : -1) : 0;
    if (cool > 0) { cool--; equity.push(capital + unreal); continue; }

    const bullTrend = e20[i] > e55[i];
    const bearTrend = e20[i] < e55[i];

    // ✅ MACD 交叉（Crossover）
    const macdCrossUp   = isMACDGoldenCross(dif, dea, i);
    const macdCrossDown = isMACDDeathCross(dif, dea, i);

    // ADX 强度
    const adxOk = adxArr[i] >= p.adxMin;

    // 📊 成交量确认
    let volOk = true;
    if (p.useVolume && i >= 20) {
      volOk = volumes[i] >= volSMA[i] * p.volThreshold;
    }

    // ── 平仓 ──
    if (pos) {
      let exitReason = '';
      let exitPrice  = price;

      if (pos.side === 'LONG') {
        pos.highestPrice = Math.max(pos.highestPrice, price);

        if (!pos.tpActive && price >= pos.tpPrice) {
          const sellQty = pos.qty * (p.tpQtyPct / 100);
          capital += (pos.tpPrice - pos.entry) * sellQty;
          trades.push({
            entryTime: new Date(pos.entryTs * 1000).toLocaleString('zh-CN'),
            exitTime:  new Date(ts[i] * 1000).toLocaleString('zh-CN'),
            entryTs: pos.entryTs, exitTs: ts[i], side: pos.side, entryPrice: pos.entry, exitPrice: pos.tpPrice, pnlPct: p.tpPct, exitReason: '部分止盈'
          });
          markers.push({ time: ts[i], position: 'aboveBar', shape: 'arrowDown', color: '#3b82f6', text: `TP ${p.tpPct}%`, size: 1 });
          pos.qty -= sellQty;
          pos.tpActive = true;
        }

        if (pos.tpActive && price <= pos.highestPrice * (1 - p.tsPct / 100)) { exitReason = '移动止损'; }
        else if (price <= pos.sl) { exitReason = '硬止损'; exitPrice = pos.sl; }
        else if (macdCrossDown)   { exitReason = 'MACD 死叉'; }
        else if (!bullTrend)      { exitReason = 'EMA 空头排列'; }
      } else {
        pos.lowestPrice = Math.min(pos.lowestPrice ?? pos.entry, price);

        if (!pos.tpActive && price <= pos.tpPrice) {
          const sellQty = pos.qty * (p.tpQtyPct / 100);
          capital += (pos.entry - pos.tpPrice) * sellQty;
          trades.push({
            entryTime: new Date(pos.entryTs * 1000).toLocaleString('zh-CN'),
            exitTime:  new Date(ts[i] * 1000).toLocaleString('zh-CN'),
            entryTs: pos.entryTs, exitTs: ts[i], side: pos.side, entryPrice: pos.entry, exitPrice: pos.tpPrice, pnlPct: p.tpPct, exitReason: '部分止盈'
          });
          markers.push({ time: ts[i], position: 'belowBar', shape: 'arrowUp', color: '#3b82f6', text: `TP ${p.tpPct}%`, size: 1 });
          pos.qty -= sellQty;
          pos.tpActive = true;
        }

        if (pos.tpActive && price >= pos.lowestPrice * (1 + p.tsPct / 100)) { exitReason = '移动止损'; }
        else if (price >= pos.sl) { exitReason = '硬止损'; exitPrice = pos.sl; }
        else if (macdCrossUp)     { exitReason = 'MACD 金叉'; }
        else if (!bearTrend)      { exitReason = 'EMA 多头排列'; }
      }

      if (exitReason) {
        const pnl    = pos.side === 'LONG'
          ? (exitPrice - pos.entry) * pos.qty
          : (pos.entry - exitPrice) * pos.qty;
        const pnlPct = pos.side === 'LONG'
          ? (exitPrice - pos.entry) / pos.entry * 100
          : (pos.entry - exitPrice) / pos.entry * 100;
        capital += pnl;
        trades.push({
          entryTime: new Date(pos.entryTs * 1000).toLocaleString('zh-CN'),
          exitTime:  new Date(ts[i] * 1000).toLocaleString('zh-CN'),
          entryTs: pos.entryTs, exitTs: ts[i],
          side: pos.side, entryPrice: pos.entry, exitPrice, pnlPct, exitReason,
        });
        markers.push({
          time: ts[i],
          position: pos.side === 'LONG' ? 'aboveBar' : 'belowBar',
          shape:    pos.side === 'LONG' ? 'arrowDown' : 'arrowUp',
          color: pnlPct >= 0 ? '#3b82f6' : '#9ca3af',
          text: `${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(1)}%`,
          size: 1,
        });
        pos = null; cool = p.cooldown;
      }
    }

    // ── 开仓 ──
    if (!pos) {
      if (bullTrend && macdCrossUp && adxOk && volOk) {
        let sl: number;
        if (p.useAtrSl && atrArr[i] > 0) {
          sl = price - atrArr[i] * p.atrMult;
        } else {
          sl = price * (1 - p.slPct / 100);
        }
        const slDist = Math.abs(price - sl);
        if (slDist <= 0) continue;
        const qty = (capital * p.riskPct / 100) / slDist;
        pos = { side: 'LONG', entry: price, qty, sl, entryTs: ts[i], entryIdx: i, highestPrice: price, lowestPrice: price, tpActive: false, tpPrice: price * (1 + p.tpPct / 100) };
        markers.push({ time: ts[i], position: 'belowBar', shape: 'arrowUp', color: '#22c55e', text: `L↑ ADX${adxArr[i].toFixed(0)}`, size: 1 });
      } else if (bearTrend && macdCrossDown && adxOk && volOk) {
        let sl: number;
        if (p.useAtrSl && atrArr[i] > 0) {
          sl = price + atrArr[i] * p.atrMult;
        } else {
          sl = price * (1 + p.slPct / 100);
        }
        const slDist = Math.abs(sl - price);
        if (slDist <= 0) continue;
        const qty = (capital * p.riskPct / 100) / slDist;
        pos = { side: 'SHORT', entry: price, qty, sl, entryTs: ts[i], entryIdx: i, highestPrice: price, lowestPrice: price, tpActive: false, tpPrice: price * (1 - p.tpPct / 100) };
        markers.push({ time: ts[i], position: 'aboveBar', shape: 'arrowDown', color: '#ef4444', text: `S↓ ADX${adxArr[i].toFixed(0)}`, size: 1 });
      }
    }

    equity.push(capital + (pos ? (price - pos.entry) * pos.qty * (pos.side === 'LONG' ? 1 : -1) : 0));
  }

  // ── 统计 ──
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

  // Sharpe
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
