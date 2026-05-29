'use client';
import { useState, useEffect, useCallback } from 'react';
import { globalCache } from '@/lib/cache';

interface Trade {
  execId: string;
  orderId: string;
  symbol: string;
  side: string; // 'Buy' | 'Sell'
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

export default function LogsPage() {
  const [trades, setTrades] = useState<Trade[]>(globalCache.logsTrades || []);
  const [loading, setLoading] = useState(!globalCache.logsLoaded);
  const [error, setError] = useState('');
  const [symbol, setSymbol] = useState(''); // '' means all symbols
  const [symbols, setSymbols] = useState<string[]>([]);
  const [limit, setLimit] = useState(100);
  const [hasMore, setHasMore] = useState(false);
  const [showFunding, setShowFunding] = useState(false); // default: hide funding fees

  const fetchLogs = useCallback(async (currentLimit: number) => {
    if (!globalCache.logsLoaded) setLoading(true);
    try {
      const params = symbol ? `?symbol=${symbol}&limit=${currentLimit}` : `?limit=${currentLimit}`;
      const res = await fetch(`/api/trades${params}`);
      const json = await res.json();
      if (json.error) {
        setError(json.error);
      } else {
        const returnedTrades = json.trades || [];
        // API pulls chronological, so reverse to show newest first
        const rev = [...returnedTrades].reverse();
        setTrades(rev);
        setHasMore(returnedTrades.length >= currentLimit);
        setError('');
        
        globalCache.logsTrades = rev;
        globalCache.logsLoaded = true;
      }
    } catch {
      setError('无法获取交易日志，请检查网络或 API 配置');
    } finally {
      setLoading(false);
    }
  }, [symbol]);

  useEffect(() => {
    fetchLogs(limit);
    // Load symbols list from cache or settings
    if (globalCache.dashboardSymbols) {
      setSymbols(globalCache.dashboardSymbols);
    } else if (!globalCache.logsSettingsLoaded) {
      fetch('/api/settings')
        .then(r => r.json())
        .then(data => {
          if (Array.isArray(data.symbols) && data.symbols.length > 0) {
            setSymbols(data.symbols);
            globalCache.dashboardSymbols = data.symbols;
          }
          globalCache.logsSettingsLoaded = true;
        })
        .catch(() => {});
    }
  }, [fetchLogs, limit]);

  const loadMore = () => {
    setLimit(prev => prev + 100);
  };

  // Filter: optionally hide funding fees
  const filteredTrades = showFunding ? trades : trades.filter(t => t.execType !== 'Funding' && t.execType !== 'Settle');

  return (
    <>
      <div className="page-header">
        <div className="header-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h2>交易日志</h2>
            <p>从交易所同步的真实交易执行记录</p>
          </div>
          <button className="btn btn-outline" onClick={() => fetchLogs(limit)} disabled={loading}>
            {loading ? <><span className="spinner" /> 刷新中</> : '🔄 刷新日志'}
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
           <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
             <select
               value={symbol}
               onChange={e => { setSymbol(e.target.value); setLimit(100); }}
              style={{
                fontSize: 12, padding: '7px 24px 7px 8px', borderRadius: 4,
                lineHeight: 1.2,
                border: '1px solid var(--border)', background: 'var(--bg-secondary)',
                color: 'var(--text-primary)', fontWeight: 600, cursor: 'pointer',
                appearance: 'none',
                backgroundImage: 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'10\' height=\'10\' fill=\'none\' stroke=\'%237a8499\' stroke-width=\'2\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3E%3Cpath d=\'m3 4 3 3 3-3\'/%3E%3C/svg%3E")',
                backgroundRepeat: 'no-repeat',
                backgroundPosition: 'right 8px center',
              }}
             >
               <option value="">全部币种</option>
               {symbols.map(s => (
                 <option key={s} value={s}>{s.replace('USDT', '')}</option>
               ))}
             </select>
             <span>{symbol || '全部'} 执行记录 (当前显示 {filteredTrades.length} 笔)</span>
           </div>
           <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-muted)', cursor: 'pointer', userSelect: 'none' }}>
             <input type="checkbox" checked={showFunding} onChange={e => setShowFunding(e.target.checked)} style={{ accentColor: 'var(--accent-blue)' }} />
             <span>显示资金费用</span>
           </label>
        </div>

        {error && (
          <div style={{ marginBottom: 16, padding: '10px 12px', background: 'var(--accent-red-dim)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 7, fontSize: 13, color: 'var(--accent-red)' }}>
            ⚠ {error}
          </div>
        )}

        <div className="data-table-wrap" style={{ minHeight: 400 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: 72, paddingRight: 6 }}>时间</th>
                <th style={{ width: 'auto', minWidth: 90 }}>交易对</th>
                <th style={{ width: 74 }}>动作</th>
                <th style={{ width: 60 }}>周期</th>
                <th style={{ width: 70 }}>类型</th>
                <th style={{ width: 90 }}>入场价</th>
                <th style={{ width: 60 }}>数量</th>
                <th style={{ width: 90 }}>成交额</th>
                <th style={{ width: 60 }}>费方</th>
              </tr>
            </thead>
            <tbody>
              {filteredTrades.length === 0 && !loading && !error ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-muted)' }}>
                    暂无由于此策略产生的成交记录，或者 API 未配置正确
                  </td>
                </tr>
              ) : (
                filteredTrades.map((t) => {
                  const isBuy = t.side === 'Buy';
                  const isClose = t.closedSize > 0;
                  const isFunding = t.execType === 'Funding' || t.execType === 'Settle';
                  const isAdl = t.execType === 'Adl' || t.execType === 'BustTrade';
                  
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
                      <td>
                        <div style={{ fontWeight: 600, color: isBuy ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                          {isFunding ? '⚙️ 系统' : isBuy ? '▲ 买入' : '▼ 卖出'}
                        </div>
                        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2, fontWeight: 400 }}>
                          {t.orderLinkId?.includes('_SVR_') ? '☁️ 云端' : t.orderLinkId?.includes('_LOC_') ? '💻 本地' : '📱 手动/其他'}
                        </div>
                      </td>
                      <td style={{ color: 'var(--text-secondary)', fontSize: 13, fontWeight: 500 }}>
                        {(() => {
                          const id = t.orderLinkId ?? '';
                          const m = id.match(/_(15m|30m|1h|2h|4h|6h|12h|1d|1w)_/i);
                          return m ? m[1] : '-';
                        })()}
                      </td>
                      <td>
                        <span style={{ 
                          padding: '2px 6px', 
                          borderRadius: 4, 
                          fontSize: 10,
                          background: isFunding ? 'rgba(156,163,175,0.1)' : isClose ? 'rgba(59,130,246,0.15)' : 'var(--bg-hover)',
                          color: isFunding ? 'var(--text-muted)' : isClose ? '#3b82f6' : 'var(--text-secondary)',
                          border: isFunding ? '1px solid var(--border)' : 'none'
                        }}>
                          {isFunding ? '资金费用' : isAdl ? '自动减仓' : `${t.orderType} ${isClose ? '平仓' : '开仓/加仓'}`}
                        </span>
                      </td>
                      <td className="td-primary">${t.execPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                      <td>{t.execQty}</td>
                      <td style={{ color: 'var(--text-muted)' }}>${t.execValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                      <td style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                        {t.isMaker ? 'Maker' : 'Taker'}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {hasMore && !loading && (
          <div style={{ padding: '16px', textAlign: 'center', borderTop: '1px solid var(--border)' }}>
            <button className="btn btn-outline" style={{ minWidth: 200 }} onClick={loadMore}>
              📂 加载更多 (每页 100 笔)
            </button>
          </div>
        )}
        
        {loading && filteredTrades.length > 0 && (
          <div style={{ padding: '16px', textAlign: 'center', color: 'var(--text-muted)' }}>
            <span className="spinner" style={{ marginRight: 8 }} /> 加载中...
          </div>
        )}
      </div>
    </>
  );
}
