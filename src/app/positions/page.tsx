'use client';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { globalCache } from '@/lib/cache';

interface ActivePosition {
  symbol: string;
  side: string;
  size: number;
  avgPrice: number;
  positionValue: number;
  unrealisedPnl: number;
  markPrice: number;
  leverage: number;
  stopLoss: number;
  takeProfit: number;
  trailingStop: number;
  activePrice: number;
  createdTime: number;
}

interface ClosedPosition {
  orderId: string;
  symbol: string;
  side: string;
  qty: number;
  orderPrice: number;
  orderType: string;
  closeReason?: string;
  closedPnl: number;
  avgEntryPrice: number;
  avgExitPrice: number;
  createdTime: number;
  updatedTime: number;
}

function defaultDates() {
  const end   = new Date();
  const start = new Date(Date.now() - 28 * 24 * 60 * 60 * 1000);
  const fmt   = (d: Date) => d.toISOString().slice(0, 10);
  return { start: fmt(start), end: fmt(end) };
}

export default function PositionsPage() {
  const [activePositions, setActivePositions] = useState<ActivePosition[]>(globalCache.activePositions || []);
  const [closedPositions, setClosedPositions] = useState<ClosedPosition[]>(globalCache.closedPositions || []);
  const [loading, setLoading] = useState(!globalCache.positionsLoaded);
  const [error, setError]     = useState('');

  const def = defaultDates();
  const [startDate, setStartDate] = useState(def.start);
  const [endDate,   setEndDate]   = useState(def.end);

  const fetchData = useCallback(async (start: string, end: string) => {
    setLoading(true);
    try {
      const startTs = new Date(start).getTime();
      const endTs   = new Date(end).getTime() + 24 * 60 * 60 * 1000 - 1;
      const res  = await fetch(`/api/positions?startTime=${startTs}&endTime=${endTs}`);
      const json = await res.json();
      if (json.error) {
        setError(json.error);
      } else {
        const active = json.activePositions || [];
        const closed = json.closedPositions || [];
        setActivePositions(active);
        setClosedPositions(closed);
        setError('');
        globalCache.activePositions  = active;
        globalCache.closedPositions  = closed;
        globalCache.positionsLoaded  = true;
      }
    } catch {
      setError('无法获取持仓信息');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let timer: NodeJS.Timeout;
    const checkAndFetch = async () => {
      try {
        const statusRes = await fetch('/api/trades');
        const statusJson = await statusRes.json();
        const isRunning = statusJson.isRunning;
        await fetchData(startDate, endDate);
        if (isRunning) {
          timer = setTimeout(checkAndFetch, 15_000);
        }
      } catch {
        timer = setTimeout(checkAndFetch, 30_000);
      }
    };
    checkAndFetch();
    return () => clearTimeout(timer);
  }, [fetchData, startDate, endDate]);

  // ── 聚合计算 ──
  const { totalPnl, winCount, lossCount, winRate, profitFactor, bySymbol, dailyPnl } = useMemo(() => {
    if (!closedPositions.length) {
      return { totalPnl: 0, winCount: 0, lossCount: 0, winRate: 0, profitFactor: 0, bySymbol: [] as any[], dailyPnl: [] as any[] };
    }

    const totalPnl = closedPositions.reduce((s, p) => s + p.closedPnl, 0);
    const wins = closedPositions.filter(p => p.closedPnl > 0);
    const losses = closedPositions.filter(p => p.closedPnl < 0);
    const winCount = wins.length;
    const lossCount = losses.length;
    const winRate = closedPositions.length > 0 ? (winCount / closedPositions.length) : 0;

    const totalWinPnl = wins.reduce((s, p) => s + p.closedPnl, 0);
    const totalLossPnl = Math.abs(losses.reduce((s, p) => s + p.closedPnl, 0));
    const profitFactor = totalLossPnl > 0 ? totalWinPnl / totalLossPnl : totalWinPnl > 0 ? Infinity : 0;

    // 按币种聚合
    const symMap = new Map<string, { count: number; longPnl: number; shortPnl: number; wins: number; losses: number }>();
    for (const p of closedPositions) {
      const sym = p.symbol;
      if (!symMap.has(sym)) symMap.set(sym, { count: 0, longPnl: 0, shortPnl: 0, wins: 0, losses: 0 });
      const row = symMap.get(sym)!;
      row.count++;
      if (p.side === 'Buy') row.longPnl += p.closedPnl;
      else row.shortPnl += p.closedPnl;
      if (p.closedPnl > 0) row.wins++;
      else if (p.closedPnl < 0) row.losses++;
    }
    const bySymbol = Array.from(symMap.entries())
      .map(([symbol, v]) => ({
        symbol,
        count: v.count,
        longPnl: v.longPnl,
        shortPnl: v.shortPnl,
        totalPnl: v.longPnl + v.shortPnl,
        winRate: v.count > 0 ? v.wins / v.count : 0,
        wins: v.wins,
        losses: v.losses,
      }))
      .sort((a, b) => Math.abs(b.totalPnl) - Math.abs(a.totalPnl));

    // 每日盈亏
    const dayMap = new Map<string, number>();
    for (const p of closedPositions) {
      const d = new Date(p.updatedTime).toISOString().slice(0, 10);
      dayMap.set(d, (dayMap.get(d) || 0) + p.closedPnl);
    }
    const dailyPnl = Array.from(dayMap.entries())
      .map(([date, pnl]) => ({ date, pnl }))
      .sort((a, b) => a.date.localeCompare(b.date));

    return { totalPnl, winCount, lossCount, winRate, profitFactor, bySymbol, dailyPnl };
  }, [closedPositions]);

  const totalTrades = closedPositions.length;

  return (
    <>
      <div className="page-header">
        <div className="header-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2>持仓与业绩分析</h2>
            <p>实时持仓 & 平仓聚合统计</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>平仓统计范围：</span>
            <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="form-input"
              style={{ width: 140, padding: '5px 8px', fontSize: 12 }} />
            <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>→</span>
            <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="form-input"
              style={{ width: 140, padding: '5px 8px', fontSize: 12 }} />
            <button className="btn btn-primary" style={{ padding: '5px 14px', fontSize: 12 }}
              onClick={() => fetchData(startDate, endDate)} disabled={loading}>
              {loading ? <><span className="spinner" style={{ width: 12, height: 12 }} /> 查询中</> : '🔍 查询'}
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div style={{ marginBottom: 16, padding: '10px 12px', background: 'var(--accent-red-dim)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 7, fontSize: 13, color: 'var(--accent-red)' }}>
          ⚠ {error}
        </div>
      )}

      {/* ── 盈亏概览卡片 ── */}
      {totalTrades > 0 && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 0 }}>
            {[
              { label: '累计实现盈亏', value: `${totalPnl >= 0 ? '+' : ''}${totalPnl.toFixed(2)}`, color: totalPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)', big: true },
              { label: '总交易笔数', value: `${totalTrades}`, color: 'var(--text-primary)' },
              { label: '胜率', value: `${(winRate * 100).toFixed(1)}%`, color: winRate > 0.5 ? 'var(--accent-green)' : winRate > 0.3 ? '#f59e0b' : 'var(--accent-red)' },
              { label: '盈亏比', value: profitFactor === Infinity ? '∞' : profitFactor.toFixed(2), color: profitFactor > 1.5 ? 'var(--accent-green)' : profitFactor > 1 ? '#f59e0b' : 'var(--accent-red)' },
              { label: '胜/负', value: `${winCount} / ${lossCount}`, color: 'var(--text-secondary)' },
            ].map((item, i) => (
              <div key={i} style={{
                padding: '16px', textAlign: 'center',
                borderRight: i < 4 ? '1px solid var(--border)' : 'none',
              }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>{item.label}</div>
                <div style={{
                  fontSize: item.big ? 22 : 16, fontWeight: 700,
                  fontFamily: 'JetBrains Mono, monospace', color: item.color,
                }}>{item.value}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── 正在跑的单 ── */}
      <div className="card section" style={{ marginBottom: 12 }}>
        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>当前持仓 ({activePositions.length})</span>
          {loading && <span className="spinner" style={{ width: 14, height: 14 }} />}
        </div>
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>币种</th><th>方向</th><th>杠杆</th><th>数量</th><th>均价</th>
                <th>标记价</th><th>盈亏</th><th>止损/止盈</th><th>移动止损</th><th>持仓时长</th>
              </tr>
            </thead>
            <tbody>
              {activePositions.length === 0 && !loading && !error ? (
                <tr><td colSpan={10} style={{ textAlign: 'center', padding: '30px 0', color: 'var(--text-muted)' }}>当前没有持仓</td></tr>
              ) : activePositions.map((p, i) => {
                const isLong   = p.side === 'Buy';
                const pnlColor = p.unrealisedPnl > 0 ? 'var(--accent-green)' : p.unrealisedPnl < 0 ? 'var(--accent-red)' : 'var(--text-primary)';
                const pnlSign  = p.unrealisedPnl > 0 ? '+' : '';
                const pnlPct   = p.avgPrice > 0 ? ((p.markPrice - p.avgPrice) / p.avgPrice * 100 * (isLong ? 1 : -1)) : 0;
                const slDist   = Math.abs(p.avgPrice - (p.stopLoss || 0));
                const targetTp = isLong ? p.avgPrice + slDist * 2 : p.avgPrice - slDist * 2;
                const durationMs = Date.now() - p.createdTime;
                const dHours = Math.floor(durationMs / 3_600_000);
                const dDays = Math.floor(dHours / 24);
                const dRemHours = dHours % 24;
                const durationStr = dDays > 0 ? `${dDays}天${dRemHours}h` : `${dHours}h`;
                const tsActive = p.trailingStop > 0;
                const tpHit = tsActive && p.activePrice > 0 && (isLong ? p.markPrice >= p.activePrice : p.markPrice <= p.activePrice);
                return (
                  <tr key={i}>
                    <td style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: 12 }}>
                      {p.symbol.replace('USDT', '')}
                      <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 400 }}>USDT</div>
                    </td>
                    <td style={{ color: isLong ? 'var(--accent-green)' : 'var(--accent-red)', fontWeight: 600 }}>
                      {isLong ? '▲ 做多' : '▼ 做空'}
                    </td>
                    <td style={{ color: 'var(--text-secondary)' }}>{p.leverage}x</td>
                    <td>{p.size}</td>
                    <td className="td-primary">${p.avgPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                    <td className="td-primary">${p.markPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                    <td>
                      <div style={{ color: pnlColor, fontWeight: 'bold' }}>
                        {pnlSign}{p.unrealisedPnl.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </div>
                      <div style={{ fontSize: 10, color: pnlColor, fontWeight: 500 }}>
                        {pnlPct >= 0 ? '+' : ''}{pnlPct.toFixed(2)}%
                      </div>
                    </td>
                    <td>
                      <div style={{ fontSize: 11 }}>
                        <span style={{ color: 'var(--accent-red)' }}>SL </span>
                        {p.stopLoss > 0 ? `$${p.stopLoss.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : <span style={{ color: 'var(--text-muted)' }}>未设</span>}
                      </div>
                      <div style={{ fontSize: 11, marginTop: 2 }}>
                        <span style={{ color: 'var(--accent-green)' }}>TP </span>
                        {p.takeProfit > 0
                          ? `$${p.takeProfit.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
                          : <span style={{ color: 'var(--text-muted)' }}>${targetTp.toLocaleString(undefined, { maximumFractionDigits: 2 })} <span style={{ fontSize: 9 }}>Ref</span></span>
                        }
                      </div>
                    </td>
                    <td>
                      {tsActive ? (
                        <div>
                          <span style={{
                            fontSize: 10, fontWeight: 600, padding: '2px 5px', borderRadius: 3,
                            background: tpHit ? 'rgba(34,197,94,0.15)' : 'rgba(234,179,8,0.15)',
                            color: tpHit ? 'var(--accent-green)' : '#eab308',
                          }}>
                            {tpHit ? '✅ 跟踪中' : '⏳ 待激活'}
                          </span>
                          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
                            回撤 ${p.trailingStop.toFixed(1)}
                          </div>
                        </div>
                      ) : (
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>未设置</span>
                      )}
                    </td>
                    <td style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 500 }}>
                      {durationStr}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── 按币种聚合统计 ── */}
      {bySymbol.length > 0 && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="card-header">按币种统计 ({startDate} → {endDate})</div>
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>币种</th><th>笔数</th><th>多单盈亏</th><th>空单盈亏</th><th>总盈亏</th><th>胜率</th>
                </tr>
              </thead>
              <tbody>
                {bySymbol.map((s, i) => (
                  <tr key={i}>
                    <td style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: 12 }}>
                      {s.symbol.replace('USDT', '')}
                      <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 400 }}>USDT</div>
                    </td>
                    <td>{s.count}</td>
                    <td style={{ color: s.longPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)', fontFamily: 'JetBrains Mono, monospace', fontSize: 12, fontWeight: 600 }}>
                      {s.longPnl >= 0 ? '+' : ''}{s.longPnl.toFixed(2)}
                    </td>
                    <td style={{ color: s.shortPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)', fontFamily: 'JetBrains Mono, monospace', fontSize: 12, fontWeight: 600 }}>
                      {s.shortPnl >= 0 ? '+' : ''}{s.shortPnl.toFixed(2)}
                    </td>
                    <td style={{ color: s.totalPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)', fontFamily: 'JetBrains Mono, monospace', fontSize: 13, fontWeight: 700 }}>
                      {s.totalPnl >= 0 ? '+' : ''}{s.totalPnl.toFixed(2)}
                    </td>
                    <td>
                      <span style={{
                        fontWeight: 700, fontSize: 13,
                        color: s.winRate > 0.5 ? 'var(--accent-green)' : s.winRate > 0.3 ? '#f59e0b' : 'var(--accent-red)'
                      }}>
                        {(s.winRate * 100).toFixed(0)}%
                      </span>
                      <span style={{ fontSize: 10, color: 'var(--text-muted)', marginLeft: 4 }}>
                        ({s.wins}/{s.losses})
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── 每日盈亏趋势 ── */}
      {dailyPnl.length > 1 && (() => {
        const maxAbs = Math.max(...dailyPnl.map(d => Math.abs(d.pnl)), 1);
        return (
          <div className="card">
            <div className="card-header">每日盈亏趋势</div>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 140, padding: '12px 4px 0' }}>
              {dailyPnl.map((d, i) => {
                const h = (Math.abs(d.pnl) / maxAbs) * 100;
                const isGreen = d.pnl >= 0;
                return (
                  <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}>
                    <div style={{
                      width: '100%', maxWidth: 32,
                      height: Math.max(h, 4),
                      background: isGreen ? 'var(--accent-green)' : 'var(--accent-red)',
                      borderRadius: '3px 3px 0 0',
                      opacity: 0.85,
                      transition: 'opacity 0.2s',
                      cursor: 'pointer',
                      position: 'relative',
                    }}
                      title={`${d.date}: ${d.pnl >= 0 ? '+' : ''}${d.pnl.toFixed(2)}`}
                    >
                      <div style={{
                        position: 'absolute', bottom: '100%', left: '50%', transform: 'translateX(-50%)',
                        fontSize: 9, color: 'var(--text-muted)', whiteSpace: 'nowrap', marginBottom: 2,
                        display: dailyPnl.length <= 14 ? 'block' : 'none',
                      }}>
                        {d.pnl >= 0 ? '+' : ''}{d.pnl.toFixed(1)}
                      </div>
                    </div>
                    <div style={{
                      fontSize: 9, color: 'var(--text-muted)', marginTop: 4, writingMode: 'vertical-lr',
                      display: dailyPnl.length <= 7 ? 'block' : 'none',
                    }}>{d.date.slice(5)}</div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}
    </>
  );
}
