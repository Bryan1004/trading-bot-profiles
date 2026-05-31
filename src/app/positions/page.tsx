'use client';
import { useState, useEffect, useCallback } from 'react';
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

// 默认最近 28 天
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
      const endTs   = new Date(end).getTime() + 24 * 60 * 60 * 1000 - 1; // 包含结束当天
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
      setError('无法获取持仓信息，请检查网络或 API 配置');
    } finally {
      setLoading(false);
    }
  }, []);

  // 获取机器人状态并控制刷新
  useEffect(() => {
    let timer: NodeJS.Timeout;
    
    const checkAndFetch = async () => {
      try {
        // 先检查机器人是否在运行
        const statusRes = await fetch('/api/trades');
        const statusJson = await statusRes.json();
        const isRunning = statusJson.isRunning;

        // 执行数据抓取
        await fetchData(startDate, endDate);

        // 如果机器人还在运行，设置下一次刷新
        if (isRunning) {
          timer = setTimeout(checkAndFetch, 15_000);
        } else {
          console.log('Bot is stopped, pausing auto-refresh on positions page.');
        }
      } catch (e) {
        console.error('Failed to sync bot status:', e);
        // 出错时默认试一次
        timer = setTimeout(checkAndFetch, 30_000);
      }
    };

    checkAndFetch();
    return () => clearTimeout(timer);
  }, [fetchData, startDate, endDate]);


  const totalClosedPnl = closedPositions.reduce((s, p) => s + p.closedPnl, 0);

  return (
    <>
      <div className="page-header">
        <div className="header-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2>持仓与历史盈亏</h2>
            <p>实时监控当前正在跑的单与历史平仓记录</p>
          </div>
          {/* 日期筛选 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>平仓时间范围：</span>
            <input
              type="date" value={startDate}
              onChange={e => setStartDate(e.target.value)}
              className="form-input"
              style={{ width: 140, padding: '5px 8px', fontSize: 12 }}
            />
            <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>→</span>
            <input
              type="date" value={endDate}
              onChange={e => setEndDate(e.target.value)}
              className="form-input"
              style={{ width: 140, padding: '5px 8px', fontSize: 12 }}
            />
            <button
              className="btn btn-primary"
              style={{ padding: '5px 14px', fontSize: 12 }}
              onClick={() => fetchData(startDate, endDate)}
              disabled={loading}
            >
              {loading ? <><span className="spinner" style={{ width: 12, height: 12 }} /> 查询中</> : '🔍 查询'}
            </button>
            <button className="btn btn-outline" style={{ padding: '5px 12px', fontSize: 12 }} onClick={() => fetchData(startDate, endDate)} disabled={loading}>
              🔄
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div style={{ marginBottom: 16, padding: '10px 12px', background: 'var(--accent-red-dim)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 7, fontSize: 13, color: 'var(--accent-red)' }}>
          ⚠ {error}
        </div>
      )}

      {/* ── 正在跑的单 ── */}
      <div className="card section">
        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>正在跑的单 (当前持仓)</span>
          {loading && <span className="spinner" style={{ width: 14, height: 14 }} />}
        </div>
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>交易对</th>
                <th>方向</th>
                <th>杠杆</th>
                <th>数量</th>
                <th>均价</th>
                <th>标记价</th>
                <th>盈亏</th>
                <th>止损/止盈</th>
                <th>移动止损</th>
                <th>持仓时长</th>
              </tr>
            </thead>
            <tbody>
              {activePositions.length === 0 && !loading && !error ? (
                <tr>
                  <td colSpan={10} style={{ textAlign: 'center', padding: '30px 0', color: 'var(--text-muted)' }}>
                    当前没有正在跑的订单
                  </td>
                </tr>
              ) : (
                activePositions.map((p, i) => {
                  const isLong   = p.side === 'Buy';
                  const pnlColor = p.unrealisedPnl > 0 ? 'var(--accent-green)' : p.unrealisedPnl < 0 ? 'var(--accent-red)' : 'var(--text-primary)';
                  const pnlSign  = p.unrealisedPnl > 0 ? '+' : '';
                  const pnlPct   = p.avgPrice > 0 ? ((p.markPrice - p.avgPrice) / p.avgPrice * 100 * (isLong ? 1 : -1)) : 0;
                  const slDist   = Math.abs(p.avgPrice - (p.stopLoss || 0));
                  const targetTp = isLong ? p.avgPrice + slDist * 2 : p.avgPrice - slDist * 2;
                  // 持仓时长
                  const durationMs = Date.now() - p.createdTime;
                  const dHours = Math.floor(durationMs / 3_600_000);
                  const dDays = Math.floor(dHours / 24);
                  const dRemHours = dHours % 24;
                  const durationStr = dDays > 0 ? `${dDays}天${dRemHours}h` : `${dHours}h`;
                  // TP/TS 状态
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
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── 已平仓历史 ── */}
      <div className="card">
        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>已平仓记录与盈亏 ({closedPositions.length} 笔 · {startDate} → {endDate})</span>
            {loading && <span className="spinner" style={{ width: 14, height: 14 }} />}
          </div>
          {closedPositions.length > 0 && (
            <span style={{
              fontSize: 13, fontWeight: 700, fontFamily: 'JetBrains Mono, monospace',
              color: totalClosedPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)',
            }}>
              累计实现盈亏：{totalClosedPnl >= 0 ? '+' : ''}{totalClosedPnl.toFixed(2)} USDT
            </span>
          )}
        </div>
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: 80, paddingRight: 6 }}>平仓时间</th>
                <th style={{ width: 72 }}>交易对</th>
                <th style={{ width: 66 }}>方向</th>
                <th style={{ width: 60 }}>数量</th>
                <th style={{ width: 72 }}>原因</th>
                <th style={{ width: 90 }}>开仓均价</th>
                <th style={{ width: 90 }}>平仓均价</th>
                <th style={{ width: 110 }}>实现盈亏</th>
              </tr>
            </thead>
            <tbody>
              {closedPositions.length === 0 && !loading && !error ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '30px 0', color: 'var(--text-muted)' }}>
                    该时间段内暂无已平仓记录
                  </td>
                </tr>
              ) : (
                closedPositions.map((p, i) => {
                  const isLong   = p.side === 'Buy';
                  const pnlColor = p.closedPnl > 0 ? 'var(--accent-green)' : p.closedPnl < 0 ? 'var(--accent-red)' : 'var(--text-primary)';
                  const pnlSign  = p.closedPnl > 0 ? '+' : '';
                  return (
                    <tr key={`${p.orderId}-${i}`}>
                      <td style={{ color: 'var(--text-secondary)', fontSize: 11, whiteSpace: 'nowrap', paddingRight: 6, overflow: 'hidden' }}>
                        <div>{new Date(p.updatedTime).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })}</div>
                        <div style={{ fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                          {new Date(p.updatedTime).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' })}
                          <span style={{ fontSize: 9, marginLeft: 1 }}>+8</span>
                        </div>
                      </td>
                      <td style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: 12 }}>
                        {p.symbol.replace('USDT', '')}
                        <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 400 }}>USDT</div>
                      </td>
                      <td style={{ color: isLong ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                        {isLong ? '多单' : '空单'}
                      </td>
                      <td>{p.qty}</td>
                      <td>
                        <span style={{
                          padding: '3px 6px',
                          borderRadius: 4,
                          fontSize: 11,
                          fontWeight: 600,
                          background: p.closeReason?.includes('盈') ? 'rgba(34,197,94,0.1)' : p.closeReason?.includes('亏') || p.closeReason?.includes('损') ? 'rgba(239,68,68,0.1)' : 'var(--bg-hover)',
                          color: p.closeReason?.includes('盈') ? 'var(--accent-green)' : p.closeReason?.includes('亏') || p.closeReason?.includes('损') ? 'var(--accent-red)' : 'var(--text-muted)'
                        }}>
                          {p.closeReason || p.orderType}
                        </span>
                      </td>
                      <td className="td-primary">${p.avgEntryPrice.toLocaleString(undefined, { maximumFractionDigits: 4 })}</td>
                      <td className="td-primary">${p.avgExitPrice.toLocaleString(undefined, { maximumFractionDigits: 4 })}</td>
                      <td style={{ color: pnlColor, fontWeight: 'bold', fontSize: 13 }}>
                        {pnlSign}{p.closedPnl.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
