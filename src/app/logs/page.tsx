'use client';
import { useState, useEffect, useCallback } from 'react';
import { globalCache } from '@/lib/cache';

interface Trade {
  execId: string;
  orderId: string;
  symbol: string;
  side: string;
  orderType: string;
  execPrice: number;
  execQty: number;
  execValue: number;
  execTime: number;
  closedSize: number;
  isMaker: boolean;
  execType: string;
  orderLinkId?: string;
}

interface PositionEvent {
  eventType: 'entry' | 'exit';
  timestamp: string;
  symbol: string;
  side: string;
  price: number;
  qty: number;
  slPrice?: number;
  tpPrice?: number;
  isPyramiding?: boolean;
  environment?: string;
  interval?: string;
  grade?: string;
  score?: number;
  indicators?: { ema20: number; ema55: number; rsi: number; macdDif: number; macdDea: number; deviation: number };
  entryPrice?: number;
  exitPrice?: number;
  pnl?: number;
  pnlPct?: number;
  exitReason?: string;
}

type TabType = 'exchange' | 'strategy';

export default function LogsPage() {
  const [trades, setTrades] = useState<Trade[]>(globalCache.logsTrades || []);
  const [events, setEvents] = useState<PositionEvent[]>([]);
  const [loading, setLoading] = useState(!globalCache.logsLoaded);
  const [error, setError] = useState('');
  const [symbol, setSymbol] = useState('');
  const [symbols, setSymbols] = useState<string[]>([]);
  const [limit, setLimit] = useState(100);
  const [hasMore, setHasMore] = useState(false);
  const [showFunding, setShowFunding] = useState(false);
  const [tab, setTab] = useState<TabType>('strategy');

  const fetchLogs = useCallback(async (currentLimit: number) => {
    if (!globalCache.logsLoaded) setLoading(true);
    try {
      const params = symbol ? `?symbol=${symbol}&limit=${currentLimit}` : `?limit=${currentLimit}`;
      const res = await fetch(`/api/trades${params}`);
      const json = await res.json();
      if (json.error) { setError(json.error); }
      else {
        const rev = [...(json.trades || [])].reverse();
        setTrades(rev); setHasMore((json.trades || []).length >= currentLimit); setError('');
        globalCache.logsTrades = rev; globalCache.logsLoaded = true;
      }
    } catch { setError('无法获取交易日志'); }
    finally { setLoading(false); }
  }, [symbol]);

  const fetchEvents = useCallback(async () => {
    try {
      const res = await fetch('/api/position-events?limit=200');
      const json = await res.json();
      if (json.events) setEvents(json.events.reverse());
    } catch {}
  }, []);

  useEffect(() => {
    fetchLogs(limit); fetchEvents();
    if (globalCache.dashboardSymbols) { setSymbols(globalCache.dashboardSymbols); }
    else if (!globalCache.logsSettingsLoaded) {
      fetch('/api/settings').then(r => r.json()).then(data => {
        if (Array.isArray(data.symbols) && data.symbols.length > 0) { setSymbols(data.symbols); globalCache.dashboardSymbols = data.symbols; }
        globalCache.logsSettingsLoaded = true;
      }).catch(() => {});
    }
  }, [fetchLogs, fetchEvents, limit]);

  const filteredTrades = showFunding ? trades : trades.filter(t => t.execType !== 'Funding' && t.execType !== 'Settle');
  const filteredEvents = symbol ? events.filter(e => e.symbol === symbol) : events;

  return (
    <>
      <div className="page-header">
        <div className="header-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div><h2>交易日志</h2><p>策略事件记录 & 交易所原始执行记录</p></div>
          <button className="btn btn-outline" onClick={() => { fetchLogs(limit); fetchEvents(); }} disabled={loading}>
            {loading ? <><span className="spinner" /> 刷新中</> : '🔄 刷新'}
          </button>
        </div>
      </div>

      {/* Tab */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 12 }}>
        <button className={`btn ${tab === 'strategy' ? 'btn-primary' : 'btn-outline'}`} style={{ fontSize: 12, padding: '6px 14px' }} onClick={() => setTab('strategy')}>📋 策略日志</button>
        <button className={`btn ${tab === 'exchange' ? 'btn-primary' : 'btn-outline'}`} style={{ fontSize: 12, padding: '6px 14px' }} onClick={() => setTab('exchange')}>📝 交易所原始</button>
      </div>

      {/* ── 策略日志 ── */}
      {tab === 'strategy' && (
        <div className="card">
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>策略开/平仓事件 ({filteredEvents.length} 条)</span>
            <select value={symbol} onChange={e => setSymbol(e.target.value)} style={{ fontSize: 12, padding: '5px 24px 5px 8px', borderRadius: 4, border: '1px solid var(--border)', background: 'var(--bg-secondary)', color: 'var(--text-primary)', fontWeight: 600, cursor: 'pointer', appearance: 'none' as any }}>
              <option value="">全部币种</option>
              {symbols.map(s => <option key={s} value={s}>{s.replace('USDT', '')}</option>)}
            </select>
          </div>
          <div className="data-table-wrap" style={{ maxHeight: 600, overflowY: 'auto' }}>
            <table className="data-table">
              <thead><tr>
                <th style={{ width: 80 }}>时间</th><th style={{ width: 55 }}>类型</th><th style={{ width: 60 }}>币种</th>
                <th style={{ width: 50 }}>方向</th><th style={{ width: 85 }}>价格</th><th style={{ width: 50 }}>数量</th>
                <th style={{ width: 50 }}>评分</th><th style={{ width: 130 }}>指标快照</th><th style={{ width: 90 }}>盈亏/原因</th>
              </tr></thead>
              <tbody>
                {filteredEvents.length === 0 ? (
                  <tr><td colSpan={9} style={{ textAlign: 'center', padding: '30px 0', color: 'var(--text-muted)' }}>暂无策略事件记录</td></tr>
                ) : filteredEvents.map((e, i) => {
                  const isEntry = e.eventType === 'entry';
                  const isLong = e.side === 'LONG' || e.side === 'Buy';
                  const gradeColor = e.grade === 'A' ? 'var(--accent-green)' : e.grade === 'B' ? '#3b82f6' : e.grade === 'C' ? '#f59e0b' : 'var(--accent-red)';
                  return (
                    <tr key={i}>
                      <td style={{ fontSize: 11, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{new Date(e.timestamp).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}</td>
                      <td>{isEntry ? (<span style={{ fontSize: 10, fontWeight: 600, padding: '2px 5px', borderRadius: 3, background: e.isPyramiding ? 'rgba(245,158,11,0.15)' : 'rgba(99,102,241,0.12)', color: e.isPyramiding ? '#f59e0b' : 'var(--accent-blue)' }}>{e.isPyramiding ? '🔺加仓' : '🆕建仓'}</span>) : (<span style={{ fontSize: 10, fontWeight: 600, padding: '2px 5px', borderRadius: 3, background: (e.pnl ?? 0) >= 0 ? 'rgba(34,197,94,0.12)' : 'rgba(239,68,68,0.12)', color: (e.pnl ?? 0) >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>✖️平仓</span>)}</td>
                      <td style={{ fontWeight: 600, fontSize: 12 }}>{e.symbol.replace('USDT', '')}</td>
                      <td style={{ color: isLong ? 'var(--accent-green)' : 'var(--accent-red)', fontWeight: 600 }}>{isLong ? '▲' : '▼'}</td>
                      <td style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12, fontWeight: 600 }}>${(isEntry ? e.price : e.exitPrice ?? e.price)?.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                      <td style={{ fontSize: 12 }}>{e.qty}</td>
                      <td>{isEntry && e.grade ? (<span style={{ fontWeight: 700, fontSize: 13, color: gradeColor }}>{e.grade}<span style={{ fontSize: 9, color: 'var(--text-muted)', marginLeft: 2 }}>{e.score ?? ''}</span></span>) : '—'}</td>
                      <td>{isEntry && e.indicators ? (<div style={{ fontSize: 10, lineHeight: 1.5, color: 'var(--text-secondary)' }}><span>EMA {e.indicators.ema20.toFixed(0)}/{e.indicators.ema55.toFixed(0)}</span><span style={{ marginLeft: 6 }}>RSI {e.indicators.rsi.toFixed(0)}</span><br /><span>偏离 {e.indicators.deviation.toFixed(2)}%</span><span style={{ marginLeft: 6 }}>MACD {e.indicators.macdDif > e.indicators.macdDea ? '📈' : '📉'}</span></div>) : <span style={{ color: 'var(--text-muted)' }}>—</span>}</td>
                      <td>{!isEntry ? (<div><div style={{ fontWeight: 600, fontSize: 12, color: (e.pnl ?? 0) >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>{(e.pnl ?? 0) >= 0 ? '+' : ''}{(e.pnl ?? 0).toFixed(2)}</div><div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{e.exitReason}</div></div>) : (<span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{e.environment || ''}</span>)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── 交易所原始 ── */}
      {tab === 'exchange' && (
        <div className="card">
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <select value={symbol} onChange={e => { setSymbol(e.target.value); setLimit(100); }} style={{ fontSize: 12, padding: '7px 24px 7px 8px', borderRadius: 4, border: '1px solid var(--border)', background: 'var(--bg-secondary)', color: 'var(--text-primary)', fontWeight: 600, cursor: 'pointer', appearance: 'none' as any }}>
                <option value="">全部币种</option>
                {symbols.map(s => <option key={s} value={s}>{s.replace('USDT', '')}</option>)}
              </select>
              <span>{filteredTrades.length} 笔</span>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-muted)', cursor: 'pointer' }}>
              <input type="checkbox" checked={showFunding} onChange={e => setShowFunding(e.target.checked)} style={{ accentColor: 'var(--accent-blue)' }} />显示资金费用
            </label>
          </div>
          {error && <div style={{ marginBottom: 16, padding: '10px 12px', background: 'var(--accent-red-dim)', borderRadius: 7, fontSize: 13, color: 'var(--accent-red)' }}>⚠ {error}</div>}
          <div className="data-table-wrap" style={{ minHeight: 400 }}>
            <table className="data-table">
              <thead><tr><th>时间</th><th>交易对</th><th>动作</th><th>周期</th><th>类型</th><th>价格</th><th>数量</th><th>成交额</th><th>费方</th></tr></thead>
              <tbody>
                {filteredTrades.length === 0 && !loading ? (
                  <tr><td colSpan={9} style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-muted)' }}>暂无成交记录</td></tr>
                ) : filteredTrades.map(t => {
                  const isBuy = t.side === 'Buy'; const isClose = t.closedSize > 0;
                  const isFunding = t.execType === 'Funding' || t.execType === 'Settle';
                  return (
                    <tr key={t.execId}>
                      <td style={{ fontSize: 11, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{new Date(t.execTime).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}</td>
                      <td style={{ fontWeight: 600, fontSize: 12 }}>{t.symbol.replace('USDT', '')}</td>
                      <td><div style={{ fontWeight: 600, color: isBuy ? 'var(--accent-green)' : 'var(--accent-red)' }}>{isFunding ? '⚙️' : isBuy ? '▲ 买' : '▼ 卖'}</div><div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{t.orderLinkId?.includes('_SVR_') ? '☁️' : t.orderLinkId?.includes('_LOC_') ? '💻' : '📱'}</div></td>
                      <td style={{ fontSize: 12 }}>{(() => { const m = (t.orderLinkId ?? '').match(/_(15m|30m|1h|2h|4h|6h|12h|1d|1w)_/i); return m ? m[1] : '-'; })()}</td>
                      <td><span style={{ padding: '2px 6px', borderRadius: 4, fontSize: 10, background: isClose ? 'rgba(59,130,246,0.15)' : 'var(--bg-hover)', color: isClose ? '#3b82f6' : 'var(--text-secondary)' }}>{isFunding ? '资金费' : `${t.orderType} ${isClose ? '平' : '开'}`}</span></td>
                      <td className="td-primary">${t.execPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                      <td>{t.execQty}</td>
                      <td style={{ color: 'var(--text-muted)' }}>${t.execValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                      <td style={{ color: 'var(--text-muted)', fontSize: 11 }}>{t.isMaker ? 'M' : 'T'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {hasMore && !loading && (<div style={{ padding: '16px', textAlign: 'center', borderTop: '1px solid var(--border)' }}><button className="btn btn-outline" onClick={() => setLimit(prev => prev + 100)}>📂 加载更多</button></div>)}
        </div>
      )}
    </>
  );
}
