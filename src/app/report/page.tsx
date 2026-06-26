'use client';
import { useState, useEffect, useCallback } from 'react';
import { globalCache } from '@/lib/cache';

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
interface ReportSummary {
  environment: string;
  symbol: string;
  interval: string;
  totalTrades: number;
  totalPnl: number;
  winRate: number;
  gradeBreakdown:   { A: number; B: number; C: number; D: number };
  verdictBreakdown: Record<string, number>;
  trades: TradeReport[];
  lastError?: string;
}

const GRADE_COLOR: Record<string, string> = {
  A: '#22c55e', B: '#3b82f6', C: '#f59e0b', D: '#ef4444', 'N/A': '#6b7280',
};
const GRADE_BG: Record<string, string> = {
  A: 'rgba(34,197,94,0.15)', B: 'rgba(59,130,246,0.15)', C: 'rgba(245,158,11,0.15)', D: 'rgba(239,68,68,0.15)', 'N/A': 'rgba(107,114,128,0.1)',
};

function defaultDates() {
  const end   = new Date();
  const start = new Date(Date.now() - 28 * 24 * 60 * 60 * 1000);
  const fmt   = (d: Date) => d.toISOString().slice(0, 10);
  return { start: fmt(start), end: fmt(end) };
}

function exportCSV(report: ReportSummary) {
  const headers = [
    '订单ID','币种','方向','数量','开仓价','平仓价','盈亏(USDT)','盈亏%',
    '开仓时间','平仓时间','入场评级','入场得分','入场评估','平仓原因','综合评判','评判说明',
    '入场EMA20','入场EMA55','入场RSI','入场MACD_DIF','入场MACD_DEA',
  ];
  const rows = report.trades.map(t => [
    t.orderId, t.symbol, t.side === 'Buy' ? '做多' : '做空', t.qty,
    t.avgEntryPrice, t.avgExitPrice,
    t.closedPnl.toFixed(4), t.pnlPct.toFixed(2) + '%',
    t.entryTime, t.exitTime,
    t.entryGrade, t.entryScore, `"${t.entrySummary}"`,
    `"${t.exitConditions.join('; ')}"`,
    `"${t.verdict}"`, `"${t.verdictReason}"`,
    t.entryIndicators.ema20.toFixed(2), t.entryIndicators.ema55.toFixed(2),
    t.entryIndicators.rsi.toFixed(1), t.entryIndicators.macdDif.toFixed(4),
    t.entryIndicators.macdDea.toFixed(4),
  ]);
  const csv  = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `trade_report_${report.symbol}_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ReportPage() {
  const def = defaultDates();
  const [symbol,    setSymbol]    = useState('');
  const [symbols,   setSymbols]   = useState<string[]>([]);
  const [interval,  setInterval]  = useState('4h');
  const [startDate, setStartDate] = useState(def.start);
  const [endDate,   setEndDate]   = useState(def.end);
  const [report,    setReport]    = useState<ReportSummary | null>(null);
  const [loading,   setLoading]   = useState(false);
  const [error,     setError]     = useState('');
  const [expanded,  setExpanded]  = useState<Set<string>>(new Set());
  const [env,       setEnv]       = useState<'AUTO' | 'LIVE' | 'DEMO'>('AUTO');

  useEffect(() => {
    if (globalCache.dashboardSymbols && globalCache.dashboardSymbols.length > 0) {
      setSymbols(globalCache.dashboardSymbols);
    } else {
      fetch('/api/settings')
        .then(r => r.json())
        .then(data => {
          const syms = Array.isArray(data.symbols) && data.symbols.length > 0 
            ? data.symbols 
            : ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT'];
          setSymbols(syms);
          globalCache.dashboardSymbols = syms;
        })
        .catch(() => {
          const fallback = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT'];
          setSymbols(fallback);
          globalCache.dashboardSymbols = fallback;
        });
    }
  }, []);

  const generate = useCallback(async () => {
    setLoading(true);
    setError('');
    setReport(null);
    try {
      const startTs = new Date(startDate).getTime();
      const endTs   = new Date(endDate).getTime() + 86_400_000 - 1;
      const res     = await fetch(`/api/report?symbol=${symbol}&interval=${interval}&startTime=${startTs}&endTime=${endTs}&env=${env}`);
      const json    = await res.json();
      if (json.error) { setError(json.error); return; }
      setReport(json);
    } catch (e: any) {
      setError(e.message ?? '生成报告时发生错误');
    } finally {
      setLoading(false);
    }
  }, [symbol, interval, startDate, endDate]);

  const toggleExpand = (id: string) => {
    setExpanded(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  return (
    <>
      {/* ── Header ── */}
      <div className="page-header">
        <div className="header-actions" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2>📋 智能交易报告</h2>
            <p>逐笔分析历史交易的策略合规性，识别优质交易与错误操作</p>
          </div>
          {report && (
            <button
              className="btn btn-outline"
              style={{ borderColor: 'var(--accent-green)', color: 'var(--accent-green)' }}
              onClick={() => exportCSV(report)}
            >
              📥 下载 CSV 报告
            </button>
          )}
        </div>
      </div>

      {/* ── Query bar ── */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 15, flexWrap: 'wrap' }}>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 140 }}>
            <label className="form-label">币种</label>
            <select className="form-select" value={symbol} onChange={e => setSymbol(e.target.value)} style={{ padding: '8px 12px', fontSize: 13, cursor: 'pointer' }}>
              <option value="">All</option>
              {symbols.map(s => <option key={s} value={s}>{s.replace('USDT', '')}</option>)}
            </select>
          </div>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 110 }}>
            <label className="form-label">K线周期</label>
            <select className="form-select" value={interval} onChange={e => setInterval(e.target.value)} style={{ padding: '8px 12px', fontSize: 13 }}>
              {['15m','30m','1h','4h','1d'].map(v => <option key={v}>{v}</option>)}
            </select>
          </div>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 120 }}>
            <label className="form-label">Account Env</label>
            <select className="form-select" value={env} onChange={e => setEnv(e.target.value as any)} style={{ padding: '8px 12px', fontSize: 13, fontWeight: 600, color: env === 'LIVE' ? 'var(--accent-green)' : env === 'DEMO' ? 'var(--accent-yellow)' : 'inherit' }}>
              <option value="AUTO">Auto</option>
              <option value="LIVE">Live</option>
              <option value="DEMO">Demo</option>
            </select>
          </div>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 160 }}>
            <label className="form-label">开始日期</label>
            <input type="date" className="form-input" value={startDate} onChange={e => setStartDate(e.target.value)} style={{ padding: '8px 12px', fontSize: 13 }} />
          </div>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 160 }}>
            <label className="form-label">结束日期</label>
            <input type="date" className="form-input" value={endDate}   onChange={e => setEndDate(e.target.value)}   style={{ padding: '8px 12px', fontSize: 13 }} />
          </div>
          <div style={{ paddingTop: 18 }}>
            <button className="btn btn-primary" onClick={generate} disabled={loading} style={{ minWidth: 120, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              {loading
                ? <><span className="spinner" style={{ width: 14, height: 14 }} /> 分析中...</>
                : '🔍 生成报告'}
            </button>
          </div>
        </div>
        {loading && (
          <div style={{ marginTop: 10, fontSize: 12, color: 'var(--text-muted)' }}>
            ⏳ 正在重建每笔交易的入场/离场时刻指标，最多分析 50 笔，请稍候...
          </div>
        )}
      </div>

      {error && (
        <div style={{ marginBottom: 16, padding: '10px 14px', background: 'var(--accent-red-dim)', border: '1px solid rgba(239,68,68,0.25)', borderRadius: 8, fontSize: 13, color: 'var(--accent-red)' }}>
          ⚠ {error}
        </div>
      )}

      {/* ── Summary cards ── */}
      {report && (
        <>
          <div className="grid-4" style={{ marginBottom: 16 }}>
            {[
              { label: '分析交易数', v: String(report.totalTrades),                             c: 'var(--text-primary)' },
              { label: '累计实现盈亏',v: `${report.totalPnl >= 0 ? '+' : ''}${report.totalPnl} U`, c: report.totalPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' },
              { label: '胜率',       v: `${report.winRate}%`,                                    c: report.winRate >= 50 ? 'var(--accent-green)' : 'var(--accent-red)' },
              { label: '环境',       v: report.environment,                                      c: report.environment === 'DEMO' ? 'var(--accent-yellow)' : 'var(--accent-green)' },
            ].map(({ label, v, c }) => (
              <div className="stat-card" key={label}>
                <div className="stat-label">{label}</div>
                <div className="stat-value" style={{ fontSize: 18, color: c }}>{v}</div>
              </div>
            ))}
          </div>

          {/* Grade + Verdict breakdown */}
          <div className="grid-2" style={{ marginBottom: 16 }}>
            {/* Entry grade */}
            <div className="card">
              <div className="card-header">入场质量分布</div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {(['A','B','C','D'] as const).map(g => (
                  <div key={g} style={{ flex: 1, minWidth: 60, textAlign: 'center', padding: '12px 8px', borderRadius: 8, background: GRADE_BG[g], border: `1px solid ${GRADE_COLOR[g]}40` }}>
                    <div style={{ fontSize: 22, fontWeight: 700, color: GRADE_COLOR[g] }}>{report.gradeBreakdown[g]}</div>
                    <div style={{ fontSize: 11, color: GRADE_COLOR[g], fontWeight: 600, marginTop: 2 }}>评级 {g}</div>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 10, fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.8 }}>
                <b style={{ color: GRADE_COLOR.A }}>A (90-100)</b>：所有条件满足 ·
                <b style={{ color: GRADE_COLOR.B }}> B (70-89)</b>：基本合规 ·
                <b style={{ color: GRADE_COLOR.C }}> C (50-69)</b>：存在风险点 ·
                <b style={{ color: GRADE_COLOR.D }}> D (&lt;50)</b>：违背策略
              </div>
            </div>
            {/* Verdict */}
            <div className="card">
              <div className="card-header">交易综合评判</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {[
                  { key: '优质交易',   color: '#22c55e', desc: '入场规范 + 盈利' },
                  { key: '策略性亏损', color: '#6366f1', desc: '入场规范但市场不配合' },
                  { key: '超额盈利',   color: '#f59e0b', desc: '入场偏差但偶然盈利' },
                  { key: '错误亏损',   color: '#ef4444', desc: '违规入场 + 亏损（最需复盘）' },
                ].map(({ key, color, desc }) => (
                  <div key={key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: 6, background: `${color}18`, border: `1px solid ${color}30` }}>
                    <div>
                      <span style={{ fontSize: 13, fontWeight: 600, color }}>{key}</span>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 8 }}>{desc}</span>
                    </div>
                    <span style={{ fontSize: 18, fontWeight: 700, color }}>{report.verdictBreakdown[key] ?? 0}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* ── Per-trade detail ── */}
          <div className="card">
            <div className="card-header">逐笔交易详细分析（{report.trades.length} 笔）</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {report.trades.map(t => {
                const isExpanded = expanded.has(t.orderId);
                const isLong     = t.side === 'Buy';
                const pnlPositive = t.closedPnl >= 0;

                return (
                  <div key={t.orderId} style={{ border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
                    {/* Row header — always visible */}
                    <div
                      onClick={() => toggleExpand(t.orderId)}
                      style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', cursor: 'pointer', background: 'var(--bg-card)', flexWrap: 'wrap' }}
                    >
                      {/* Grade badge */}
                      <div style={{ width: 36, height: 36, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', background: GRADE_BG[t.entryGrade], border: `2px solid ${GRADE_COLOR[t.entryGrade]}`, fontWeight: 800, fontSize: 16, color: GRADE_COLOR[t.entryGrade], flexShrink: 0 }}>
                        {t.entryGrade}
                      </div>
                      {/* Direction */}
                      <div style={{ fontWeight: 600, color: isLong ? 'var(--accent-green)' : 'var(--accent-red)', fontSize: 13, minWidth: 44 }}>
                        {isLong ? '▲ 多' : '▼ 空'}
                      </div>
                      {/* Symbol + times */}
                      <div style={{ flex: 1, minWidth: 180 }}>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>{t.symbol} · {t.interval}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t.entryTime} → {t.exitTime}</div>
                      </div>
                      {/* Prices */}
                      <div style={{ minWidth: 140, fontSize: 12 }}>
                        <span style={{ color: 'var(--text-muted)' }}>开 </span>
                        <span className="td-primary">${t.avgEntryPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                        <span style={{ color: 'var(--text-muted)', margin: '0 4px' }}>→</span>
                        <span className="td-primary">${t.avgExitPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                      </div>
                      {/* PnL */}
                      <div style={{ minWidth: 90, textAlign: 'right' }}>
                        <div style={{ fontWeight: 700, fontSize: 14, color: pnlPositive ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                          {pnlPositive ? '+' : ''}{t.closedPnl.toFixed(4)} U
                        </div>
                        <div style={{ fontSize: 11, color: pnlPositive ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                          {t.pnlPct >= 0 ? '+' : ''}{t.pnlPct}%
                        </div>
                      </div>
                      {/* Verdict pill */}
                      <div style={{ fontSize: 11, fontWeight: 600, padding: '3px 8px', borderRadius: 5, background: `${t.verdictColor}20`, color: t.verdictColor, border: `1px solid ${t.verdictColor}40`, flexShrink: 0 }}>
                        {t.verdict}
                      </div>
                      {/* Expand indicator */}
                      <div style={{ color: 'var(--text-muted)', fontSize: 12, flexShrink: 0 }}>{isExpanded ? '▲ 收起' : '▼ 展开'}</div>
                    </div>

                    {/* Expanded detail */}
                    {isExpanded && (
                      <div style={{ padding: '14px 16px', background: 'var(--bg-secondary)', borderTop: '1px solid var(--border)' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>

                          {/* Entry analysis */}
                          <div>
                            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span style={{ background: GRADE_BG[t.entryGrade], color: GRADE_COLOR[t.entryGrade], padding: '1px 7px', borderRadius: 4, fontSize: 11, fontWeight: 800 }}>{t.entryGrade}</span>
                              入场分析（得分：{t.entryScore}/100）
                            </div>
                            {/* Entry indicators */}
                            {t.entryIndicators.ema20 > 0 && (
                              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6, marginBottom: 10 }}>
                                {[
                                  { label: 'EMA20', v: t.entryIndicators.ema20.toFixed(1) },
                                  { label: 'EMA55', v: t.entryIndicators.ema55.toFixed(1) },
                                  { label: 'RSI',   v: t.entryIndicators.rsi.toFixed(1) },
                                  { label: 'MACD DIF', v: t.entryIndicators.macdDif.toFixed(4) },
                                  { label: 'MACD DEA', v: t.entryIndicators.macdDea.toFixed(4) },
                                  { label: '入场价', v: `$${t.entryIndicators.price.toFixed(2)}` },
                                ].map(({ label, v }) => (
                                  <div key={label} style={{ background: 'var(--bg-card)', borderRadius: 6, padding: '5px 8px', fontSize: 11 }}>
                                    <div style={{ color: 'var(--text-muted)', marginBottom: 2 }}>{label}</div>
                                    <div style={{ color: 'var(--text-primary)', fontWeight: 600, fontFamily: 'JetBrains Mono, monospace' }}>{v}</div>
                                  </div>
                                ))}
                              </div>
                            )}
                            {/* Conditions checklist */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                              {t.entryConditions.map((c, i) => (
                                <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 7, fontSize: 12 }}>
                                  <div style={{ width: 18, height: 18, borderRadius: 4, background: c.met ? 'rgba(34,197,94,0.2)' : 'rgba(239,68,68,0.1)', color: c.met ? 'var(--accent-green)' : 'var(--accent-red)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, flexShrink: 0 }}>
                                    {c.met ? '✓' : '×'}
                                  </div>
                                  <span style={{ color: c.met ? 'var(--text-secondary)' : 'var(--text-muted)', lineHeight: 1.4 }}>
                                    {c.label} <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>（{c.weight}分）</span>
                                  </span>
                                </div>
                              ))}
                            </div>
                            {/* Entry summary */}
                            <div style={{ marginTop: 10, padding: '8px 10px', background: `${GRADE_COLOR[t.entryGrade]}12`, borderRadius: 6, fontSize: 12, color: 'var(--text-secondary)', borderLeft: `3px solid ${GRADE_COLOR[t.entryGrade]}` }}>
                              {t.entrySummary}
                            </div>
                          </div>

                          {/* Exit + Verdict */}
                          <div>
                            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8 }}>
                              🚪 离场分析
                            </div>
                            {/* Exit indicators */}
                            {t.exitIndicators.ema20 > 0 && (
                              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6, marginBottom: 10 }}>
                                {[
                                  { label: 'EMA20', v: t.exitIndicators.ema20.toFixed(1) },
                                  { label: 'EMA55', v: t.exitIndicators.ema55.toFixed(1) },
                                  { label: 'RSI',   v: t.exitIndicators.rsi.toFixed(1) },
                                  { label: 'MACD DIF', v: t.exitIndicators.macdDif.toFixed(4) },
                                  { label: 'MACD DEA', v: t.exitIndicators.macdDea.toFixed(4) },
                                  { label: '离场价', v: `$${t.exitIndicators.price.toFixed(2)}` },
                                ].map(({ label, v }) => (
                                  <div key={label} style={{ background: 'var(--bg-card)', borderRadius: 6, padding: '5px 8px', fontSize: 11 }}>
                                    <div style={{ color: 'var(--text-muted)', marginBottom: 2 }}>{label}</div>
                                    <div style={{ color: 'var(--text-primary)', fontWeight: 600, fontFamily: 'JetBrains Mono, monospace' }}>{v}</div>
                                  </div>
                                ))}
                              </div>
                            )}
                            {/* Exit reasons */}
                            <div style={{ marginBottom: 10 }}>
                              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>推断离场原因：</div>
                              {t.exitConditions.length > 0 ? t.exitConditions.map((r, i) => (
                                <div key={i} style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '3px 0', display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span style={{ color: 'var(--text-muted)' }}>›</span>{r}
                                </div>
                              )) : (
                                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>无法推断（K线数据不足）</div>
                              )}
                            </div>
                            {/* Verdict */}
                            <div style={{ padding: '10px 12px', background: `${t.verdictColor}15`, border: `1px solid ${t.verdictColor}35`, borderRadius: 8 }}>
                              <div style={{ fontSize: 13, fontWeight: 700, color: t.verdictColor, marginBottom: 4 }}>
                                综合评判：{t.verdict}
                              </div>
                              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                                {t.verdictReason}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {report.trades.length === 0 && (
                <div className="empty-state">
                  <div className="empty-state-icon">📋</div>
                  <div>该时间段内暂无已平仓记录</div>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {!report && !loading && (
        <div className="card">
          <div className="empty-state" style={{ padding: '60px 20px' }}>
            <div className="empty-state-icon" style={{ fontSize: 40 }}>📋</div>
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-secondary)' }}>设置参数后点击「生成报告」</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', maxWidth: 400, textAlign: 'center', lineHeight: 1.7 }}>
              系统将拉取指定时间段的历史平仓记录，并结合交易所 K 线数据重建每笔交易的入场/离场时刻指标，
              评估策略合规性、为每笔交易评分（A/B/C/D），并帮助你识别哪些是真正的好交易。
            </div>
          </div>
        </div>
      )}
    </>
  );
}
