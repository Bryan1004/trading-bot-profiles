'use client';
import { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import type { CandlePoint, LinePoint, HistPoint, TradeMarker } from '@/components/BacktestCharts';

const BacktestCharts = dynamic(() => import('@/components/BacktestCharts'), { ssr: false });

import { runBacktest, DEFAULT_PARAMS } from '@/lib/strategy/backtest';
import type { BacktestParams, BacktestResult, TradeLog, BacktestChartData } from '@/lib/strategy/backtest';

const DEF: BacktestParams = { ...DEFAULT_PARAMS };

// ── Page ───────────────────────────────────────────────────────────────────────
export default function BacktestPage() {
  const [p, setP]           = useState<BacktestParams>(DEF);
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

  const set = (k: keyof BacktestParams, v: string | number) => setP(prev => ({ ...prev, [k]: v }));

  const run = async () => {
    setLoading(true); setError(''); setResult(null);
    try {
      // 通过服务端代理获取 K 线（避免浏览器端 CORS/超时问题）
      const params = new URLSearchParams({
        exchange, symbol: p.symbol, interval: p.interval, limit: String(p.limit)
      });
      if (p.startTime) { const ts = new Date(p.startTime).getTime(); if (!isNaN(ts)) params.set('start', String(ts)); }
      if (p.endTime) { const ts = new Date(p.endTime).getTime(); if (!isNaN(ts)) params.set('end', String(ts)); }
      const res = await fetch(`/api/klines?${params}`);
      if (!res.ok) throw new Error(`K线获取失败: ${res.status}`);
      const json = await res.json();
      const klines = (json.klines as any[]).map((k: any) => [k.time, k.open, k.high, k.low, k.close, k.volume] as number[]);
      setResult(runBacktest(klines, p));
    } catch (e: unknown) { setError(e instanceof Error ? e.message : '未知错误'); }
    finally { setLoading(false); }
  };

  const F = ({ label, k, step = 1, type = 'number' }: { label: string; k: keyof BacktestParams; step?: number; type?: string }) => (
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
