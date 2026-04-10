'use client';
import { useState } from 'react';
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
  profitFactor: number; maxDrawdown: number; sharpe: number;
  trades: TradeLog[]; chartData: ChartData;
}
interface Params {
  symbol: string; interval: string; limit: number;
  ema1: number; ema2: number; rsiP: number;
  tpRsi1: number; tpRsi2: number; tpRsiS1: number; tpRsiS2: number;
  slPct: number; riskPct: number; cooldown: number; capital: number;
}

const DEF: Params = {
  symbol: 'BTCUSDT', interval: '1h', limit: 1000,
  ema1: 20, ema2: 55, rsiP: 14,
  tpRsi1: 70, tpRsi2: 75, tpRsiS1: 30, tpRsiS2: 25,
  slPct: 2, riskPct: 1, cooldown: 1, capital: 10000,
};

// ══════════════════════════════════════════════════════════════════════════════
//  策略：EMA20/55 趋势排列 + MACD 金叉/死叉
//
//  开多：EMA20 > EMA55（多头排列）且 MACD DIF 上穿 DEA（金叉）
//  开空：EMA20 < EMA55（空头排列）且 MACD DIF 下穿 DEA（死叉）
//  平仓：反向 MACD 叉 或 EMA 排列反转 或 止损
// ══════════════════════════════════════════════════════════════════════════════
function runBacktest(raw: number[][], p: Params): BacktestResult {
  const ts     = raw.map(k => Math.floor(k[0] / 1000));
  const closes = raw.map(k => k[4]);

  const e20 = ema(closes, p.ema1);
  const e55 = ema(closes, p.ema2);
  const rv  = rsi(closes, p.rsiP);
  const { dif, dea, hist } = macd(closes);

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

    // ── 2. MACD 状态（不再要求瞬时交叉，只看状态） ─────────────────────────────
    const macdGolden = dif[i] > dea[i]; // DIF > DEA (多头)
    const macdDeath  = dif[i] < dea[i]; // DIF < DEA (空头)

    // ── 平仓 ──────────────────────────────────────────────────────────────────
    if (pos) {
      let exitReason = '';
      let exitPrice  = price;

      if (pos.side === 'LONG') {
        if (price <= pos.sl) { exitReason = 'Stop Loss'; exitPrice = pos.sl; }
        else if (macdDeath)  { exitReason = 'MACD 死叉'; }
        else if (!bullTrend) { exitReason = 'EMA 空头排列'; }
      } else {
        if (price >= pos.sl) { exitReason = 'Stop Loss'; exitPrice = pos.sl; }
        else if (macdGolden) { exitReason = 'MACD 金叉'; }
        else if (!bearTrend) { exitReason = 'EMA 多头排列'; }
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

    // ── 开仓 ──────────────────────────────────────────────────────────────────
    if (!pos) {
      if (bullTrend && macdGolden) {
        const sl  = price * (1 - p.slPct / 100);
        const qty = (capital * p.riskPct / 100) / (price - sl);
        pos = { side: 'LONG', entry: price, qty, sl, entryTs: ts[i], entryIdx: i };
        markers.push({ time: ts[i], position: 'belowBar', shape: 'arrowUp', color: '#22c55e', text: 'L', size: 1 });
      } else if (bearTrend && macdDeath) {
        const sl  = price * (1 + p.slPct / 100);
        const qty = (capital * p.riskPct / 100) / (sl - price);
        pos = { side: 'SHORT', entry: price, qty, sl, entryTs: ts[i], entryIdx: i };
        markers.push({ time: ts[i], position: 'aboveBar', shape: 'arrowDown', color: '#ef4444', text: 'S', size: 1 });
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

  return {
    totalReturn,
    winRate: trades.length ? wins.length / trades.length * 100 : 0,
    totalTrades: trades.length,
    profitFactor: gl === 0 ? 999 : gp / gl,
    maxDrawdown: maxDD,
    sharpe: totalReturn / (maxDD || 1),
    trades,
    chartData: { candles, ema20: ema20s, ema55: ema55s, rsi: rsiS, macdHist, macdDif, macdDea, markers },
  };
}

// ── Page ───────────────────────────────────────────────────────────────────────
export default function BacktestPage() {
  const [p, setP]           = useState<Params>(DEF);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError]   = useState('');

  const set = (k: keyof Params, v: string | number) => setP(prev => ({ ...prev, [k]: v }));

  const run = async () => {
    setLoading(true); setError(''); setResult(null);
    try {
      const res = await fetch(`https://api.binance.com/api/v3/klines?symbol=${p.symbol}&interval=${p.interval}&limit=${p.limit}`);
      if (!res.ok) throw new Error('Binance API 请求失败');
      const raw: unknown[][] = await res.json();
      const klines = raw.map(k => [
        k[0] as number,
        parseFloat(k[1] as string), parseFloat(k[2] as string),
        parseFloat(k[3] as string), parseFloat(k[4] as string),
      ]);
      setResult(runBacktest(klines, p));
    } catch (e: unknown) { setError(e instanceof Error ? e.message : '未知错误'); }
    finally { setLoading(false); }
  };

  const F = ({ label, k, step = 1, type = 'number' }: { label: string; k: keyof Params; step?: number; type?: string }) => (
    <div className="form-group">
      <label className="form-label">{label}</label>
      <input className="form-input" type={type} step={step} value={p[k] as number | string} onChange={e => set(k, type === 'number' ? +e.target.value : e.target.value)} />
    </div>
  );

  return (
    <>
      <div className="page-header header-actions">
        <div>
          <h2>回测</h2>
          <p>策略：EMA20/55 多空排列 + MACD 金叉/死叉 · Binance 历史 K线</p>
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
          <div className="form-row"><F label="止损 %" k="slPct" step={0.1} /><F label="风险 %" k="riskPct" step={0.1} /></div>
          <div className="form-row"><F label="冷却 K线" k="cooldown" /><F label="初始资金" k="capital" /></div>

          <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center', marginTop: 4 }} onClick={run} disabled={loading}>
            {loading ? <><span className="spinner" /> 运行中...</> : '▶ 运行回测'}
          </button>
          {error && <div style={{ marginTop: 8, fontSize: 12, color: 'var(--accent-red)', padding: '6px 10px', background: 'var(--accent-red-dim)', borderRadius: 6 }}>⚠ {error}</div>}

          {/* 策略说明 */}
          <div style={{ marginTop: 16, padding: '10px 12px', background: 'var(--bg-hover)', borderRadius: 8, fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.7 }}>
            <div style={{ color: 'var(--text-secondary)', fontWeight: 600, marginBottom: 4 }}>📌 策略逻辑</div>
            <div>🟢 <b>开多</b>：EMA{p.ema1} &gt; EMA{p.ema2} 且 MACD 处于多头状态 (DIF&gt;DEA)</div>
            <div>🔴 <b>开空</b>：EMA{p.ema1} &lt; EMA{p.ema2} 且 MACD 处于空头状态 (DIF&lt;DEA)</div>
            <div>⬜ <b>平仓</b>：MACD 翻转反向 / EMA排列反转 / 止损</div>
          </div>
        </div>

        {/* ── Results ── */}
        <div>
          {!result ? (
            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 10 }}>
              <div className="empty-state">
                <div className="empty-state-icon">📊</div>
                <div>设置参数后点击运行回测</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>数据来源：Binance 公开 API</div>
              </div>
            </div>
          ) : (<>
            {/* Stats */}
            <div className="grid-3" style={{ marginBottom: 12 }}>
              {[
                { label: '总收益率', v: `${result.totalReturn >= 0 ? '+' : ''}${result.totalReturn.toFixed(2)}%`, c: result.totalReturn >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' },
                { label: '胜率',     v: `${result.winRate.toFixed(1)}%`,    c: result.winRate >= 50 ? 'var(--accent-green)' : 'var(--accent-red)' },
                { label: '总交易数', v: String(result.totalTrades),         c: 'var(--text-primary)' },
                { label: '盈亏比',   v: result.profitFactor.toFixed(2),     c: result.profitFactor >= 1.5 ? 'var(--accent-green)' : 'var(--accent-yellow)' },
                { label: '最大回撤', v: `-${result.maxDrawdown.toFixed(2)}%`,c: result.maxDrawdown > 20 ? 'var(--accent-red)' : 'var(--accent-yellow)' },
                { label: '综合评分', v: result.sharpe.toFixed(2),           c: result.sharpe >= 1 ? 'var(--accent-green)' : 'var(--text-secondary)' },
              ].map(({ label, v, c }) => (
                <div className="stat-card" key={label}>
                  <div className="stat-label">{label}</div>
                  <div className="stat-value" style={{ fontSize: 18, color: c }}>{v}</div>
                </div>
              ))}
            </div>

            {/* Charts */}
            <BacktestCharts {...result.chartData} />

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
