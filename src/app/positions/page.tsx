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

  // ── 汇总统计 ──
  const totalClosedTrades = closedPositions.length;
  const winTrades = closedPositions.filter(p => p.closedPnl > 0).length;
  const lossTrades = closedPositions.filter(p => p.closedPnl < 0).length;
  const winRate = totalClosedTrades > 0 ? (winTrades / totalClosedTrades * 100) : 0;
  const totalClosedPnl = closedPositions.reduce((s, p) => s + p.closedPnl, 0);
  const totalActivePnl = activePositions.reduce((s, p) => s + p.unrealisedPnl, 0);

  function pnlPercent(pnl: number, base: number): string {
    if (!base || base === 0) return '—';
    const pct = (pnl / base) * 100;
    return (pct >= 0 ? '+' : '') + pct.toFixed(2) + '%';
  }

  return (
    <>
      <div className="page-header">
        <div className="header-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2>持仓与历史盈亏</h2>
            <p>实时监控当前正在跑的单与历史平仓记录</p>
          </div>
          {/* 日期筛选 */}
          <div className="date-picker-row" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>平仓时间范围：</span>
            <input
              type="date" value={startDate}
              onChange={e => setStartDate(e.target.value)}
              className="form-input date-input"
            />
            <span className="date-arrow" style={{ color: 'var(--text-muted)', fontSize: 12 }}>→</span>
            <input
              type="date" value={endDate}
              onChange={e => setEndDate(e.target.value)}
              className="form-input date-input"
            />
            <button
              className="btn btn-primary"
              style={{ padding: '5px 14px', fontSize: 12, height: 32 }}
              onClick={() => fetchData(startDate, endDate)}
              disabled={loading}
            >
              {loading ? <><span className="spinner" style={{ width: 12, height: 12 }} /> 查询中</> : '🔍 查询'}
            </button>
            <button className="btn btn-outline" style={{ padding: '5px 12px', fontSize: 12, height: 32 }} onClick={() => fetchData(startDate, endDate)} disabled={loading}>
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

      {/* ── 汇总统计栏 ── */}
      <div className="summary-stats-bar">
        <div className="summary-stat">
          <span className="summary-stat-label">总交易</span>
          <span className="summary-stat-value">{totalClosedTrades}</span>
        </div>
        <div className="summary-stat">
          <span className="summary-stat-label">胜率</span>
          <span className="summary-stat-value" style={{
            color: totalClosedTrades > 0 ? (winRate >= 50 ? 'var(--accent-green)' : 'var(--accent-red)') : 'var(--text-primary)',
          }}>
            {totalClosedTrades > 0 ? winRate.toFixed(1) + '%' : '—'}
          </span>
          {totalClosedTrades > 0 && (
            <span className="summary-stat-sub">
              {winTrades}胜 / {lossTrades}负
            </span>
          )}
        </div>
        <div className="summary-stat">
          <span className="summary-stat-label">已实现盈亏</span>
          <span className="summary-stat-value" style={{
            color: totalClosedPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)',
          }}>
            {totalClosedPnl >= 0 ? '+' : ''}{totalClosedPnl.toFixed(2)}
          </span>
          <span className="summary-stat-sub">USDT</span>
        </div>
        <div className="summary-stat">
          <span className="summary-stat-label">未实现盈亏</span>
          <span className="summary-stat-value" style={{
            color: totalActivePnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)',
          }}>
            {totalActivePnl >= 0 ? '+' : ''}{totalActivePnl.toFixed(2)}
          </span>
          <span className="summary-stat-sub">USDT · {activePositions.length} 笔持仓</span>
        </div>
      </div>

      {/* ── 正在跑的单 ── */}
      <div className="card section">
        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>正在跑的单 (当前持仓)</span>
          {loading && <span className="spinner" style={{ width: 14, height: 14 }} />}
        </div>
        <div className="data-table-wrap">
          <table className="data-table table-to-card">
            <thead>
              <tr>
                <th>交易对</th>
                <th>仓位方向</th>
                <th>杠杆</th>
                <th>持仓数量</th>
                <th>平均开仓价</th>
                <th>止损价 (SL)</th>
                <th>建议止盈 (2:1)</th>
                <th>标记价格</th>
                <th>未结盈亏</th>
                <th>盈亏%</th>
              </tr>
            </thead>
            <tbody>
              {activePositions.length === 0 && !loading && !error ? (
                <tr className="empty-tr">
                  <td colSpan={10} style={{ textAlign: 'center', padding: '30px 0', color: 'var(--text-muted)' }}>
                    当前没有正在跑的订单
                  </td>
                </tr>
              ) : (
                activePositions.map((p, i) => {
                  const isLong   = p.side === 'Buy';
                  const pnlColor = p.unrealisedPnl > 0 ? 'var(--accent-green)' : p.unrealisedPnl < 0 ? 'var(--accent-red)' : 'var(--text-primary)';
                  const pnlSign  = p.unrealisedPnl > 0 ? '+' : '';
                  const slDist   = Math.abs(p.avgPrice - (p.stopLoss || 0));
                  const targetTp = isLong ? p.avgPrice + slDist * 2 : p.avgPrice - slDist * 2;
                  const pnlPct   = pnlPercent(p.unrealisedPnl, p.positionValue);
                  return (
                    <tr key={i}>
                      <td data-label="交易对" style={{ fontWeight: 600 }}>{p.symbol}</td>
                      <td data-label="方向" style={{ color: isLong ? 'var(--accent-green)' : 'var(--accent-red)', fontWeight: 600 }}>
                        {isLong ? '▲ 做多' : '▼ 做空'}
                      </td>
                      <td data-label="杠杆" style={{ color: 'var(--text-secondary)' }}>{p.leverage}x</td>
                      <td data-label="数量">{p.size}</td>
                      <td data-label="开仓价" className="td-primary">${p.avgPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                      <td data-label="止损" style={{ color: 'var(--accent-red)', fontWeight: 500 }}>
                        ${p.stopLoss > 0 ? p.stopLoss.toLocaleString(undefined, { maximumFractionDigits: 2 }) : '未设置'}
                      </td>
                      <td data-label="止盈" style={{ color: 'var(--accent-green)', fontWeight: 500 }}>
                        ${p.takeProfit > 0 ? p.takeProfit.toLocaleString(undefined, { maximumFractionDigits: 2 }) : targetTp.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                        <span style={{ fontSize: 9, opacity: 0.6, marginLeft: 4 }}>Ref</span>
                      </td>
                      <td data-label="标记价" className="td-primary">${p.markPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                      <td data-label="盈亏" style={{ color: pnlColor, fontWeight: 'bold' }}>
                        {pnlSign}{p.unrealisedPnl.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </td>
                      <td data-label="盈亏%" style={{ color: pnlColor, fontWeight: 'bold', fontSize: 12 }}>
                        {pnlPct}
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
        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <span>已平仓记录与盈亏 ({closedPositions.length} 笔 · {startDate} → {endDate})</span>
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
          <table className="data-table table-to-card">
            <thead>
              <tr>
                <th>平仓时间</th>
                <th>交易对</th>
                <th>方向</th>
                <th>数量</th>
                <th>平仓原因</th>
                <th>开仓均价</th>
                <th>平仓均价</th>
                <th>实现盈亏</th>
                <th>盈亏%</th>
              </tr>
            </thead>
            <tbody>
              {closedPositions.length === 0 && !loading && !error ? (
                <tr className="empty-tr">
                  <td colSpan={9} style={{ textAlign: 'center', padding: '30px 0', color: 'var(--text-muted)' }}>
                    该时间段内暂无已平仓记录
                  </td>
                </tr>
              ) : (
                closedPositions.map((p, i) => {
                  const isLong   = p.side === 'Buy';
                  const pnlColor = p.closedPnl > 0 ? 'var(--accent-green)' : p.closedPnl < 0 ? 'var(--accent-red)' : 'var(--text-primary)';
                  const pnlSign  = p.closedPnl > 0 ? '+' : '';
                  const entryValue = p.avgEntryPrice * p.qty;
                  const pnlPct   = pnlPercent(p.closedPnl, entryValue);
                  return (
                    <tr key={`${p.orderId}-${i}`}>
                      <td data-label="平仓时间" style={{ color: 'var(--text-secondary)' }}>
                        {new Date(p.updatedTime).toLocaleString('zh-CN', { hour12: false })}
                      </td>
                      <td data-label="交易对" style={{ fontWeight: 600 }}>{p.symbol}</td>
                      <td data-label="方向" style={{ color: isLong ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                        {isLong ? '多单' : '空单'}
                      </td>
                      <td data-label="数量">{p.qty}</td>
                      <td data-label="原因">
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
                      <td data-label="开仓价" className="td-primary">${p.avgEntryPrice.toLocaleString(undefined, { maximumFractionDigits: 4 })}</td>
                      <td data-label="平仓价" className="td-primary">${p.avgExitPrice.toLocaleString(undefined, { maximumFractionDigits: 4 })}</td>
                      <td data-label="盈亏" style={{ color: pnlColor, fontWeight: 'bold', fontSize: 13 }}>
                        {pnlSign}{p.closedPnl.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td data-label="盈亏%" style={{ color: pnlColor, fontWeight: 'bold', fontSize: 12 }}>
                        {pnlPct}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {loading && (
          <div style={{ padding: '16px', textAlign: 'center', color: 'var(--text-muted)' }}>
            <span className="spinner" style={{ marginRight: 8 }} /> 加载历史中...
          </div>
        )}
      </div>
    </>
  );
}
