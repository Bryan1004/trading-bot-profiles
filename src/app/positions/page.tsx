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
  closedPnl: number;
  avgEntryPrice: number;
  avgExitPrice: number;
  createdTime: number;
  updatedTime: number;
}

export default function PositionsPage() {
  const [activePositions, setActivePositions] = useState<ActivePosition[]>(globalCache.activePositions || []);
  const [closedPositions, setClosedPositions] = useState<ClosedPosition[]>(globalCache.closedPositions || []);
  const [loading, setLoading] = useState(!globalCache.positionsLoaded);
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(50);
  const [hasMore, setHasMore] = useState(false);

  const fetchData = useCallback(async (currentLimit: number) => {
    if (!globalCache.positionsLoaded) setLoading(true);
    try {
      const res = await fetch(`/api/positions?limit=${currentLimit}`);
      const json = await res.json();
      if (json.error) {
        setError(json.error);
      } else {
        const active = json.activePositions || [];
        const closed = json.closedPositions || [];
        
        setActivePositions(active);
        setClosedPositions(closed);
        setHasMore(closed.length >= currentLimit);
        setError('');

        globalCache.activePositions = active;
        globalCache.closedPositions = closed;
        globalCache.positionsLoaded = true;
      }
    } catch {
      setError('无法获取持仓信息，请检查网络或 API 配置');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData(limit);
    const iv = setInterval(() => fetchData(limit), 10_000);
    return () => clearInterval(iv);
  }, [fetchData, limit]);

  const loadMore = () => {
    setLimit(prev => prev + 50);
  };

  return (
    <>
      <div className="page-header">
        <div className="header-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h2>持仓与历史盈亏</h2>
            <p>实时监控当前正在跑的单与历史平仓记录</p>
          </div>
          <button className="btn btn-outline" onClick={() => fetchData(limit)} disabled={loading}>
            {loading ? <><span className="spinner" /> 刷新中</> : '🔄 刷新数据'}
          </button>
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
        </div>
        <div className="data-table-wrap">
          <table className="data-table">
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
                <th>未结盈亏 (USDT)</th>
              </tr>
            </thead>
            <tbody>
              {activePositions.length === 0 && !loading && !error ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '30px 0', color: 'var(--text-muted)' }}>
                    当前没有正在跑的订单
                  </td>
                </tr>
              ) : (
                activePositions.map((p, i) => {
                  const isLong = p.side === 'Buy';
                  const pnlColor = p.unrealisedPnl > 0 ? 'var(--accent-green)' : p.unrealisedPnl < 0 ? 'var(--accent-red)' : 'var(--text-primary)';
                  const pnlSign = p.unrealisedPnl > 0 ? '+' : '';
                  
                  // 计算建议止盈 (基于 1:2 盈亏比) 
                  const slDist = Math.abs(p.avgPrice - (p.stopLoss || 0));
                  const targetTp = isLong ? p.avgPrice + (slDist * 2) : p.avgPrice - (slDist * 2);

                  return (
                    <tr key={i}>
                      <td style={{ fontWeight: 600 }}>{p.symbol}</td>
                      <td style={{ color: isLong ? 'var(--accent-green)' : 'var(--accent-red)', fontWeight: 600 }}>
                        {isLong ? '▲ 做多' : '▼ 做空'}
                      </td>
                      <td style={{ color: 'var(--text-secondary)' }}>{p.leverage}x</td>
                      <td>{p.size}</td>
                      <td className="td-primary">${p.avgPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                      <td style={{ color: 'var(--accent-red)', fontWeight: 500 }}>
                        ${p.stopLoss > 0 ? p.stopLoss.toLocaleString(undefined, { maximumFractionDigits: 2 }) : '未设置'}
                      </td>
                      <td style={{ color: 'var(--accent-green)', fontWeight: 500 }}>
                        ${p.takeProfit > 0 ? p.takeProfit.toLocaleString(undefined, { maximumFractionDigits: 2 }) : targetTp.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                        <span style={{ fontSize: 9, opacity: 0.6, marginLeft: 4 }}>Ref</span>
                      </td>
                      <td className="td-primary">${p.markPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                      <td style={{ color: pnlColor, fontWeight: 'bold' }}>
                        {pnlSign}{p.unrealisedPnl.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── 已平仓的历史与盈亏 ── */}
      <div className="card">
        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>已平仓记录与盈亏 (显示 {closedPositions.length} 笔)</span>
        </div>
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>平仓时间</th>
                <th>交易对</th>
                <th>平仓前方向</th>
                <th>平仓数量</th>
                <th>开仓均价</th>
                <th>平仓均价</th>
                <th>实现盈亏 (USDT)</th>
              </tr>
            </thead>
            <tbody>
              {closedPositions.length === 0 && !loading && !error ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '30px 0', color: 'var(--text-muted)' }}>
                    暂无已平仓的盈亏记录
                  </td>
                </tr>
              ) : (
                closedPositions.map((p, i) => {
                  // 根据盈亏和价格变动方向准确推导仓位方向
                  const isLong = p.closedPnl > 0 
                    ? (p.avgExitPrice > p.avgEntryPrice) 
                    : (p.avgExitPrice < p.avgEntryPrice);
                  const pnlColor = p.closedPnl > 0 ? 'var(--accent-green)' : p.closedPnl < 0 ? 'var(--accent-red)' : 'var(--text-primary)';
                  const pnlSign = p.closedPnl > 0 ? '+' : '';
                  return (
                    <tr key={`${p.orderId}-${i}`}>
                      <td style={{ color: 'var(--text-secondary)' }}>
                        {new Date(p.updatedTime).toLocaleString('zh-CN', { hour12: false })}
                      </td>
                      <td style={{ fontWeight: 600 }}>{p.symbol}</td>
                      <td style={{ color: isLong ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                        {isLong ? '多单 (Long)' : '空单 (Short)'}
                      </td>
                      <td>{p.qty}</td>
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
        
        {hasMore && !loading && (
          <div style={{ padding: '16px', textAlign: 'center', borderTop: '1px solid var(--border)' }}>
            <button className="btn btn-outline" style={{ minWidth: 200 }} onClick={loadMore}>
              📂 加载更多 (每页 50 笔)
            </button>
          </div>
        )}
        
        {loading && closedPositions.length > 0 && (
          <div style={{ padding: '16px', textAlign: 'center', color: 'var(--text-muted)' }}>
            <span className="spinner" style={{ marginRight: 8 }} /> 加载历史中...
          </div>
        )}
      </div>
    </>
  );
}
