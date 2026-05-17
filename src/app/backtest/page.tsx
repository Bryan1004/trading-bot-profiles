'use client';
import { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import type { CandlePoint, LinePoint, HistPoint, TradeMarker } from '@/components/BacktestCharts';

const BacktestCharts = dynamic(() => import('@/components/BacktestCharts'), { ssr: false });

// ── Indicator helpers ──────────────────────────────────────────────────────────
function ema(data: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out = [data[0]];
  for (let i = 1; i < data.length; i++) out.push(data[i] * k + out[i - 1] * (1 - k));
  return out;
}
function rsi(data: number[], p = 14): number[] {
  const out: number[] = Array(p).fill(50);
  for (let i = p; i < data.length; i++) {
    let g = 0, l = 0;
    for (let j = i - p + 1; j <= i; j++) { const d = data[j] - data[j - 1]; d > 0 ? (g += d) : (l -= d); }
    out.push(100 - 100 / (1 + (l === 0 ? 999 : g / l)));
  }
  return out;
}
function macd(data: number[]) {
  const dif = ema(data, 12).map((v, i) => v - ema(data, 26)[i]);
  const dea = ema(dif, 9);
  return { dif, dea, hist: dif.map((v, i) => v - dea[i]) };
}

// ✅ Correct Wilder ADX (recursive smoothing, NOT rolling sum)
function computeADX(highs: number[], lows: number[], closes: number[], period = 14): number[] {
  const n = closes.length;
  const adx: number[] = Array(period + 1).fill(20); // seed with neutral value

  let smoothATR = 0, smoothDMp = 0, smoothDMm = 0;
  // Seed first period
  for (let i = 1; i <= period; i++) {
    const tr = Math.max(highs[i] - lows[i], Math.abs(highs[i] - closes[i-1]), Math.abs(lows[i] - closes[i-1]));
    const up = highs[i] - highs[i-1];
    const dn = lows[i-1] - lows[i];
    smoothATR += tr;
    smoothDMp += (up > dn && up > 0) ? up : 0;
    smoothDMm += (dn > up && dn > 0) ? dn : 0;
  }

  let smoothDX = 0;
  for (let i = period + 1; i < n; i++) {
    const tr = Math.max(highs[i] - lows[i], Math.abs(highs[i] - closes[i-1]), Math.abs(lows[i] - closes[i-1]));
    const up = highs[i] - highs[i-1];
    const dn = lows[i-1] - lows[i];
    // Wilder smoothing: ATR(n) = ATR(n-1) - ATR(n-1)/period + TR
    smoothATR = smoothATR - smoothATR / period + tr;
    smoothDMp = smoothDMp - smoothDMp / period + ((up > dn && up > 0) ? up : 0);
    smoothDMm = smoothDMm - smoothDMm / period + ((dn > up && dn > 0) ? dn : 0);
    if (smoothATR === 0) { adx.push(adx[adx.length - 1]); continue; }
    const diP = (smoothDMp / smoothATR) * 100;
    const diM = (smoothDMm / smoothATR) * 100;
    const diSum = diP + diM;
    const dx = diSum === 0 ? 0 : Math.abs(diP - diM) / diSum * 100;
    // Wilder smooth the DX into ADX
    smoothDX = adx.length <= period + 1
      ? dx
      : adx[adx.length - 1] * (period - 1) / period + dx / period;
    adx.push(smoothDX);
  }
  return adx;
}

// ── Types ──────────────────────────────────────────────────────────────────────
interface TradeLog {
  entryTime: string; exitTime: string;
  entryTs: number; exitTs: number;
  side: 'LONG' | 'SHORT';
  entryPrice: number; exitPrice: number;
  pnlPct: number; exitReason: string;
}
interface ChartData {
  candles: CandlePoint[]; ema20: LinePoint[]; ema55: LinePoint[];
  rsi: LinePoint[]; macdHist: HistPoint[]; macdDif: LinePoint[]; macdDea: LinePoint[];
  markers: TradeMarker[];
}
interface BacktestResult {
  totalReturn: number; winRate: number; totalTrades: number;
  profitFactor: number; maxDrawdown: number; calmar: number; sharpe: number;
  avgTrade: number;
  trades: TradeLog[]; chartData: ChartData;
}
interface Params {
  symbol: string; interval: string; limit: number;
  ema1: number; ema2: number; rsiP: number;
  tpPct: number; tpQtyPct: number; tsPct: number;
  slPct: number; riskPct: number; cooldown: number; capital: number;
  adxPeriod: number; adxMin: number;
  startTime?: string; endTime?: string;
}

const DEF: Params = {
  symbol: 'BTCUSDT', interval: '4h', limit: 1000,
  ema1: 20, ema2: 55, rsiP: 14,
  tpPct: 3, tpQtyPct: 50, tsPct: 1.5,
  slPct: 2, riskPct: 1, cooldown: 3, capital: 10000,
  adxPeriod: 14, adxMin: 20,
  startTime: '', endTime: '',
};

// ══════════════════════════════════════════════════════════════════════════════
//  策略：EMA20/55 趋势排列 + MACD ✅金叉/死叉（瞬时交叉） + ADX 趋势强度
//
//  ✅ 关键修正：入场使用 CROSSOVER（只在穿越的那一根触发），不使用状态判断
//  ✅ 平仓也使用 CROSSOVER（死叉/金叉那一根），不持续监测状态
// ══════════════════════════════════════════════════════════════════════════════
function runBacktest(raw: number[][], p: Params): BacktestResult {
  const ts     = raw.map(k => Math.floor(k[0] / 1000));
  const closes = raw.map(k => k[4]);

  const e20 = ema(closes, p.ema1);
  const e55 = ema(closes, p.ema2);
  const rv  = rsi(closes, p.rsiP);
  const { dif, dea, hist } = macd(closes);

  // ADX – correct Wilder implementation
  const highs  = raw.map(k => k[2]);
  const lows   = raw.map(k => k[3]);
  const adxArr = computeADX(highs, lows, closes, p.adxPeriod);

  // ── Chart 数据 ──────────────────────────────────────────────────────────────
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
    highestPrice: number; tpActive: boolean; tpPrice: number;
  } = null;
  const trades: TradeLog[] = [];
  let cool = 0;
  const equity: number[] = [capital];

  for (let i = 30; i < closes.length; i++) {
    const price  = closes[i];
    const unreal = pos ? (price - pos.entry) * pos.qty * (pos.side === 'LONG' ? 1 : -1) : 0;
    if (cool > 0) { cool--; equity.push(capital + unreal); continue; }

    // ── 1. EMA 趋势排列 ────────────────────────────────────────────────────────
    const bullTrend = e20[i] > e55[i];  // 多头排列
    const bearTrend = e20[i] < e55[i];  // 空头排列

    // ── 2. ✅ MACD 交叉（Crossover — 只在穿越那根触发，非持续状态）────────────
    const macdCrossUp   = dif[i] > dea[i] && dif[i-1] <= dea[i-1]; // ✅ 金叉（DIF 上穿 DEA）
    const macdCrossDown = dif[i] < dea[i] && dif[i-1] >= dea[i-1]; // ✅ 死叉（DIF 下穿 DEA）

    // 用于平仓判断的 MACD 状态（已持仓时看趋势有没有翻转）
    const macdBull = dif[i] > dea[i];
    const macdBear = dif[i] < dea[i];

    // ── 3. ADX 趋势强度（Wilder 正版）───────────────────────────────────────────
    const adxOk = adxArr[i] >= p.adxMin;

    // ── 平仓 ──────────────────────────────────────────────────────────────────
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
            exitTime:  new Date(ts[i]       * 1000).toLocaleString('zh-CN'),
            entryTs: pos.entryTs, exitTs: ts[i], side: pos.side, entryPrice: pos.entry, exitPrice: pos.tpPrice, pnlPct: p.tpPct, exitReason: '部分止盈'
          });
          markers.push({ time: ts[i], position: 'aboveBar', shape: 'arrowDown', color: '#3b82f6', text: `TP ${p.tpPct}%`, size: 1 });
          pos.qty -= sellQty;
          pos.tpActive = true;
        }

        if (pos.tpActive && price <= pos.highestPrice * (1 - p.tsPct / 100)) { exitReason = '移动止损'; }
        else if (price <= pos.sl) { exitReason = '硬止损'; exitPrice = pos.sl; }
        else if (macdCrossDown) { exitReason = 'MACD 死叉'; }   // ✅ 用交叉退出
        else if (!bullTrend)    { exitReason = 'EMA 空头排列'; }
      } else {
        pos.highestPrice = Math.min(pos.highestPrice, price);

        if (!pos.tpActive && price <= pos.tpPrice) {
          const sellQty = pos.qty * (p.tpQtyPct / 100);
          capital += (pos.entry - pos.tpPrice) * sellQty;
          trades.push({
            entryTime: new Date(pos.entryTs * 1000).toLocaleString('zh-CN'),
            exitTime:  new Date(ts[i]       * 1000).toLocaleString('zh-CN'),
            entryTs: pos.entryTs, exitTs: ts[i], side: pos.side, entryPrice: pos.entry, exitPrice: pos.tpPrice, pnlPct: p.tpPct, exitReason: '部分止盈'
          });
          markers.push({ time: ts[i], position: 'belowBar', shape: 'arrowUp', color: '#3b82f6', text: `TP ${p.tpPct}%`, size: 1 });
          pos.qty -= sellQty;
          pos.tpActive = true;
        }

        if (pos.tpActive && price >= pos.highestPrice * (1 + p.tsPct / 100)) { exitReason = '移动止损'; }
        else if (price >= pos.sl) { exitReason = '硬止损'; exitPrice = pos.sl; }
        else if (macdCrossUp) { exitReason = 'MACD 金叉'; }     // ✅ 用交叉退出
        else if (!bearTrend)  { exitReason = 'EMA 多头排列'; }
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
          exitTime:  new Date(ts[i]       * 1000).toLocaleString('zh-CN'),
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

    // ── 开仓：✅ MACD 金叉/死叉 + EMA 趋势 + ADX 强度 ──────────────────────────
    if (!pos) {
      if (bullTrend && macdCrossUp && adxOk) {              // ✅ 金叉那根才入
        const sl  = price * (1 - p.slPct / 100);
        const qty = (capital * p.riskPct / 100) / (price - sl);
        pos = { side: 'LONG', entry: price, qty, sl, entryTs: ts[i], entryIdx: i, highestPrice: price, tpActive: false, tpPrice: price * (1 + p.tpPct / 100) };
        markers.push({ time: ts[i], position: 'belowBar', shape: 'arrowUp', color: '#22c55e', text: `L↑ ADX${adxArr[i].toFixed(0)}`, size: 1 });
      } else if (bearTrend && macdCrossDown && adxOk) {     // ✅ 死叉那根才入
        const sl  = price * (1 + p.slPct / 100);
        const qty = (capital * p.riskPct / 100) / (sl - price);
        pos = { side: 'SHORT', entry: price, qty, sl, entryTs: ts[i], entryIdx: i, highestPrice: price, tpActive: false, tpPrice: price * (1 - p.tpPct / 100) };
        markers.push({ time: ts[i], position: 'aboveBar', shape: 'arrowDown', color: '#ef4444', text: `S↓ ADX${adxArr[i].toFixed(0)}`, size: 1 });
      }
    }

    equity.push(capital + (pos ? (price - pos.entry) * pos.qty * (pos.side === 'LONG' ? 1 : -1) : 0));
  }

  const wins = trades.filter(t => t.pnlPct > 0);
  const loss = trades.filter(t => t.pnlPct <= 0);
  const gp   = wins.reduce((s, t) => s + t.pnlPct, 0);
  const gl   = Math.abs(loss.reduce((s, t) => s + t.pnlPct, 0));
  let peak = equity[0], maxDD = 0;
  equity.forEach(e => { if (e > peak) peak = e; const d = (peak - e) / peak * 100; if (d > maxDD) maxDD = d; });
  const totalReturn = (capital - p.capital) / p.capital * 100;

  // Calmar ratio
  const calmar = totalReturn / (maxDD || 1);

  // Sharpe ratio calculation (annualized)
  let sharpeRatio = 0;
  if (equity.length > 1) {
    const returns: number[] = [];
    for (let i = 1; i < equity.length; i++) {
      if (equity[i - 1] > 0) {
        returns.push((equity[i] - equity[i - 1]) / equity[i - 1]);
      } else {
        returns.push(0);
      }
    }
    const avgReturn = returns.reduce((a, b) => a + b, 0) / returns.length;
    const stdDevReturn = Math.sqrt(returns.reduce((a, b) => a + Math.pow(b - avgReturn, 2), 0) / returns.length);
    
    let barsPerYear = 365;
    if (p.interval.endsWith('m')) {
      barsPerYear = 365 * 24 * 60 / parseInt(p.interval);
    } else if (p.interval.endsWith('h')) {
      barsPerYear = 365 * 24 / parseInt(p.interval);
    } else if (p.interval.endsWith('d')) {
      barsPerYear = 365 / parseInt(p.interval);
    }
    
    if (stdDevReturn !== 0) {
      sharpeRatio = (avgReturn / stdDevReturn) * Math.sqrt(barsPerYear);
    }
  }

  const avgTrade = trades.length ? trades.reduce((a, b) => a + b.pnlPct, 0) / trades.length : 0;

  return {
    totalReturn,
    winRate: trades.length ? wins.length / trades.length * 100 : 0,
    totalTrades: trades.length,
    profitFactor: gl === 0 ? 999 : gp / gl,
    maxDrawdown: maxDD,
    calmar,
    sharpe: sharpeRatio,
    avgTrade,
    trades,
    chartData: { candles, ema20: ema20s, ema55: ema55s, rsi: rsiS, macdHist, macdDif, macdDea, markers },
  };
}

// ── 多交易所 K 线获取（客户端） ──────────────────────────────────────────────
const BYBIT_INTERVAL_MAP: Record<string, string> = {'1m':'1','3m':'3','5m':'5','15m':'15','30m':'30','1h':'60','2h':'120','4h':'240','6h':'360','12h':'720','1d':'D','1w':'W'};
const OKX_INTERVAL_MAP: Record<string, string> = {'1m':'1m','3m':'3m','5m':'5m','15m':'15m','30m':'30m','1h':'1H','2h':'2H','4h':'4H','6h':'6H','12h':'12H','1d':'1D','1w':'1W'};

async function fetchBacktestKlines(exchange: string, symbol: string, interval: string, limit: number, startTime?: string, endTime?: string): Promise<number[][]> {
  if (exchange === 'binance') {
    let url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`;
    if (startTime) { const ts = new Date(startTime).getTime(); if (!isNaN(ts)) url += `&startTime=${ts}`; }
    if (endTime) { const ts = new Date(endTime).getTime(); if (!isNaN(ts)) url += `&endTime=${ts}`; }
    const res = await fetch(url);
    if (!res.ok) throw new Error('Binance API 请求失败');
    const raw: any[][] = await res.json();
    return raw.map(k => [parseInt(k[0]), parseFloat(k[1]), parseFloat(k[2]), parseFloat(k[3]), parseFloat(k[4])]);
  } else if (exchange === 'okx') {
    const okxSymbol = symbol.replace('USDT', '-USDT-SWAP');
    const okxInterval = OKX_INTERVAL_MAP[interval] || interval;
    let url = `https://www.okx.com/api/v5/market/candles?instId=${okxSymbol}&bar=${okxInterval}&limit=${limit}`;
    if (endTime) { const ts = new Date(endTime).getTime(); if (!isNaN(ts)) url += `&after=${ts}`; }
    if (startTime) { const ts = new Date(startTime).getTime(); if (!isNaN(ts)) url += `&before=${ts}`; }
    const res = await fetch(url);
    if (!res.ok) throw new Error('OKX API 请求失败');
    const json = await res.json();
    if (json.code !== '0' || !json.data) throw new Error(`OKX: ${json.msg || '未知错误'}`);
    return (json.data as string[][]).map((k: string[]) => [parseInt(k[0]), parseFloat(k[1]), parseFloat(k[2]), parseFloat(k[3]), parseFloat(k[4])]).reverse();
  } else {
    // Bybit (default)
    const bybitInterval = BYBIT_INTERVAL_MAP[interval] || interval;
    let url = `https://api.bybit.com/v5/market/kline?category=linear&symbol=${symbol}&interval=${bybitInterval}&limit=${limit}`;
    if (startTime) { const ts = new Date(startTime).getTime(); if (!isNaN(ts)) url += `&start=${ts}`; }
    if (endTime) { const ts = new Date(endTime).getTime(); if (!isNaN(ts)) url += `&end=${ts}`; }
    const res = await fetch(url);
    if (!res.ok) throw new Error('Bybit API 请求失败');
    const json = await res.json();
    if (json.retCode !== 0 || !json.result?.list) throw new Error(`Bybit: ${json.retMsg || '未知错误'}`);
    return (json.result.list as string[][]).map((k: string[]) => [parseInt(k[0]), parseFloat(k[1]), parseFloat(k[2]), parseFloat(k[3]), parseFloat(k[4])]).reverse();
  }
}

// ── Page ───────────────────────────────────────────────────────────────────────
export default function BacktestPage() {
  const [p, setP]           = useState<Params>(DEF);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError]   = useState('');
  const [exchange, setExchange] = useState('bybit');

  // 初始化时读取用户设置的交易所
  useEffect(() => {
    fetch('/api/settings').then(r => r.json()).then(s => {
      if (s.exchange) setExchange(s.exchange);
    }).catch(() => {});
  }, []);

  const set = (k: keyof Params, v: string | number) => setP(prev => ({ ...prev, [k]: v }));

  const run = async () => {
    setLoading(true); setError(''); setResult(null);
    try {
      const klines = await fetchBacktestKlines(exchange, p.symbol, p.interval, p.limit, p.startTime, p.endTime);
      setResult(runBacktest(klines, p));
    } catch (e: unknown) { setError(e instanceof Error ? e.message : '未知错误'); }
    finally { setLoading(false); }
  };

  const F = ({ label, k, step = 1, type = 'number' }: { label: string; k: keyof Params; step?: number; type?: string }) => (
    <div className="form-group" style={{ marginBottom: 12 }}>
      <label className="form-label" style={{ minHeight: 18, display: 'flex', alignItems: 'flex-end' }}>{label}</label>
      <input className="form-input" type={type} step={step} value={p[k] as number | string} onChange={e => set(k, type === 'number' ? +e.target.value : e.target.value)} />
    </div>
  );

  return (
    <>
      <div className="page-header header-actions">
        <div>
          <h2>回测</h2>
          <p>策略：EMA20/55 多空排列 + MACD 金叉/死叉 · {exchange === 'binance' ? 'Binance' : exchange === 'okx' ? 'OKX' : 'Bybit'} 历史 K线</p>
        </div>
      </div>

      <div className="backtest-layout">
        {/* ── Params ── */}
        <div className="params-panel">
          <div className="card-header">参数配置</div>

          <div className="form-group">
            <label className="form-label">交易对</label>
            <input className="form-input" value={p.symbol} onChange={e => set('symbol', e.target.value.toUpperCase())} />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">周期</label>
              <select className="form-select" value={p.interval} onChange={e => set('interval', e.target.value)}>
                {['15m','30m','1h','4h','1d'].map(v => <option key={v}>{v}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">K线数</label>
              <select className="form-select" value={p.limit} onChange={e => set('limit', +e.target.value)}>
                {[200,500,1000].map(v => <option key={v} value={v}>{v}</option>)}
              </select>
            </div>
          </div>

          <div className="divider" />
          <div className="form-row"><F label="EMA 快" k="ema1" /><F label="EMA 慢" k="ema2" /></div>

          <div className="divider" />
          <div className="form-row"><F label="止盈涨幅 %" k="tpPct" step={0.1} /><F label="止盈比例 %" k="tpQtyPct" /></div>
          <div className="form-row"><F label="止损 %" k="slPct" step={0.1} /><F label="移动回撤 %" k="tsPct" step={0.1} /></div>
          <div className="divider" />
          <div style={{ fontSize: 11, color: '#f59e0b', fontWeight: 600, padding: '4px 0 2px' }}>📡 ADX 趋势强度过滤器</div>
          <div className="form-row"><F label="ADX 周期" k="adxPeriod" /><F label="ADX 阈值" k="adxMin" /></div>
          <div className="divider" />
          <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, padding: '4px 0 2px' }}>📅 时间范围 (可选)</div>
          <div style={{ marginTop: 8 }}>
            <F label="开始日期" k="startTime" type="date" />
            <F label="结束日期" k="endTime" type="date" />
          </div>
          <div className="form-row"><F label="风险 %" k="riskPct" step={0.1} /><F label="初始资金" k="capital" /></div>

          <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center', marginTop: 4 }} onClick={run} disabled={loading}>
            {loading ? <><span className="spinner" /> 运行中...</> : '▶ 运行回测'}
          </button>
          {error && <div style={{ marginTop: 8, fontSize: 12, color: 'var(--accent-red)', padding: '6px 10px', background: 'var(--accent-red-dim)', borderRadius: 6 }}>⚠ {error}</div>}

          {/* 策略说明 */}
          <div style={{ marginTop: 16, padding: '10px 12px', background: 'var(--bg-hover)', borderRadius: 8, fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.7 }}>
            <div style={{ color: 'var(--text-secondary)', fontWeight: 600, marginBottom: 4 }}>📌 策略逻辑</div>
            <div>🟢 <b>开多</b>：EMA{p.ema1} &gt; EMA{p.ema2} 且 MACD多头 且 <span style={{color:'#f59e0b'}}>ADX ≥ {p.adxMin}（确认趋势）</span></div>
            <div>🔴 <b>开空</b>：EMA{p.ema1} &lt; EMA{p.ema2} 且 MACD空头 且 <span style={{color:'#f59e0b'}}>ADX ≥ {p.adxMin}（确认趋势）</span></div>
            <div style={{ marginTop: 4 }}>🎯 <b>止盈止损</b>：达到 {p.tpPct}% 止盈 {p.tpQtyPct}%，剩余启动移动止损（回撤 {p.tsPct}%）。反向交叉或EMA破坏时原价平盘。</div>
          </div>
        </div>

        {/* ── Results ── */}
        <div>
          {!result ? (
            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 10 }}>
              <div className="empty-state">
                <div className="empty-state-icon">📊</div>
                <div>设置参数后点击运行回测</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>数据来源：{exchange === 'binance' ? 'Binance' : exchange === 'okx' ? 'OKX' : 'Bybit'} 公开 API</div>
              </div>
            </div>
          ) : (<>
            {/* Stats */}
            <div className="grid-4" style={{ marginBottom: 12 }}>
              {[
                { label: '总收益率', v: `${result.totalReturn >= 0 ? '+' : ''}${result.totalReturn.toFixed(2)}%`, c: result.totalReturn >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' },
                { label: '胜率',     v: `${result.winRate.toFixed(1)}%`,    c: result.winRate >= 50 ? 'var(--accent-green)' : 'var(--accent-red)' },
                { label: '总交易数', v: String(result.totalTrades),         c: 'var(--text-primary)' },
                { label: '盈亏比',   v: result.profitFactor.toFixed(2),     c: result.profitFactor >= 1.5 ? 'var(--accent-green)' : 'var(--accent-yellow)' },
                { label: '最大回撤', v: `-${result.maxDrawdown.toFixed(2)}%`,c: result.maxDrawdown > 20 ? 'var(--accent-red)' : 'var(--accent-yellow)' },
                { label: '收益回撤比', v: result.calmar.toFixed(2),         c: result.calmar >= 1 ? 'var(--accent-green)' : 'var(--text-secondary)' },
                { label: 'Sharpe Ratio', v: result.sharpe.toFixed(2),       c: result.sharpe >= 1 ? 'var(--accent-green)' : 'var(--text-secondary)' },
                { label: '单笔平均', v: `${result.avgTrade >= 0 ? '+' : ''}${result.avgTrade.toFixed(2)}%`, c: result.avgTrade >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' },
              ].map(({ label, v, c }) => (
                <div className="stat-card" key={label}>
                  <div className="stat-label">{label}</div>
                  <div className="stat-value" style={{ fontSize: 18, color: c }}>{v}</div>
                </div>
              ))}
            </div>

            {/* Charts */}
            <BacktestCharts {...result.chartData} syncId="backtestChartRange" />

            {/* Trade log */}
            <div className="card">
              <div className="card-header">交易记录 ({result.trades.length})</div>
              <div className="data-table-wrap" style={{ maxHeight: 260, overflowY: 'auto' }}>
                <table className="data-table">
                  <thead><tr><th>方向</th><th>入场时间</th><th>入场价</th><th>离场时间</th><th>离场价</th><th>收益率</th><th>原因</th></tr></thead>
                  <tbody>
                    {[...result.trades].reverse().slice(0, 50).map((t, i) => (
                      <tr key={i}>
                        <td className={t.side === 'LONG' ? 'td-green' : 'td-red'}>{t.side === 'LONG' ? '▲ 多' : '▼ 空'}</td>
                        <td>{t.entryTime}</td>
                        <td className="td-primary">${t.entryPrice.toLocaleString()}</td>
                        <td>{t.exitTime}</td>
                        <td className="td-primary">${t.exitPrice.toLocaleString()}</td>
                        <td className={t.pnlPct >= 0 ? 'td-green' : 'td-red'}>{t.pnlPct >= 0 ? '+' : ''}{t.pnlPct.toFixed(2)}%</td>
                        <td>{t.exitReason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>)}
        </div>
      </div>
    </>
  );
}
