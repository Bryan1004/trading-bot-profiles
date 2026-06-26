'use client';
import { useState, useEffect, useCallback, useMemo } from 'react';
import React from 'react';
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
  orderId?: string;
  createdTime?: number;
}

interface Condition {
  label: string;
  met: boolean;
  weight: number;
}
interface Indicators {
  ema20: number; ema55: number; rsi: number;
  macdDif: number; macdDea: number; price: number;
  macdHist?: number;
}
interface TradeReport {
  orderId: string;
  symbol: string;
  side: 'Buy' | 'Sell';
  qty: number;
  avgEntryPrice: number;
  avgExitPrice: number;
  closedPnl: number;
  pnlPct: number;
  entryTime: string;
  exitTime: string;
  entryTs: number;
  exitTs: number;
  interval: string;
  entryGrade: 'A' | 'B' | 'C' | 'D' | 'N/A';
  entryScore: number;
  entrySummary: string;
  entryConditions: Condition[];
  entryIndicators: Indicators;
  exitConditions: string[];
  exitIndicators: Indicators;
  verdict: string;
  verdictColor: string;
  verdictReason: string;
}

type TabType = 'exchange' | 'strategy';

const GRADE_COLOR: Record<string, string> = {
  A: '#22c55e', B: '#3b82f6', C: '#f59e0b', D: '#ef4444', 'N/A': '#6b7280',
};
const GRADE_BG: Record<string, string> = {
  A: 'rgba(34,197,94,0.15)', B: 'rgba(59,130,246,0.15)', C: 'rgba(245,158,11,0.15)', D: 'rgba(239,68,68,0.15)', 'N/A': 'rgba(107,114,128,0.1)',
};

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

  // Event row expand + report caching
  const [expandedEvents, setExpandedEvents] = useState<Set<number>>(new Set());
  const [reportCache, setReportCache] = useState<Record<string, TradeReport[]>>({});

  const toggleEvent = async (idx: number) => {
    setExpandedEvents(prev => {
      const next = new Set(prev);
      if (next.has(idx)) { next.delete(idx); return next; }
      next.add(idx);

      // Fetch report for this symbol if not cached
      const ev = events[idx];
      if (ev && ev.symbol && !reportCache[ev.symbol]) {
        const now = Date.now();
        fetch(`/api/report?symbol=${ev.symbol}&startTime=${now - 30*86400000}&endTime=${now}&env=DEMO`)
          .then(r => r.json())
          .then(json => {
            if (json.trades) {
              setReportCache(prev2 => ({ ...prev2, [ev.symbol]: json.trades }));
            }
          }).catch(() => {});
      }
      return next;
    });
  };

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
      if (json.events) setEvents(json.events.sort((a: PositionEvent, b: PositionEvent) => (b.createdTime || 0) - (a.createdTime || 0)));
    } catch {}
  }, []);

  useEffect(() => {
    fetchLogs(limit); fetchEvents();
    if (globalCache.dashboardSymbols && globalCache.dashboardSymbols.length > 0) {
      setSymbols(globalCache.dashboardSymbols);
    } else if (!globalCache.logsSettingsLoaded) {
      fetch('/api/settings').then(r => r.json()).then(data => {
        const syms = Array.isArray(data.symbols) && data.symbols.length > 0
          ? data.symbols
          : ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT'];
        setSymbols(syms);
        globalCache.dashboardSymbols = syms;
        globalCache.logsSettingsLoaded = true;
      }).catch(() => {
        const fallback = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT'];
        setSymbols(fallback);
        globalCache.dashboardSymbols = fallback;
      });
    }
  }, [fetchLogs, fetchEvents, limit]);

  const filteredTrades = showFunding ? trades : trades.filter(t => t.execType !== 'Funding' && t.execType !== 'Settle');
  const filteredEvents = symbol ? events.filter(e => e.symbol === symbol) : events;

  const signalSummary = useMemo(() => {
    const entries = events.filter(e => e.eventType === 'entry');
    const exits = events.filter(e => e.eventType === 'exit');
    const winExits = exits.filter(e => (e.pnl ?? 0) > 0);
    const lossExits = exits.filter(e => (e.pnl ?? 0) < 0);
    const gradeDist: Record<string, number> = {};
    for (const e of entries) {
      const g = e.grade || '?';
      gradeDist[g] = (gradeDist[g] || 0) + 1;
    }
    const sortedGrades = Object.entries(gradeDist).sort((a, b) => b[1] - a[1]);
    return {
      totalEntries: entries.length,
      totalExits: exits.length,
      winExits: winExits.length,
      lossExits: lossExits.length,
      gradeDist: sortedGrades,
    };
  }, [events]);

  return (
    <>
      <div className="page-header">
        <div className="header-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div><h2>📝 交易记录</h2><p>策略事件 & 交易所原始成交 · 展开可查看每笔交易分析报告</p></div>
          <button className="btn btn-outline" onClick={() => { fetchLogs(limit); fetchEvents(); }} disabled={loading}>
            {loading ? <><span className="spinner" /> 刷新中</> : '🔄 刷新'}
          </button>
        </div>
      </div>

      {/* Tab */}
      <div className="tab-bar" style={{ marginBottom: 12, display: 'inline-flex' }}>
        <button
          className={`tab-btn ${tab === 'strategy' ? 'active' : ''}`}
          style={{ flex: 'none', whiteSpace: 'nowrap', ...(tab === 'strategy' ? { background: 'var(--accent-blue)', color: '#fff' } : {}) }}
          onClick={() => setTab('strategy')}
        >📋 策略日志</button>
        <button
          className={`tab-btn ${tab === 'exchange' ? 'active' : ''}`}
          style={{ flex: 'none', whiteSpace: 'nowrap', ...(tab === 'exchange' ? { background: 'var(--accent-blue)', color: '#fff' } : {}) }}
          onClick={() => setTab('exchange')}
        >📝 交易所原始</button>
      </div>

      {/* ── 策略日志 ── */}
      {tab === 'strategy' && (
        <>
          {signalSummary.totalEntries > 0 && (
            <div className="card" style={{ marginBottom: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(100px, 1fr))', gap: 0 }}>
                <div style={{ padding: '12px 14px', textAlign: 'center', borderRight: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 4 }}>总信号</div>
                  <div style={{ fontSize: 18, fontWeight: 700, fontFamily: 'JetBrains Mono, monospace' }}>{signalSummary.totalEntries}</div>
                </div>
                <div style={{ padding: '12px 14px', textAlign: 'center', borderRight: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 4 }}>已平仓</div>
                  <div style={{ fontSize: 18, fontWeight: 700, fontFamily: 'JetBrains Mono, monospace' }}>{signalSummary.totalExits}</div>
                </div>
                <div style={{ padding: '12px 14px', textAlign: 'center', borderRight: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 4 }}>胜/负</div>
                  <div style={{ fontSize: 18, fontWeight: 700, fontFamily: 'JetBrains Mono, monospace', color: signalSummary.winExits >= signalSummary.lossExits ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                    {signalSummary.winExits}/{signalSummary.lossExits}
                  </div>
                </div>
                <div style={{ padding: '12px 14px', textAlign: 'center', borderRight: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 4 }}>胜率</div>
                  <div style={{ fontSize: 18, fontWeight: 700, fontFamily: 'JetBrains Mono, monospace', color: signalSummary.totalExits > 0 && (signalSummary.winExits / signalSummary.totalExits) > 0.5 ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                    {signalSummary.totalExits > 0 ? `${(signalSummary.winExits / signalSummary.totalExits * 100).toFixed(0)}%` : '-'}
                  </div>
                </div>
                <div style={{ padding: '12px 14px', textAlign: 'center' }}>
                  <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 4 }}>Grade分布</div>
                  <div style={{ fontSize: 12, fontFamily: 'JetBrains Mono, monospace' }}>
                    {signalSummary.gradeDist.map(([g, c], i) => (
                      <span key={g} style={{ marginRight: 6 }}>
                        <span style={{ fontWeight: 700, color: g === 'A' ? 'var(--accent-green)' : g === 'B' ? '#3b82f6' : g === 'C' ? '#f59e0b' : 'var(--accent-red)' }}>{g}</span>
                        <span style={{ color: 'var(--text-muted)' }}>{c}</span>
                        {i < signalSummary.gradeDist.length - 1 ? ' · ' : ''}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="card">
            <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <select className="form-select" value={symbol} onChange={e => setSymbol(e.target.value)}
                  style={{ width: 'auto', fontSize: 12, padding: '6px 32px 6px 12px', height: 'auto', cursor: 'pointer' }}>
                  <option value="">全部币种</option>
                  {symbols.map(s => <option key={s} value={s}>{s.replace('USDT', '')}</option>)}
                </select>
                <span>策略开/平仓事件 ({filteredEvents.length} 条) · 点击 ▶ 展开分析报告</span>
              </div>
            </div>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead><tr>
                  <th style={{ width: 24 }}></th>
                  <th style={{ width: 90, paddingRight: 6 }}>时间</th><th style={{ width: 55 }}>类型</th><th style={{ width: 70 }}>币种</th>
                  <th style={{ width: 70 }}>方向</th><th style={{ width: 95 }}>执行价格</th><th style={{ width: 50 }}>数量</th>
                  <th style={{ width: 50 }}>评分</th><th style={{ width: 130 }}>指标快照</th><th style={{ width: 95 }}>盈亏/原因</th>
                </tr></thead>
                <tbody>
                  {filteredEvents.length === 0 ? (
                    <tr><td colSpan={10} style={{ textAlign: 'center', padding: '30px 0', color: 'var(--text-muted)' }}>暂无策略事件记录</td></tr>
                  ) : filteredEvents.map((e, i) => {
                    const isEntry = e.eventType === 'entry';
                    const isLongRaw = e.side === 'LONG' || e.side === 'Buy';
                    const isLong = isEntry ? isLongRaw : !isLongRaw;
                    const gradeColor = e.grade === 'A' ? 'var(--accent-green)' : e.grade === 'B' ? '#3b82f6' : e.grade === 'C' ? '#f59e0b' : 'var(--accent-red)';
                    const isExpanded = expandedEvents.has(i);
                    const symbolReports = reportCache[e.symbol] || [];
                    // Find matching report for this event
                    const matchingReport = !isEntry ? symbolReports.find(
                      (r: TradeReport) => {
                        if (r.symbol !== e.symbol) return false;
                        // Match by approximate time and price
                        const evTime = new Date(e.timestamp).getTime();
                        const rTime = r.exitTs || r.entryTs;
                        return Math.abs(evTime - rTime) < 3600000; // within 1 hour
                      }
                    ) : symbolReports.find(
                      (r: TradeReport) => {
                        if (r.symbol !== e.symbol) return false;
                        const evTime = new Date(e.timestamp).getTime();
                        return Math.abs(evTime - r.entryTs) < 3600000;
                      }
                    );

                    return (
                      <React.Fragment key={i}>
                        <tr onClick={() => toggleEvent(i)} style={{ cursor: 'pointer' }}>
                          <td style={{ color: 'var(--text-muted)', fontSize: 10, paddingRight: 2 }}>
                            {isExpanded ? '▼' : '▶'}
                          </td>
                          <td style={{ color: 'var(--text-secondary)', fontSize: 11, whiteSpace: 'nowrap', paddingRight: 6, overflow: 'hidden' }}>
                            <div>{new Date(e.timestamp).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })}</div>
                            <div style={{ fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                              {new Date(e.timestamp).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' })}
                              <span style={{ fontSize: 9, marginLeft: 1 }}>+8</span>
                            </div>
                          </td>
                          <td>{isEntry ? (<span style={{ fontSize: 10, fontWeight: 600, padding: '2px 5px', borderRadius: 3, background: e.isPyramiding ? 'rgba(245,158,11,0.15)' : 'rgba(99,102,241,0.12)', color: e.isPyramiding ? '#f59e0b' : 'var(--accent-blue)' }}>{e.isPyramiding ? '加仓' : '建仓'}</span>) : (<span style={{ fontSize: 10, fontWeight: 600, padding: '2px 5px', borderRadius: 3, background: (e.pnl ?? 0) >= 0 ? 'rgba(34,197,94,0.12)' : 'rgba(239,68,68,0.12)', color: (e.pnl ?? 0) >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>平仓</span>)}</td>
                          <td style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: 12 }}>
                            {e.symbol.replace('USDT', '')}
                            <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 400 }}>USDT</div>
                          </td>
                          <td style={{ color: isLong ? 'var(--accent-green)' : 'var(--accent-red)', fontWeight: 600 }}>{isLong ? '▲ 做多' : '▼ 做空'}</td>
                          <td style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12, fontWeight: 600 }}>
                            <div>${(isEntry ? e.price : e.exitPrice ?? e.price)?.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
                            <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 400, marginTop: 2 }}>{isEntry ? '开仓均价' : '平仓均价'}</div>
                          </td>
                          <td style={{ fontSize: 12 }}>{e.qty}</td>
                          <td>{isEntry && e.grade ? (<span style={{ fontWeight: 700, fontSize: 13, color: gradeColor }}>{e.grade}<span style={{ fontSize: 9, color: 'var(--text-muted)', marginLeft: 2 }}>{e.score ?? ''}</span></span>) : '—'}</td>
                          <td>{isEntry && e.indicators ? (<div style={{ fontSize: 10, lineHeight: 1.5, color: 'var(--text-secondary)' }}><span>EMA {e.indicators.ema20.toFixed(0)}/{e.indicators.ema55.toFixed(0)}</span><span style={{ marginLeft: 6 }}>RSI {e.indicators.rsi.toFixed(0)}</span><br /><span>偏离 {e.indicators.deviation.toFixed(2)}%</span><span style={{ marginLeft: 6 }}>MACD {e.indicators.macdDif > e.indicators.macdDea ? '📈' : '📉'}</span></div>) : <span style={{ color: 'var(--text-muted)' }}>—</span>}</td>
                          <td>{!isEntry ? (<div><div style={{ fontWeight: 600, fontSize: 12, color: (e.pnl ?? 0) >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>{(e.pnl ?? 0) >= 0 ? '+' : ''}{(e.pnl ?? 0).toFixed(4)}</div><div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{e.exitReason}</div></div>) : (<span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{e.environment || ''}</span>)}</td>
                        </tr>
                        {/* Expanded: Trade Report Analysis */}
                        {isExpanded && (
                          <tr key={`exp-${i}`}>
                            <td colSpan={10} style={{ padding: '12px 16px', background: 'var(--bg-secondary)', borderBottom: '2px solid var(--border)' }}>
                              {matchingReport ? (
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                                  {/* Entry */}
                                  <div>
                                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                                      <span style={{ background: GRADE_BG[matchingReport.entryGrade], color: GRADE_COLOR[matchingReport.entryGrade], padding: '1px 7px', borderRadius: 4, fontSize: 11, fontWeight: 800 }}>{matchingReport.entryGrade}</span>
                                      入场分析（得分：{matchingReport.entryScore}/100）
                                    </div>
                                    {matchingReport.entryConditions.map((c, ci) => (
                                      <div key={ci} style={{ display: 'flex', alignItems: 'flex-start', gap: 7, fontSize: 12, marginBottom: 4 }}>
                                        <div style={{ width: 18, height: 18, borderRadius: 4, background: c.met ? 'rgba(34,197,94,0.2)' : 'rgba(239,68,68,0.1)', color: c.met ? 'var(--accent-green)' : 'var(--accent-red)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, flexShrink: 0 }}>
                                          {c.met ? '✓' : '×'}
                                        </div>
                                        <span style={{ color: c.met ? 'var(--text-secondary)' : 'var(--text-muted)', lineHeight: 1.4 }}>{c.label}</span>
                                      </div>
                                    ))}
                                    <div style={{ marginTop: 8, padding: '8px 10px', background: `${GRADE_COLOR[matchingReport.entryGrade]}12`, borderRadius: 6, fontSize: 12, color: 'var(--text-secondary)', borderLeft: `3px solid ${GRADE_COLOR[matchingReport.entryGrade]}` }}>
                                      {matchingReport.entrySummary}
                                    </div>
                                  </div>
                                  {/* Exit + Verdict */}
                                  <div>
                                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8 }}>🚪 离场分析</div>
                                    {matchingReport.exitConditions.length > 0 ? matchingReport.exitConditions.map((r, ci) => (
                                      <div key={ci} style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '3px 0' }}>› {r}</div>
                                    )) : <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>无法推断</div>}
                                    <div style={{ marginTop: 10, padding: '10px 12px', background: `${matchingReport.verdictColor}15`, border: `1px solid ${matchingReport.verdictColor}35`, borderRadius: 8 }}>
                                      <div style={{ fontSize: 13, fontWeight: 700, color: matchingReport.verdictColor, marginBottom: 4 }}>
                                        综合评判：{matchingReport.verdict}
                                      </div>
                                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>{matchingReport.verdictReason}</div>
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '20px 0', fontSize: 13 }}>
                                  {reportCache[e.symbol] && reportCache[e.symbol].length === 0
                                    ? '⏳ 正在加载分析报告...'
                                    : 'ℹ️ 暂无此笔交易的详细分析（可能在时间范围外或未匹配）'}
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ── 交易所原始 ── */}
      {tab === 'exchange' && (
        <div className="card">
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <select className="form-select" value={symbol} onChange={e => { setSymbol(e.target.value); setLimit(100); }}
                style={{ width: 'auto', fontSize: 12, padding: '6px 32px 6px 12px', height: 'auto', cursor: 'pointer' }}>
                <option value="">全部币种</option>
                {symbols.map(s => <option key={s} value={s}>{s.replace('USDT', '')}</option>)}
              </select>
              <span>交易所原始成交 ({filteredTrades.length} 笔)</span>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-muted)', cursor: 'pointer' }}>
              <input type="checkbox" checked={showFunding} onChange={e => setShowFunding(e.target.checked)} style={{ accentColor: 'var(--accent-blue)' }} />显示资金费用
            </label>
          </div>
          {error && <div style={{ marginBottom: 16, padding: '10px 12px', background: 'var(--accent-red-dim)', borderRadius: 7, fontSize: 13, color: 'var(--accent-red)' }}>⚠ {error}</div>}
          <div className="data-table-wrap">
            <table className="data-table">
              <thead><tr>
                <th style={{ width: 90, paddingRight: 6 }}>时间</th>
                <th style={{ width: 72 }}>币种</th>
                <th style={{ width: 80 }}>方向</th>
                <th style={{ width: 80 }}>类型</th>
                <th style={{ width: 50 }}>周期</th>
                <th style={{ width: 110 }}>成交价格</th>
                <th style={{ width: 70 }}>数量</th>
                <th style={{ width: 110 }}>成交额</th>
                <th style={{ width: 50 }}>费方</th>
              </tr></thead>
              <tbody>
                {filteredTrades.length === 0 && !loading ? (
                  <tr><td colSpan={9} style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-muted)' }}>暂无成交记录</td></tr>
                ) : filteredTrades.map(t => {
                  const isBuy = t.side === 'Buy'; const isClose = t.closedSize > 0;
                  const isFunding = t.execType === 'Funding' || t.execType === 'Settle';
                  return (
                    <tr key={t.execId}>
                      <td style={{ color: 'var(--text-secondary)', fontSize: 11, whiteSpace: 'nowrap', paddingRight: 6, overflow: 'hidden' }}>
                        <div>{new Date(t.execTime).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })}</div>
                        <div style={{ fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                          {new Date(t.execTime).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' })}
                          <span style={{ fontSize: 9, marginLeft: 1 }}>+8</span>
                        </div>
                      </td>
                      <td style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: 12 }}>
                        {t.symbol.replace('USDT', '')}
                        <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 400 }}>USDT</div>
                      </td>
                      <td style={{ color: isFunding ? 'var(--text-muted)' : isBuy ? 'var(--accent-green)' : 'var(--accent-red)', fontWeight: 600 }}>
                        {isFunding ? '⚙️ 资金费' : isBuy ? '▲ 买入' : '▼ 卖出'}
                        <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 400, marginTop: 2 }}>
                          {t.orderLinkId?.includes('_SVR_') ? '☁️ 云端' : t.orderLinkId?.includes('_LOC_') ? '💻 本地' : '📱'}
                        </div>
                      </td>
                      <td><span style={{ padding: '3px 6px', borderRadius: 4, fontSize: 11, fontWeight: 600, background: isClose ? 'rgba(59,130,246,0.15)' : 'var(--bg-hover)', color: isClose ? '#3b82f6' : 'var(--text-secondary)' }}>{isFunding ? '资金费' : `${t.orderType} ${isClose ? '平仓' : '开仓'}`}</span></td>
                      <td style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{(() => { const m = (t.orderLinkId ?? '').match(/_(15m|30m|1h|2h|4h|6h|12h|1d|1w)_/i); return m ? m[1] : '-'; })()}</td>
                      <td className="td-primary">
                        ${t.execPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                        <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 400, marginTop: 2 }}>成交价</div>
                      </td>
                      <td style={{ fontSize: 12 }}>{t.execQty}</td>
                      <td style={{ color: 'var(--text-muted)', fontFamily: 'JetBrains Mono, monospace', fontSize: 12 }}>${t.execValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                      <td style={{ color: 'var(--text-muted)', fontSize: 12 }}>{t.isMaker ? 'M' : 'T'}</td>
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
