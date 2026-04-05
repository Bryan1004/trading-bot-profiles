'use client';
import { useState, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import type { CandlePoint, LinePoint, HistPoint, TradeMarker } from '@/components/BacktestCharts';
const BacktestCharts = dynamic(() => import('@/components/BacktestCharts'), { ssr: false });

// ══════════════════════════════════════════════════════════════════════════════
//  策略（与回测完全一致）：
//    做多信号：EMA20 > EMA55（多头排列）+ MACD 金叉（DIF 上穿 DEA）
//    做空信号：EMA20 < EMA55（空头排列）+ MACD 死叉（DIF 下穿 DEA）
//    无信号：以上条件不满足
// ══════════════════════════════════════════════════════════════════════════════

interface IndicatorData {
  symbol: string;
  price: number;
  ema20: number;
  ema55: number;
  rsi: number;
  macdHist: number;
  macdDif: number;
  macdDea: number;
  macdGolden: boolean;
  macdDeath: boolean;
  signal: 'LONG' | 'SHORT' | 'NONE';
  signalReason: string;
  conditions: { label: string; met: boolean | 'partial' }[];
  lastUpdated: string;
}

interface BalanceCoin {
  coin: string;
  equity: number;
  walletBalance: number;
  usdValue: number;
}
interface BalanceData {
  exchange: string;
  environment: 'LIVE' | 'DEMO';
  isDemo: boolean;
  totalEquity: number;
  totalWalletBalance: number;
  totalUnrealisedPnl: number;
  coins: BalanceCoin[];
}

interface ChartData {
  candles: CandlePoint[]; ema20: LinePoint[]; ema55: LinePoint[];
  rsi: LinePoint[]; macdHist: HistPoint[]; macdDif: LinePoint[]; macdDea: LinePoint[];
  markers: TradeMarker[];
}

// ── Indicator helpers ──────────────────────────────────────────────────────────
function computeEMA(data: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out = [data[0]];
  for (let i = 1; i < data.length; i++) out.push(data[i] * k + out[i - 1] * (1 - k));
  return out;
}
function computeRSI(data: number[], period = 14): number[] {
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
function computeMACD(data: number[]) {
  const dif = computeEMA(data, 12).map((v, i) => v - computeEMA(data, 26)[i]);
  const dea = computeEMA(dif, 9);
  return { dif, dea, hist: dif.map((v, i) => v - dea[i]) };
}

// ── Eye icon components ────────────────────────────────────────────────────────
function EyeOpen() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
      <circle cx="12" cy="12" r="3"/>
    </svg>
  );
}
function EyeOff() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
      <line x1="1" y1="1" x2="23" y2="23"/>
    </svg>
  );
}

export default function HomePage() {
  const [botActive, setBotActive]   = useState(false);
  const [loading, setLoading]       = useState(true);
  const [data, setData]             = useState<IndicatorData | null>(null);
  const [error, setError]           = useState('');
  const [symbol]                    = useState('BTCUSDT');
  const [balance, setBalance]         = useState<BalanceData | null>(null);
  const [balanceError, setBalanceError]     = useState('');
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [showBalance, setShowBalance]       = useState(false);
  const [toggleLoading, setToggleLoading]   = useState(false);
  const [toggleError, setToggleError]       = useState('');
  const [chartData, setChartData]           = useState<ChartData | null>(null);
  const [realTradesLoaded, setRealTradesLoaded] = useState(false);

  const fetchBalance = useCallback(async () => {
    setBalanceLoading(true);
    try {
      const res = await fetch('/api/balance');
      const json = await res.json();
      if (json.error) { setBalanceError(json.error); setBalance(null); }
      else { setBalance(json); setBalanceError(''); }
    } catch {
      setBalanceError('余额获取失败');
    } finally {
      setBalanceLoading(false);
    }
  }, []);

  // ── 真实成交记录 → K 线图 Markers ──────────────────────────────────────────
  const fetchTrades = useCallback(async () => {
    try {
      const res  = await fetch(`/api/trades?symbol=${symbol}&limit=100`);
      const json = await res.json();
      if (json.error || !Array.isArray(json.trades)) return;

      const markers: TradeMarker[] = (json.trades as {
        execTime: number; side: string; execPrice: number; closedSize: number;
      }[]).map(t => {
        const aligned = Math.floor(t.execTime / 1000 / 3600) * 3600; // 对齐到小时
        const isClose = t.closedSize > 0;
        const isBuy   = t.side === 'Buy';
        return {
          time:     aligned,
          position: isBuy ? ('belowBar' as const) : ('aboveBar' as const),
          shape:    isBuy ? ('arrowUp'  as const) : ('arrowDown' as const),
          color:    isClose ? '#3b82f6'
                    : isBuy ? '#22c55e' : '#ef4444',
          text:     isClose
            ? `出@${t.execPrice.toLocaleString()}`
            : isBuy ? `多@${t.execPrice.toLocaleString()}` : `空@${t.execPrice.toLocaleString()}`,
          size: 1,
        };
      });

      setRealTradesLoaded(true);
      setChartData(prev => prev ? { ...prev, markers } : null);
    } catch { /* 拉取失败不影响其他展示 */ }
  }, [symbol]);

  const fetchData = useCallback(async () => {
    try {
      setError('');
      const res = await fetch(
        `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=1h&limit=200`
      );
      if (!res.ok) throw new Error('Binance API error');
      const klines = await res.json();

      const ts: number[]     = klines.map((k: unknown[]) => Math.floor((k[0] as number) / 1000));
      const opens: number[]  = klines.map((k: unknown[]) => parseFloat(k[1] as string));
      const highs: number[]  = klines.map((k: unknown[]) => parseFloat(k[2] as string));
      const lows: number[]   = klines.map((k: unknown[]) => parseFloat(k[3] as string));
      const closes: number[] = klines.map((k: unknown[]) => parseFloat(k[4] as string));

      const e20Arr = computeEMA(closes, 20);
      const e55Arr = computeEMA(closes, 55);
      const rsiArr = computeRSI(closes);
      const { dif, dea, hist } = computeMACD(closes);

      const last = closes.length - 1;
      const prev = last - 1;

      const price    = closes[last];
      const ema20    = e20Arr[last];
      const ema55    = e55Arr[last];
      const rsi      = rsiArr[last];
      const macdHist = hist[last];
      const macdDif  = dif[last];
      const macdDea  = dea[last];

      // ── 与回测完全一致的信号判断 ───────────────────────────────────────────
      const bullTrend  = ema20 > ema55;
      const bearTrend  = ema20 < ema55;
      const macdGolden = dif[prev] < dea[prev] && dif[last] >= dea[last];
      const macdDeath  = dif[prev] > dea[prev] && dif[last] <= dea[last];

      let signal: 'LONG' | 'SHORT' | 'NONE' = 'NONE';
      let signalReason = '无信号：趋势与MACD叉向不匹配';

      if (bullTrend && macdGolden) {
        signal = 'LONG';
        signalReason = 'EMA多头排列 + MACD 金叉（DIF 上穿 DEA）';
      } else if (bearTrend && macdDeath) {
        signal = 'SHORT';
        signalReason = 'EMA空头排列 + MACD 死叉（DIF 下穿 DEA）';
      } else if (bullTrend && !macdGolden) {
        signalReason = `多头排列，等待 MACD 金叉（DIF=${macdDif.toFixed(1)} DEA=${macdDea.toFixed(1)})`;
      } else if (bearTrend && !macdDeath) {
        signalReason = `空头排列，等待 MACD 死叉（DIF=${macdDif.toFixed(1)} DEA=${macdDea.toFixed(1)})`;
      }

      const conditions = [
        { label: `EMA20 (${ema20.toFixed(0)}) > EMA55 (${ema55.toFixed(0)}) — 多头排列`, met: bullTrend },
        { label: `EMA20 < EMA55 — 空头排列（做空用）`, met: bearTrend },
        { label: `MACD 金叉：DIF 上穿 DEA（本根 K 线）`, met: macdGolden },
        { label: `MACD 死叉：DIF 下穿 DEA（本根 K 线）`, met: macdDeath },
        { label: `MACD DIF (${macdDif.toFixed(2)}) 与 DEA (${macdDea.toFixed(2)}) 差值`, met: (Math.abs(macdDif - macdDea) > 0 ? 'partial' : false) as boolean | 'partial' },
      ];

      setData({
        symbol, price, ema20, ema55, rsi,
        macdHist, macdDif, macdDea,
        macdGolden, macdDeath,
        signal, signalReason, conditions,
        lastUpdated: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      });

      // Markers 由 fetchTrades 独立提供，这里不模拟

      // ── 构建图表基础数据（Markers 单独由 fetchTrades 提供） ───────────────────
      setChartData(prev => ({
        candles:  klines.map((_: unknown, i: number) => ({ time: ts[i], open: opens[i], high: highs[i], low: lows[i], close: closes[i] })),
        ema20:    e20Arr.map((v, i) => ({ time: ts[i], value: v })),
        ema55:    e55Arr.map((v, i) => ({ time: ts[i], value: v })),
        rsi:      rsiArr.map((v, i) => ({ time: ts[i], value: v })),
        macdHist: hist.map((v, i)   => ({ time: ts[i], value: v, color: v >= 0 ? 'rgba(34,197,94,0.8)' : 'rgba(239,68,68,0.8)' })),
        macdDif:  dif.map((v, i)    => ({ time: ts[i], value: v })),
        macdDea:  dea.map((v, i)    => ({ time: ts[i], value: v })),
        markers:  prev?.markers ?? [],  // 保留真实成交记录
      }));

    } catch {
      setError('数据获取失败，请检查网络');
    } finally {
      setLoading(false);
    }
  }, [symbol]);

  useEffect(() => {
    fetch('/api/settings')
      .then(r => r.json())
      .then(s => setBotActive(s.botActive ?? false))
      .catch(() => {});
    fetchData();
    fetchBalance();
    fetchTrades();
    const iv1 = setInterval(fetchData,    60_000);
    const iv2 = setInterval(fetchBalance, 60_000);
    const iv3 = setInterval(fetchTrades,  60_000);
    return () => { clearInterval(iv1); clearInterval(iv2); clearInterval(iv3); };
  }, [fetchData, fetchBalance, fetchTrades]);

  const toggleBot = async () => {
    const next = !botActive;

    // ── 关闭：无需验证，直接保存 ─────────────────────────────────────────────
    if (!next) {
      setBotActive(false);
      setToggleError('');
      await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botActive: false }),
      });
      return;
    }

    // ── 开启：先验证 API Key 是否可用 ────────────────────────────────────────
    setToggleLoading(true);
    setToggleError('');
    try {
      // 1. 检查设置项是否完整
      const settingsRes = await fetch('/api/settings');
      const settings = await settingsRes.json();

      if (!settings.exchange) {
        setToggleError('请先在设置页选择交易所');
        return;
      }
      if (!settings.apiKey || settings.apiKey.includes('****')) {
        setToggleError('请先在设置页填写 API Key');
        return;
      }

      // 2. 实际验证 API Key（调用余额接口，自动识别 LIVE/DEMO）
      const balRes = await fetch('/api/balance');
      const balJson = await balRes.json();

      if (balJson.error) {
        setToggleError(`API Key 验证失败：${balJson.error}`);
        // 同步更新余额面板的错误状态
        setBalanceError(balJson.error);
        setBalance(null);
        return;
      }

      // 3. 验证通过 → 更新余额数据 + 启动机器人
      setBalance(balJson);
      setBalanceError('');
      setBotActive(true);
      await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botActive: true }),
      });
    } catch {
      setToggleError('验证时网络错误，请稍后重试');
    } finally {
      setToggleLoading(false);
    }
  };

  const signalColor = data?.signal === 'LONG'  ? 'var(--accent-green)'
                    : data?.signal === 'SHORT' ? 'var(--accent-red)'
                    : 'var(--text-muted)';
  const signalIcon  = data?.signal === 'LONG'  ? '▲'
                    : data?.signal === 'SHORT' ? '▼'
                    : '—';

  return (
    <>
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h2>主页</h2>
            <p>策略：EMA20/55 多空排列 + MACD 金叉/死叉 · {symbol} · 1H</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {loading && <span className="spinner" />}
            {data && !loading && (
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                更新 {data.lastUpdated} · 每60s刷新
              </span>
            )}
            <label className="toggle-wrap">
              <label className="toggle" style={{ opacity: toggleLoading ? 0.5 : 1 }}>
                <input type="checkbox" checked={botActive} onChange={toggleBot} disabled={toggleLoading} />
                <span className="toggle-slider" />
              </label>
              <span style={{ fontSize: '13px', color: botActive ? 'var(--accent-green)' : 'var(--text-secondary)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: 5 }}>
                {toggleLoading
                  ? <><span className="spinner" style={{ width: 12, height: 12 }} /> 验证中...</>
                  : botActive ? '运行中' : '已停止'
                }
              </span>
            </label>
          </div>
        </div>
        {error && (
          <div style={{ marginTop: 8, padding: '8px 12px', background: 'var(--accent-red-dim)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 7, fontSize: 12, color: 'var(--accent-red)' }}>
            ⚠ {error}
          </div>
        )}
        {toggleError && (
          <div style={{ marginTop: 8, padding: '8px 12px', background: 'var(--accent-red-dim)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 7, fontSize: 12, color: 'var(--accent-red)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>🔒</span>
            <span><b>无法启动：</b>{toggleError}</span>
          </div>
        )}
      </div>

      {/* ── 余额卡片 ── */}
      <div className="card" style={{ marginBottom: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: showBalance ? 14 : 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>💼 钱包余额</span>
            {balance && (
              <span style={{
                fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 4,
                background: balance.isDemo ? 'rgba(234,179,8,0.15)' : 'rgba(34,197,94,0.15)',
                color: balance.isDemo ? 'var(--accent-yellow, #eab308)' : 'var(--accent-green)',
                border: `1px solid ${balance.isDemo ? 'rgba(234,179,8,0.3)' : 'rgba(34,197,94,0.3)'}`,
                letterSpacing: '0.05em',
              }}>
                {balance.environment}
              </span>
            )}
            {balanceLoading && <span className="spinner" style={{ width: 12, height: 12 }} />}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {balanceError && <span style={{ fontSize: 11, color: 'var(--accent-red)' }}>⚠ {balanceError}</span>}
            <button
              onClick={() => setShowBalance(v => !v)}
              style={{ background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 8px', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 }}
            >
              {showBalance ? <EyeOpen /> : <EyeOff />}
              {showBalance ? '隐藏' : '查看'}
            </button>
          </div>
        </div>

        {showBalance && (
          balance ? (
            <div>
              {/* 总览行 */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 14 }}>
                {[
                  { label: '总净值 (USDT)', value: `$${balance.totalEquity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` },
                  { label: '钱包余额 (USDT)', value: `$${balance.totalWalletBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` },
                  { label: '未实现盈亏', value: `${balance.totalUnrealisedPnl >= 0 ? '+' : ''}$${balance.totalUnrealisedPnl.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, color: balance.totalUnrealisedPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' },
                ].map(({ label, value, color }) => (
                  <div key={label} style={{ background: 'var(--bg-hover)', borderRadius: 8, padding: '10px 12px' }}>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>{label}</div>
                    <div style={{ fontSize: 16, fontWeight: 700, fontFamily: 'JetBrains Mono, monospace', color: color ?? 'var(--text-primary)' }}>{value}</div>
                  </div>
                ))}
              </div>
              {/* 各币种 */}
              {balance.coins.length > 0 && (
                <div style={{ overflowX: 'auto' }}>
                  <table className="data-table">
                    <thead><tr><th>币种</th><th>余额</th><th>净值</th><th>USD 估值</th></tr></thead>
                    <tbody>
                      {balance.coins.map(c => (
                        <tr key={c.coin}>
                          <td style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{c.coin}</td>
                          <td>{c.walletBalance.toFixed(4)}</td>
                          <td>{c.equity.toFixed(4)}</td>
                          <td className="td-primary">${c.usdValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '8px 0' }}>
              {balanceError ? balanceError : '加载中...'}
            </div>
          )
        )}
      </div>

      {/* ── 信号面板 ── */}
      <div className="section">
        <div className="signal-main">
          <span className="signal-icon">{signalIcon}</span>
          <div style={{ flex: 1 }}>
            <div className="signal-direction" style={{ color: signalColor }}>
              {data?.signal === 'LONG'  ? '做多信号'
               : data?.signal === 'SHORT' ? '做空信号'
               : '无信号'}
            </div>
            <div className="signal-reason">{data?.signalReason ?? '加载中...'}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 20, fontWeight: 700, fontFamily: 'JetBrains Mono, monospace', color: 'var(--text-primary)' }}>
              {data ? `$${data.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '---'}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>BTC/USDT · 1H</div>
          </div>
        </div>
      </div>

      {/* ── K 线图（实时策略信号图） ── */}
      {chartData && <BacktestCharts {...chartData} />}

      {/* ── 指标卡片 ── */}
      <div className="grid-4">
        {[
          { label: 'EMA 20',    value: data ? data.ema20.toFixed(1)    : '---', dot: data ? (data.ema20 > data.ema55 ? 'green' : 'red') : 'gray' },
          { label: 'EMA 55',    value: data ? data.ema55.toFixed(1)    : '---', dot: 'blue' },
          { label: 'RSI (14)',  value: data ? data.rsi.toFixed(1)      : '---', dot: data ? (data.rsi < 30 ? 'green' : data.rsi > 70 ? 'red' : 'yellow') : 'gray' },
          { label: 'MACD Hist', value: data ? data.macdHist.toFixed(2) : '---', dot: data ? (data.macdHist > 0 ? 'green' : 'red') : 'gray' },
        ].map(({ label, value, dot }) => (
          <div className="stat-card" key={label}>
            <div className="stat-label">
              <span className={`indicator-dot dot-${dot}`} />
              {label}
            </div>
            <div className="stat-value" style={{ fontSize: 18 }}>{value}</div>
          </div>
        ))}
      </div>

      {/* ── 条件检查 + 指标详情 ── */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">信号条件检查</div>
          <div className="condition-list">
            {data ? data.conditions.map((c, i) => (
              <div key={i} className={`condition-item ${c.met === true ? 'met' : c.met === 'partial' ? 'partial' : 'unmet'}`}>
                <div className={`check-icon ${c.met === true ? 'met' : c.met === 'partial' ? 'partial' : 'unmet'}`}>
                  {c.met === true ? '✓' : c.met === 'partial' ? '~' : '×'}
                </div>
                {c.label}
              </div>
            )) : Array(5).fill(null).map((_, i) => (
              <div key={i} className="condition-item unmet">
                <div className="check-icon unmet">·</div>
                <span style={{ color: 'var(--text-muted)' }}>加载中...</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-header">指标详情</div>
          {[
            { label: 'MACD DIF',       value: data?.macdDif?.toFixed(4)  ?? '---' },
            { label: 'MACD DEA',       value: data?.macdDea?.toFixed(4)  ?? '---' },
            { label: 'MACD Histogram', value: data?.macdHist?.toFixed(4) ?? '---' },
            { label: 'MACD 金叉（本根）', value: data ? (data.macdGolden ? '✅ 是' : '❌ 否') : '---' },
            { label: 'MACD 死叉（本根）', value: data ? (data.macdDeath  ? '✅ 是' : '❌ 否') : '---' },
            { label: 'EMA 分离度',      value: data ? `${Math.abs(((data.ema20 - data.ema55) / data.ema55) * 100).toFixed(2)}%` : '---' },
          ].map(({ label, value }) => (
            <div className="indicator-row" key={label}>
              <span className="indicator-label">{label}</span>
              <span className="indicator-value">{value}</span>
            </div>
          ))}
        </div>
      </div>

      {/* ── 策略规则说明 ── */}
      <div className="card">
        <div className="card-header">📌 当前策略规则（与回测一致）</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-green)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 4 }}>
              <span>▲</span> 做多信号
            </div>
            {[
              'EMA20 > EMA55（多头排列）',
              'MACD 金叉：DIF 上穿 DEA',
              '平仓：MACD 死叉 / EMA变空头排列 / 止损',
            ].map(r => (
              <div key={r} style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '4px 0', borderBottom: '1px solid var(--border)', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                <span style={{ color: 'var(--text-muted)', marginTop: 1 }}>›</span>{r}
              </div>
            ))}
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-red)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 4 }}>
              <span>▼</span> 做空信号
            </div>
            {[
              'EMA20 < EMA55（空头排列）',
              'MACD 死叉：DIF 下穿 DEA',
              '平仓：MACD 金叉 / EMA变多头排列 / 止损',
            ].map(r => (
              <div key={r} style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '4px 0', borderBottom: '1px solid var(--border)', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                <span style={{ color: 'var(--text-muted)', marginTop: 1 }}>›</span>{r}
              </div>
            ))}
          </div>
        </div>
        <div style={{ marginTop: 12, padding: '8px 10px', background: 'var(--bg-hover)', borderRadius: 6, fontSize: 11, color: 'var(--text-muted)' }}>
          ⚠ MACD 金叉/死叉为瞬时信号（仅在叉发生当根K线为真），下一根K线若DIF/DEA位置未变则不算新叉。实盘请配合回测页确认信号质量。
        </div>
      </div>
    </>
  );
}
