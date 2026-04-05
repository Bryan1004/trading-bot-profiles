'use client';
import { useState, useEffect, useCallback } from 'react';

interface IndicatorData {
  symbol: string;
  price: number;
  ema20: number;
  ema55: number;
  rsi: number;
  macdHist: number;
  macdDif: number;
  macdDea: number;
  ema20Slope: number;
  signal: 'LONG' | 'SHORT' | 'NONE';
  signalReason: string;
  conditions: {
    label: string;
    met: boolean | 'partial';
  }[];
  lastUpdated: string;
}

function computeEMA(data: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const ema = [data[0]];
  for (let i = 1; i < data.length; i++) {
    ema.push(data[i] * k + ema[i - 1] * (1 - k));
  }
  return ema;
}

function computeRSI(data: number[], period = 14): number[] {
  const rsi: number[] = [];
  for (let i = 0; i < period; i++) rsi.push(50);
  for (let i = period; i < data.length; i++) {
    let gains = 0, losses = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = data[j] - data[j - 1];
      if (diff > 0) gains += diff;
      else losses -= diff;
    }
    const rs = losses === 0 ? 100 : gains / losses;
    rsi.push(100 - 100 / (1 + rs));
  }
  return rsi;
}

function computeMACD(data: number[]) {
  const ema12 = computeEMA(data, 12);
  const ema26 = computeEMA(data, 26);
  const dif = ema12.map((v, i) => v - ema26[i]);
  const dea = computeEMA(dif, 9);
  const hist = dif.map((v, i) => v - dea[i]);
  return { dif, dea, hist };
}

function analyzeSignal(closes: number[]): IndicatorData['conditions'] {
  return [];
}

export default function HomePage() {
  const [botActive, setBotActive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<IndicatorData | null>(null);
  const [error, setError] = useState('');
  const [symbol] = useState('BTCUSDT');

  const fetchData = useCallback(async () => {
    try {
      setError('');
      const res = await fetch(
        `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=1h&limit=100`
      );
      if (!res.ok) throw new Error('Binance API error');
      const klines = await res.json();
      const closes: number[] = klines.map((k: unknown[]) => parseFloat(k[4] as string));
      const highs: number[] = klines.map((k: unknown[]) => parseFloat(k[2] as string));
      const lows: number[] = klines.map((k: unknown[]) => parseFloat(k[3] as string));

      const ema20Arr = computeEMA(closes, 20);
      const ema55Arr = computeEMA(closes, 55);
      const rsiArr = computeRSI(closes);
      const { dif, dea, hist } = computeMACD(closes);

      const last = closes.length - 1;
      const price = closes[last];
      const ema20 = ema20Arr[last];
      const ema55 = ema55Arr[last];
      const rsi = rsiArr[last];
      const macdHist = hist[last];
      const macdDif = dif[last];
      const macdDea = dea[last];
      const ema20Slope = ema20Arr[last] - ema20Arr[last - 3];

      // Determine signal
      const isBullTrend = ema20 > ema55 && ema20Slope > 0 && price >= ema20;
      const isBearTrend = ema20 < ema55 && ema20Slope < 0 && price <= ema20;
      const rsiBullPullback = rsi < 50;
      const rsiBearPullback = rsi > 50;
      const macdBullConf = hist[last] > hist[last - 1] || macdDif > macdDea;
      const macdBearConf = hist[last] < hist[last - 1] || macdDif < macdDea;

      let signal: 'LONG' | 'SHORT' | 'NONE' = 'NONE';
      let signalReason = '无信号：趋势或动能条件不满足';

      if (isBullTrend && rsiBullPullback && macdBullConf) {
        signal = 'LONG';
        signalReason = 'EMA多头排列 + RSI回调 < 50 + MACD动能确认';
      } else if (isBearTrend && rsiBearPullback && macdBearConf) {
        signal = 'SHORT';
        signalReason = 'EMA空头排列 + RSI反弹 > 50 + MACD下行确认';
      }

      const conditions = [
        { label: `EMA20 (${ema20.toFixed(0)}) > EMA55 (${ema55.toFixed(0)})`, met: ema20 > ema55 },
        { label: `EMA20 斜率 > 0 (${ema20Slope > 0 ? '+' : ''}${ema20Slope.toFixed(1)})`, met: ema20Slope > 0 },
        { label: `价格 ≥ EMA20 (${price.toFixed(0)})`, met: price >= ema20 },
        { label: `RSI < 50 (${rsi.toFixed(1)})`, met: rsi < 50 },
        { label: `MACD 动能增强`, met: macdBullConf },
      ];

      setData({
        symbol,
        price,
        ema20,
        ema55,
        rsi,
        macdHist,
        macdDif,
        macdDea,
        ema20Slope,
        signal,
        signalReason,
        conditions,
        lastUpdated: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      });
    } catch (e: unknown) {
      setError('数据获取失败，请检查网络');
    } finally {
      setLoading(false);
    }
  }, [symbol]);

  useEffect(() => {
    // Load bot state
    fetch('/api/settings')
      .then(r => r.json())
      .then(s => setBotActive(s.botActive ?? false))
      .catch(() => {});
    fetchData();
    const interval = setInterval(fetchData, 60000);
    return () => clearInterval(interval);
  }, [fetchData]);

  const toggleBot = async () => {
    const next = !botActive;
    setBotActive(next);
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botActive: next }),
    });
  };

  const signalColor = data?.signal === 'LONG' ? 'var(--accent-green)' : data?.signal === 'SHORT' ? 'var(--accent-red)' : 'var(--text-muted)';
  const signalIcon = data?.signal === 'LONG' ? '▲' : data?.signal === 'SHORT' ? '▼' : '—';

  return (
    <>
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h2>主页</h2>
            <p>EMA20 + EMA55 + RSI + MACD 趋势回调策略 · {symbol}</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {loading && <span className="spinner" />}
            {data && !loading && (
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                更新 {data.lastUpdated}
              </span>
            )}
            <label className="toggle-wrap">
              <label className="toggle">
                <input type="checkbox" checked={botActive} onChange={toggleBot} />
                <span className="toggle-slider" />
              </label>
              <span style={{ fontSize: '13px', color: botActive ? 'var(--accent-green)' : 'var(--text-secondary)', fontWeight: 500 }}>
                {botActive ? '运行中' : '已停止'}
              </span>
            </label>
          </div>
        </div>
        {error && (
          <div style={{ marginTop: 8, padding: '8px 12px', background: 'var(--accent-red-dim)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 7, fontSize: 12, color: 'var(--accent-red)' }}>
            ⚠ {error}
          </div>
        )}
      </div>

      {/* Signal Panel */}
      <div className="section">
        <div className="signal-main">
          <span className="signal-icon">{signalIcon}</span>
          <div style={{ flex: 1 }}>
            <div className="signal-direction" style={{ color: signalColor }}>
              {data?.signal === 'LONG' ? '做多信号' : data?.signal === 'SHORT' ? '做空信号' : '无信号'}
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

      {/* Stat Cards */}
      <div className="grid-4">
        {[
          { label: 'EMA 20', value: data ? data.ema20.toFixed(1) : '---', dot: data ? (data.ema20 > data.ema55 ? 'green' : 'red') : 'gray' },
          { label: 'EMA 55', value: data ? data.ema55.toFixed(1) : '---', dot: 'blue' },
          { label: 'RSI (14)', value: data ? data.rsi.toFixed(1) : '---', dot: data ? (data.rsi < 30 ? 'green' : data.rsi > 70 ? 'red' : 'yellow') : 'gray' },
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

      {/* Condition Checklist + MACD Detail */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">做多条件检查</div>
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
            { label: 'MACD DIF', value: data?.macdDif?.toFixed(4) ?? '---' },
            { label: 'MACD DEA', value: data?.macdDea?.toFixed(4) ?? '---' },
            { label: 'MACD Histogram', value: data?.macdHist?.toFixed(4) ?? '---' },
            { label: 'EMA20 斜率 (3H)', value: data ? `${data.ema20Slope > 0 ? '+' : ''}${data.ema20Slope.toFixed(2)}` : '---' },
            { label: 'EMA 分离度', value: data ? `${Math.abs(((data.ema20 - data.ema55) / data.ema55) * 100).toFixed(2)}%` : '---' },
          ].map(({ label, value }) => (
            <div className="indicator-row" key={label}>
              <span className="indicator-label">{label}</span>
              <span className="indicator-value">{value}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Strategy Rules Quick Reference */}
      <div className="card">
        <div className="card-header">策略规则</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-green)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 4 }}>
              <span>▲</span> 做多条件
            </div>
            {[
              'EMA20 > EMA55 且斜率 > 0',
              '价格 ≥ EMA20',
              'RSI < 50（回调）',
              'RSI 上穿 45 或 MACD 动能增强',
              '止损：入场 - 1.5~2%',
              'RSI ≥ 70 减仓，≥ 75 清仓',
            ].map(r => (
              <div key={r} style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '4px 0', borderBottom: '1px solid var(--border)', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                <span style={{ color: 'var(--text-muted)', marginTop: 1 }}>›</span>{r}
              </div>
            ))}
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-red)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 4 }}>
              <span>▼</span> 做空条件
            </div>
            {[
              'EMA20 < EMA55 且斜率 < 0',
              '价格 ≤ EMA20',
              'RSI > 50（反弹）',
              'RSI 下穿 55 或 MACD 动能减弱',
              '止损：入场 + 1.5~2%',
              'RSI ≤ 30 减仓，≤ 25 清仓',
            ].map(r => (
              <div key={r} style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '4px 0', borderBottom: '1px solid var(--border)', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                <span style={{ color: 'var(--text-muted)', marginTop: 1 }}>›</span>{r}
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
