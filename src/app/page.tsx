'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import type { CandlePoint, LinePoint, HistPoint, TradeMarker } from '@/components/BacktestCharts';
const BacktestCharts = dynamic(() => import('@/components/BacktestCharts'), { ssr: false });

import { globalCache } from '@/lib/cache';
import { computeEMA, computeRSI, computeMACD } from '@/lib/indicators';

// ══════════════════════════════════════════════════════════════════════════════
//  策略（与回测完全一致）：
//    做多信号：EMA20 > EMA55（多头排列）+ MACD 金叉（DIF 上穿 DEA）
//    做空信号：EMA20 < EMA55（空头排列）+ MACD 死叉（DIF 下穿 DEA）
//    无信号：以上条件不满足
// ══════════════════════════════════════════════════════════════════════════════

interface IndicatorData {
  symbol: string;
  price: number;
  ema20: number;
  ema55: number;
  rsi: number;
  macdHist: number;
  macdDif: number;
  macdDea: number;
  macdGolden: boolean;
  macdDeath: boolean;
  signal: 'LONG' | 'SHORT' | 'NONE';
  signalReason: string;
  conditions: { label: string; met: boolean | 'partial' }[];
  lastUpdated: string;
}

interface BalanceCoin {
  coin: string;
  equity: number;
  walletBalance: number;
  usdValue: number;
}
interface BalanceData {
  exchange: string;
  environment: 'LIVE' | 'DEMO';
  isDemo: boolean;
  totalEquity: number;
  totalWalletBalance: number;
  totalUnrealisedPnl: number;
  coins: BalanceCoin[];
}

interface ChartData {
  candles: CandlePoint[]; ema20: LinePoint[]; ema55: LinePoint[];
  rsi: LinePoint[]; macdHist: HistPoint[]; macdDif: LinePoint[]; macdDea: LinePoint[];
  markers: TradeMarker[];
}

// ── Eye icon components ────────────────────────────────────────────────────────
function EyeOpen() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
      <circle cx="12" cy="12" r="3"/>
    </svg>
  );
}
function EyeOff() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
      <line x1="1" y1="1" x2="23" y2="23"/>
    </svg>
  );
}

export default function HomePage() {
  const [botActive, setBotActive]   = useState(globalCache.dashboardBotActive || false);
  const [intervalTime, setIntervalTime] = useState(globalCache.dashboardInterval || '1h');
  const [loading, setLoading]       = useState(!globalCache.dashboardLoaded);
  const [data, setData]             = useState<IndicatorData | null>(globalCache.dashboardData || null);
  const [error, setError]           = useState('');
  const [symbol, setSymbol]         = useState('BTCUSDT');
  const [symbols, setSymbols]       = useState<string[]>(['BTCUSDT']);
  const [balance, setBalance]         = useState<BalanceData | null>(globalCache.dashboardBalance || null);
  const [balanceError, setBalanceError]     = useState('');
  const [balanceLoading, setBalanceLoading] = useState(!globalCache.dashboardLoaded);
  const [showBalance, setShowBalance]       = useState(globalCache.dashboardShowBalance !== undefined ? globalCache.dashboardShowBalance : true);
  const [toggleLoading, setToggleLoading]   = useState(false);
  const [toggleError, setToggleError]       = useState('');
  const [closeAllLoading, setCloseAllLoading] = useState(false);
  const [closeAllMsg, setCloseAllMsg]         = useState('');
  const [chartData, setChartData]           = useState<ChartData | null>(globalCache.dashboardChartData || null);
  const [realTradesLoaded, setRealTradesLoaded] = useState(globalCache.realTradesLoaded || false);
  const [circuitBreaker, setCircuitBreaker]     = useState<any>(globalCache.circuitBreaker || null);
  const [overviewData, setOverviewData]         = useState<any[]>(globalCache.signalOverview || []);
  const [overviewLoading, setOverviewLoading]   = useState(false);
  const lastExecRef                 = useRef<number>(globalCache.lastExecTime || 0);

  const fetchBalance = useCallback(async () => {
    if (!globalCache.dashboardLoaded) setBalanceLoading(true);
    try {
      const res = await fetch('/api/balance');
      const json = await res.json();
      if (json.error) { setBalanceError(json.error); setBalance(null); }
      else { 
        setBalance(json); setBalanceError(''); 
        globalCache.dashboardBalance = json;
      }
    } catch {
      setBalanceError('余额获取失败');
    } finally {
      setBalanceLoading(false);
    }
  }, []);

  // ── 真实成交记录 → K 线图 Markers ──────────────────────────────────────────
  const fetchTrades = useCallback(async () => {
    try {
      const res  = await fetch(`/api/trades?symbol=${symbol}&limit=100`);
      const json = await res.json();
      if (json.error || !Array.isArray(json.trades)) return;

      // 1. 过滤掉系统行为（资金费用、自动减仓等）
      const validTrades = json.trades.filter((t: any) => 
        t.execType !== 'Funding' && t.execType !== 'Settle' && t.execType !== 'Adl'
      );
      
      // 2. 合并同一次下单的部分成交 (Partial Fills)
      const mergedMap = new Map();
      for (const t of validTrades) {
        if (!mergedMap.has(t.orderId)) {
          mergedMap.set(t.orderId, { ...t, execQty: t.execQty, execValue: t.execValue, closedSize: t.closedSize });
        } else {
          const ex = mergedMap.get(t.orderId);
          ex.execQty += t.execQty;
          ex.execValue += t.execValue;
          ex.execPrice = ex.execValue / ex.execQty;
          ex.closedSize += t.closedSize;
        }
      }
      const finalTrades = Array.from(mergedMap.values());

      const markers: TradeMarker[] = finalTrades.map((t: any) => {
        // 根据当前选择的时间线动态对齐 Marker
        let step = 3600; // default 1h
        if (intervalTime.endsWith('m')) step = parseInt(intervalTime) * 60;
        else if (intervalTime.endsWith('h')) step = parseInt(intervalTime) * 3600;
        else if (intervalTime.endsWith('d')) step = parseInt(intervalTime) * 86400;

        const aligned = Math.floor(t.execTime / 1000 / step) * step;

        const isClose = t.closedSize > 0;
        const isBuy   = t.side === 'Buy';
        return {
          time:     aligned,
          position: isBuy ? ('belowBar' as const) : ('aboveBar' as const),
          shape:    isBuy ? ('arrowUp'  as const) : ('arrowDown' as const),
          color:    isClose ? '#3b82f6'
                    : isBuy ? '#22c55e' : '#ef4444',
          text:     isClose
            ? `出@${t.execPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
            : isBuy ? `多@${t.execPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : `空@${t.execPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}`,
          size: 1,
        };
      });

      setRealTradesLoaded(true);
      setChartData(prev => prev ? { ...prev, markers } : null);
    } catch { /* 拉取失败不影响其他展示 */ }
  }, [symbol]);

  const fetchCircuitBreaker = useCallback(async () => {
    try {
      const res = await fetch('/api/circuit-breaker');
      if (!res.ok) return;
      const json = await res.json();
      setCircuitBreaker(json);
      globalCache.circuitBreaker = json;
    } catch { /* silently ignore */ }
  }, []);

  const fetchSignalOverview = useCallback(async () => {
    try {
      setOverviewLoading(true);
      const res = await fetch('/api/signal-overview');
      if (!res.ok) return;
      const json = await res.json();
      if (json.symbols) {
        setOverviewData(json.symbols);
        globalCache.signalOverview = json.symbols;
        // 同步当前币种的信号到主面板（前端不再自算，依赖此数据源）
        const cur = json.symbols.find((s: any) => s.symbol === symbol);
        if (cur) {
          const conditions = [
            { label: `EMA20 (${cur.ema20.toFixed(0)}) > EMA55 (${cur.ema55.toFixed(0)}) — 多头排列`, met: cur.bullTrend },
            { label: `EMA20 < EMA55 — 空头排列（做空用）`, met: cur.bearTrend },
            { label: `MACD 处于多头状态：DIF > DEA`, met: cur.macdGolden },
            { label: `MACD 处于空头状态：DIF < DEA`, met: cur.macdDeath },
            { label: `防追高保护：偏离度 ${cur.deviationPct.toFixed(2)}% ≤ 1.5%`, met: cur.safeDeviation },
            { label: `RSI 安全范围 (当前 ${cur.rsi.toFixed(1)})`, met: cur.rsiSafe },
          ];
          const upd = {
            symbol: cur.symbol, price: cur.price, ema20: cur.ema20, ema55: cur.ema55,
            rsi: cur.rsi, macdHist: 0, macdDif: 0, macdDea: 0,
            macdGolden: cur.macdGolden, macdDeath: cur.macdDeath,
            signal: cur.signal, signalReason: cur.signalReason, conditions,
            lastUpdated: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          };
          setData(upd);
          globalCache.dashboardData = upd;
        }
      }
    } catch {
      // silently ignore — overview is non-critical
    } finally {
      setOverviewLoading(false);
    }
  }, [symbol]);

  const fetchData = useCallback(async (isInitial = false) => {
    try {
      setError('');
      let currentInterval = intervalTime;
      let currentExchange = globalCache.dashboardExchange || 'bybit';
      
      if (isInitial) {
        const settingsRes = await fetch('/api/settings');
        const settingsInfo = await settingsRes.json();
        currentInterval = settingsInfo.interval || '1h';
        currentExchange = settingsInfo.exchange || 'bybit';
        const activeState = settingsInfo.botActive === true;
        setBotActive(activeState);
        setIntervalTime(currentInterval);
        globalCache.dashboardBotActive = activeState;
        globalCache.dashboardInterval = currentInterval;
        globalCache.dashboardExchange = currentExchange;

        // Load multi-currency symbols
        const syms = settingsInfo.symbols;
        if (Array.isArray(syms) && syms.length > 0) {
          setSymbols(syms);
          globalCache.dashboardSymbols = syms;
        }
      }

      // 通过服务端代理获取 K 线（避免浏览器端 CORS/超时问题）
      const proxyRes = await fetch(`/api/klines?exchange=${encodeURIComponent(currentExchange)}&symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(currentInterval)}&limit=500`);
      if (!proxyRes.ok) throw new Error(`K线获取失败: ${proxyRes.status}`);
      const proxyJson = await proxyRes.json();
      const klines = (proxyJson.klines as any[]).map((k: any) => [k.time, k.open, k.high, k.low, k.close, k.volume] as number[]);

      const ts: number[]     = klines.map((k: number[]) => Math.floor(k[0] / 1000));
      const opens: number[]  = klines.map((k: number[]) => k[1]);
      const highs: number[]  = klines.map((k: number[]) => k[2]);
      const lows: number[]   = klines.map((k: number[]) => k[3]);
      const closes: number[] = klines.map((k: number[]) => k[4]);

      const e20Arr = computeEMA(closes, 20);
      const e55Arr = computeEMA(closes, 55);
      const rsiArr = computeRSI(closes);
      const { dif, dea, hist } = computeMACD(closes);

      const last = closes.length - 1;

      const macdHist = hist[last];
      const macdDif  = dif[last];
      const macdDea  = dea[last];

      // ── 信号由 /api/signal-overview 统一提供（前端不再重复计算） ──
      const overview = overviewData.find((s: any) => s.symbol === symbol);
      if (overview) {
        const conditions = [
          { label: `EMA20 (${overview.ema20.toFixed(0)}) > EMA55 (${overview.ema55.toFixed(0)}) — 多头排列`, met: overview.bullTrend },
          { label: `EMA20 < EMA55 — 空头排列（做空用）`, met: overview.bearTrend },
          { label: `MACD 处于多头状态：DIF > DEA`, met: overview.macdGolden },
          { label: `MACD 处于空头状态：DIF < DEA`, met: overview.macdDeath },
          { label: `防追高保护：偏离度 ${overview.deviationPct.toFixed(2)}% ≤ ${overview.safeDeviation ? '1.5' : '1.5'}%`, met: overview.safeDeviation },
          { label: `RSI 安全范围 (当前 ${overview.rsi.toFixed(1)})`, met: overview.rsiSafe },
        ];
        setData({
          symbol, price: overview.price, ema20: overview.ema20, ema55: overview.ema55,
          rsi: overview.rsi,
          macdHist, macdDif, macdDea,
          macdGolden: overview.macdGolden, macdDeath: overview.macdDeath,
          signal: overview.signal, signalReason: overview.signalReason, conditions,
          lastUpdated: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        });
        globalCache.dashboardData = {
          symbol, price: overview.price, ema20: overview.ema20, ema55: overview.ema55,
          rsi: overview.rsi,
          macdHist, macdDif, macdDea,
          macdGolden: overview.macdGolden, macdDeath: overview.macdDeath,
          signal: overview.signal, signalReason: overview.signalReason, conditions,
          lastUpdated: '',
        };
      }

      // 前端已剥离自动下单逻辑。
      // 现在的交易执行与决策完全由 /api/monitor 结合后台 heartbeat.js 处理，
      // 以保证在用户关闭网页时仍可 24 小时监控并执行交易。

      // Markers 由 fetchTrades 独立提供，这里不模拟

      // ── 构建图表基础数据（Markers 单独由 fetchTrades 提供） ───────────────────
      setChartData(prev => ({
        candles:  klines.map((_: unknown, i: number) => ({ time: ts[i], open: opens[i], high: highs[i], low: lows[i], close: closes[i] })),
        ema20:    e20Arr.map((v, i) => ({ time: ts[i], value: v })),
        ema55:    e55Arr.map((v, i) => ({ time: ts[i], value: v })),
        rsi:      rsiArr.map((v, i) => ({ time: ts[i], value: v })),
        macdHist: hist.map((v, i)   => ({ time: ts[i], value: v, color: v >= 0 ? 'rgba(34,197,94,0.8)' : 'rgba(239,68,68,0.8)' })),
        macdDif:  dif.map((v, i)    => ({ time: ts[i], value: v })),
        macdDea:  dea.map((v, i)    => ({ time: ts[i], value: v })),
        markers:  prev?.markers ?? [],  // 保留真实成交记录
      }));

    } catch {
      setError('数据获取失败，请检查网络');
    } finally {
      setLoading(false);
    }
  }, [symbol, intervalTime, botActive]);

  const isInitialMount = useRef(true);

  useEffect(() => {
    if (isInitialMount.current) {
      fetchData(true);
      isInitialMount.current = false;
    } else {
      fetchData(false);
    }
    fetchBalance();
    fetchTrades();
    fetchCircuitBreaker();
    fetchSignalOverview();
    // Monitor for closed positions (TP/SL) and send TG notifications
    const fetchMonitor = () => fetch(`/api/monitor?symbol=${symbol}`).catch(() => {});
    fetchMonitor();
    const iv1 = setInterval(() => fetchData(false), 10_000);
    const iv2 = setInterval(fetchBalance, 10_000);
    const iv3 = setInterval(fetchTrades,  10_000);
    const iv4 = setInterval(fetchMonitor, 30_000); // check every 30s
    const iv5 = setInterval(fetchCircuitBreaker, 10_000);
    const iv6 = setInterval(fetchSignalOverview, 15_000); // refresh overview every 15s
    return () => { clearInterval(iv1); clearInterval(iv2); clearInterval(iv3); clearInterval(iv4); clearInterval(iv5); clearInterval(iv6); };
  }, [fetchBalance, fetchTrades, fetchCircuitBreaker, fetchSignalOverview, symbol, intervalTime]); // Only intervalTime change should trigger non-initial fetchData

  const toggleBot = async () => {
    const next = !botActive;

    // ── 关闭：无需验证，直接保存 ─────────────────────────────────────────────
    if (!next) {
      setBotActive(false);
      setToggleError('');
      await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botActive: false }),
      });
      return;
    }

    // ── 开启：先验证 API Key 是否可用 ────────────────────────────────────────
    setToggleLoading(true);
    setToggleError('');
    try {
      // 1. 检查设置项是否完整
      const settingsRes = await fetch('/api/settings');
      const settings = await settingsRes.json();

      if (!settings.exchange) {
        setToggleError('请先在设置页选择交易所');
        return;
      }
      if (!settings.apiKey || settings.apiKey === '') {
        setToggleError('请先在设置页填写 API Key');
        return;
      }

      // 2. 实际验证 API Key（调用余额接口，自动识别 LIVE/DEMO）
      const balRes = await fetch('/api/balance');
      const balJson = await balRes.json();

      if (balJson.error) {
        setToggleError(`API Key 验证失败：${balJson.error}`);
        // 同步更新余额面板的错误状态
        setBalanceError(balJson.error);
        setBalance(null);
        return;
      }

      // 3. 验证通过 → 更新余额数据 + 启动机器人
      setBalance(balJson);
      setBalanceError('');
      setBotActive(true);
      await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botActive: true }),
      });
    } catch {
      setToggleError('验证时网络错误，请稍后重试');
    } finally {
      setToggleLoading(false);
    }
  };

  const handleCloseAll = async () => {
    const confirmed = window.confirm(
      '⚠️ 确认一键平仓？\n\n这将立即以市价关闭所有活跃仓位并撤销所有挂单，操作不可撤回。'
    );
    if (!confirmed) return;

    setCloseAllLoading(true);
    setCloseAllMsg('');
    try {
      const res  = await fetch('/api/close-all', { method: 'POST' });
      const json = await res.json();
      if (json.error) {
        setCloseAllMsg(`❌ ${json.error}`);
      } else {
        const successCount = (json.closed as any[]).filter((c: any) => c.success).length;
        const failCount    = (json.closed as any[]).filter((c: any) => !c.success).length;
        setCloseAllMsg(
          failCount > 0
            ? `⚠ 已平仓 ${successCount} 个，${failCount} 个失败`
            : `✅ ${json.message}`
        );
        // 刷新余额和仓位
        fetchBalance();
      }
    } catch {
      setCloseAllMsg('❌ 网络错误，请重试');
    } finally {
      setCloseAllLoading(false);
      // 5秒后清除消息
      setTimeout(() => setCloseAllMsg(''), 5000);
    }
  };

  const signalColor = data?.signal === 'LONG'  ? 'var(--accent-green)'
                    : data?.signal === 'SHORT' ? 'var(--accent-red)'
                    : 'var(--text-muted)';
  const signalIcon  = data?.signal === 'LONG'  ? '▲'
                    : data?.signal === 'SHORT' ? '▼'
                    : '—';

  return (
    <>
      <div className="page-header">
        <div className="header-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h2>主页</h2>
            <p style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span>策略：EMA20/55 多空排列 + MACD 状态确认 ·</span>
              <select
                value={symbol}
                onChange={e => setSymbol(e.target.value)}
                style={{
                  fontSize: 12, padding: '2px 20px 2px 6px', borderRadius: 4,
                  border: '1px solid var(--border)', background: 'var(--bg-secondary)',
                  color: 'var(--text-primary)', fontWeight: 600, cursor: 'pointer',
                  appearance: 'none',
                  backgroundImage: 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'10\' height=\'10\' fill=\'none\' stroke=\'%237a8499\' stroke-width=\'2\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3E%3Cpath d=\'m3 4 3 3 3-3\'/%3E%3C/svg%3E")',
                  backgroundRepeat: 'no-repeat',
                  backgroundPosition: 'right 5px center',
                }}
              >
                {symbols.map(s => (
                  <option key={s} value={s}>{s.replace('USDT', '')}</option>
                ))}
              </select>
              <span>· {intervalTime.toUpperCase()}</span>
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {loading && <span className="spinner" />}
            {data && !loading && (
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                更新 {data.lastUpdated} · 每60s刷新
              </span>
            )}
            {/* 一键平仓按钮 */}
            <button
              onClick={handleCloseAll}
              disabled={closeAllLoading}
              style={{
                display: 'flex', alignItems: 'center', gap: 5,
                padding: '6px 12px', borderRadius: 6, fontSize: 12, fontWeight: 600,
                border: '1px solid rgba(239,68,68,0.4)',
                background: closeAllLoading ? 'rgba(239,68,68,0.05)' : 'rgba(239,68,68,0.1)',
                color: 'var(--accent-red)', cursor: closeAllLoading ? 'not-allowed' : 'pointer',
                opacity: closeAllLoading ? 0.6 : 1, transition: 'all 0.15s',
              }}
              title="立即以市价平掉所有持仓并撤销所有挂单"
            >
              {closeAllLoading
                ? <><span className="spinner" style={{ width: 12, height: 12, borderTopColor: 'var(--accent-red)' }} /> 平仓中...</>
                : '⚡ 一键平仓'
              }
            </button>
            <label className="toggle-wrap">
              <label className="toggle" style={{ opacity: toggleLoading ? 0.5 : 1 }}>
                <input type="checkbox" checked={botActive} onChange={toggleBot} disabled={toggleLoading} />
                <span className="toggle-slider" />
              </label>
              <span style={{ fontSize: '13px', color: botActive ? 'var(--accent-green)' : 'var(--text-secondary)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: 5 }}>
                {toggleLoading
                  ? <><span className="spinner" style={{ width: 12, height: 12 }} /> 验证中...</>
                  : botActive ? '运行中' : '已停止'
                }
              </span>
            </label>
          </div>
        </div>
        {error && (
          <div style={{ marginTop: 8, padding: '8px 12px', background: 'var(--accent-red-dim)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 7, fontSize: 12, color: 'var(--accent-red)' }}>
            ⚠ {error}
          </div>
        )}
        {toggleError && (
          <div style={{ marginTop: 8, padding: '8px 12px', background: 'var(--accent-red-dim)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 7, fontSize: 12, color: 'var(--accent-red)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>🔒</span>
            <span><b>无法启动：</b>{toggleError}</span>
          </div>
        )}
        {closeAllMsg && (
          <div style={{
            marginTop: 8, padding: '8px 12px',
            background: closeAllMsg.startsWith('✅') ? 'var(--accent-green-dim)' : 'var(--accent-red-dim)',
            border: `1px solid ${closeAllMsg.startsWith('✅') ? 'rgba(34,197,94,0.3)' : 'rgba(239,68,68,0.3)'}`,
            borderRadius: 7, fontSize: 12,
            color: closeAllMsg.startsWith('✅') ? 'var(--accent-green)' : 'var(--accent-red)',
          }}>
            {closeAllMsg}
          </div>
        )}
      </div>

      {/* ── 余额卡片 ── */}
      <div className="card" style={{ marginBottom: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: showBalance ? 14 : 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>💼 钱包余额</span>
            {balance && (
              <span style={{
                fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 4,
                background: balance.isDemo ? 'rgba(234,179,8,0.15)' : 'rgba(34,197,94,0.15)',
                color: balance.isDemo ? 'var(--accent-yellow, #eab308)' : 'var(--accent-green)',
                border: `1px solid ${balance.isDemo ? 'rgba(234,179,8,0.3)' : 'rgba(34,197,94,0.3)'}`,
                letterSpacing: '0.05em',
              }}>
                {balance.environment}
              </span>
            )}
            {balanceLoading && <span className="spinner" style={{ width: 12, height: 12 }} />}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {balanceError && <span style={{ fontSize: 11, color: 'var(--accent-red)' }}>⚠ {balanceError}</span>}
            <button
              onClick={() => setShowBalance((v: boolean) => !v)}
              style={{ background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 8px', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 }}
            >
              {showBalance ? <EyeOpen /> : <EyeOff />}
              {showBalance ? '隐藏' : '查看'}
            </button>
          </div>
        </div>

        {showBalance && (
          balance ? (
            <div>
              {/* 总览行 */}
              <div className="resp-gridBox-3" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 14 }}>
                {[
                  { label: '总净值 (USDT)', value: `$${balance.totalEquity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` },
                  { label: '钱包余额 (USDT)', value: `$${balance.totalWalletBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` },
                  { 
                    label: '未实现盈亏', 
                    value: `${balance.totalUnrealisedPnl > 0 ? '+' : ''}$${balance.totalUnrealisedPnl.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 
                    color: balance.totalUnrealisedPnl > 0 ? 'var(--accent-green)' : balance.totalUnrealisedPnl < 0 ? 'var(--accent-red)' : 'var(--text-muted)' 
                  },
                ].map(({ label, value, color }) => (
                  <div key={label} style={{ background: 'var(--bg-hover)', borderRadius: 8, padding: '10px 12px' }}>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>{label}</div>
                    <div style={{ fontSize: 16, fontWeight: 700, fontFamily: 'JetBrains Mono, monospace', color: color ?? 'var(--text-primary)' }}>{value}</div>
                  </div>
                ))}
              </div>
              {/* 各币种 */}
              {balance.coins.length > 0 && (
                <div style={{ overflowX: 'auto' }}>
                  <table className="data-table">
                    <thead><tr><th>币种</th><th>余额</th><th>净值</th><th>USD 估值</th></tr></thead>
                    <tbody>
                      {balance.coins.map(c => (
                        <tr key={c.coin}>
                          <td style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{c.coin}</td>
                          <td>{c.walletBalance.toFixed(4)}</td>
                          <td>{c.equity.toFixed(4)}</td>
                          <td className="td-primary">${c.usdValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '8px 0' }}>
              {balanceError ? balanceError : '加载中...'}
            </div>
          )
        )}
      </div>

      {/* ── 熔断保护 ── */}
      {circuitBreaker && circuitBreaker.enabled && (
        <div className="card" style={{
          marginBottom: 16,
          background: circuitBreaker.status === 'triggered'
            ? 'rgba(239,68,68,0.12)'
            : undefined,
          borderColor: circuitBreaker.status === 'triggered'
            ? 'rgba(239,68,68,0.4)'
            : undefined,
        }}>
          {circuitBreaker.status === 'triggered' ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 0' }}>
              <span style={{ fontSize: 20 }}>⛔</span>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--accent-red)' }}>熔断已触发</div>
                <div style={{ fontSize: 12, color: 'var(--accent-red)', marginTop: 2, opacity: 0.85 }}>
                  {circuitBreaker.triggeredReason || '风控条件达到阈值，交易已暂停'}
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* ⚠️ 缓冲警告横幅（仅在缓冲线接近时显示） */}
              {circuitBreaker.drawdownBufferTriggered && (
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', marginBottom: 12,
                  background: 'rgba(234,179,8,0.15)', borderRadius: 8,
                  border: '1px solid rgba(234,179,8,0.3)',
                }}>
                  <span style={{ fontSize: 18 }}>⚠️</span>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#eab308' }}>
                      回撤缓冲 — 禁止开新仓
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                      回撤 {circuitBreaker.drawdownPct.toFixed(2)}% 已达到缓冲线 {circuitBreaker.drawdownBufferPct}%
                      {circuitBreaker.hasPositions
                        ? `，现有持仓不受影响`
                        : `，距硬熔断还剩 ${circuitBreaker.drawdownBufferRemaining.toFixed(2)}%`}
                    </div>
                  </div>
                </div>
              )}
              <div className="card-header" style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 12 }}>
                🛡️ 熔断保护
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                {/* 回撤 */}
                <div style={{ background: 'var(--bg-hover)', borderRadius: 8, padding: '10px 12px' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>🛡️ 回撤</div>
                  <div style={{ fontSize: 15, fontWeight: 700, fontFamily: 'JetBrains Mono, monospace', color: circuitBreaker.drawdownTriggered ? 'var(--accent-red)' : (circuitBreaker.drawdownBufferTriggered ? '#eab308' : 'var(--text-primary)') }}>
                    {circuitBreaker.drawdownPct.toFixed(2)}% / {circuitBreaker.maxDrawdownPct}%
                  </div>
                  <div style={{ marginTop: 4, height: 4, borderRadius: 2, background: 'var(--border)', overflow: 'hidden', position: 'relative' }}>
                    <div style={{
                      height: '100%', borderRadius: 2,
                      width: `${Math.min(100, (circuitBreaker.drawdownPct / circuitBreaker.maxDrawdownPct) * 100)}%`,
                      background: circuitBreaker.drawdownTriggered ? 'var(--accent-red)' : (circuitBreaker.drawdownBufferTriggered ? '#eab308' : 'var(--accent-green)'),
                      transition: 'width 0.3s',
                    }} />
                  </div>
                  {/* 缓冲指示线 */}
                  <div style={{ marginTop: 2, height: 3, borderRadius: 2, background: 'var(--border)', overflow: 'hidden', position: 'relative' }}>
                    <div style={{ position: 'absolute', top: 0, left: `${(circuitBreaker.drawdownBufferPct / circuitBreaker.maxDrawdownPct) * 100}%`, width: 2, height: '100%', background: '#eab308', borderRadius: 1 }} />
                    <div style={{
                      height: '100%', borderRadius: 2,
                      width: `${Math.min(100, (circuitBreaker.drawdownPct / circuitBreaker.drawdownBufferPct) * 100)}%`,
                      background: circuitBreaker.drawdownBufferTriggered ? '#eab308' : 'rgba(234,179,8,0.3)',
                      transition: 'width 0.3s',
                    }} />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-muted)', marginTop: 1 }}>
                    <span>缓冲 {circuitBreaker.drawdownBufferPct}%</span>
                    <span>熔断 {circuitBreaker.maxDrawdownPct}%</span>
                  </div>
                </div>
                {/* 连续亏损 */}
                <div style={{ background: 'var(--bg-hover)', borderRadius: 8, padding: '10px 12px' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>🔌 连续亏损</div>
                  <div style={{ fontSize: 15, fontWeight: 700, fontFamily: 'JetBrains Mono, monospace', color: circuitBreaker.consecutiveLossTriggered ? 'var(--accent-red)' : 'var(--text-primary)' }}>
                    {circuitBreaker.consecutiveLossDays}天 / {circuitBreaker.maxConsecutiveLossDays}天
                  </div>
                  <div style={{ marginTop: 4, height: 4, borderRadius: 2, background: 'var(--border)', overflow: 'hidden' }}>
                    <div style={{
                      height: '100%', borderRadius: 2,
                      width: `${Math.min(100, (circuitBreaker.consecutiveLossDays / circuitBreaker.maxConsecutiveLossDays) * 100)}%`,
                      background: circuitBreaker.consecutiveLossTriggered ? 'var(--accent-red)' : 'var(--accent-green)',
                      transition: 'width 0.3s',
                    }} />
                  </div>
                </div>
                {/* 今日PnL */}
                <div style={{ background: 'var(--bg-hover)', borderRadius: 8, padding: '10px 12px' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>📉 今日PnL</div>
                  <div style={{ fontSize: 15, fontWeight: 700, fontFamily: 'JetBrains Mono, monospace', color: circuitBreaker.dailyLossTriggered ? 'var(--accent-red)' : (circuitBreaker.todayPnL >= 0 ? 'var(--accent-green)' : 'var(--accent-red)') }}>
                    {circuitBreaker.todayPnL >= 0 ? '+' : ''}{circuitBreaker.todayPnL.toFixed(2)} USDT
                  </div>
                  <div style={{ marginTop: 4, height: 4, borderRadius: 2, background: 'var(--border)', overflow: 'hidden' }}>
                    <div style={{
                      height: '100%', borderRadius: 2,
                      width: `${Math.min(100, (Math.abs(circuitBreaker.dailyLossPct) / circuitBreaker.maxDailyLossPct) * 100)}%`,
                      background: circuitBreaker.dailyLossTriggered ? 'var(--accent-red)' : 'var(--accent-green)',
                      transition: 'width 0.3s',
                    }} />
                  </div>
                </div>
                {/* 杠杆 */}
                <div style={{ background: 'var(--bg-hover)', borderRadius: 8, padding: '10px 12px' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>⚖️ 杠杆</div>
                  <div style={{ fontSize: 15, fontWeight: 700, fontFamily: 'JetBrains Mono, monospace', color: circuitBreaker.leverageTriggered ? 'var(--accent-red)' : 'var(--text-primary)' }}>
                    {circuitBreaker.currentLeverage.toFixed(2)}x / {circuitBreaker.maxLeverage}x
                  </div>
                  <div style={{ marginTop: 4, height: 4, borderRadius: 2, background: 'var(--border)', overflow: 'hidden' }}>
                    <div style={{
                      height: '100%', borderRadius: 2,
                      width: `${Math.min(100, (circuitBreaker.currentLeverage / circuitBreaker.maxLeverage) * 100)}%`,
                      background: circuitBreaker.leverageTriggered ? 'var(--accent-red)' : 'var(--accent-green)',
                      transition: 'width 0.3s',
                    }} />
                  </div>
                </div>
                {/* 30日PnL */}
                <div style={{ background: 'var(--bg-hover)', borderRadius: 8, padding: '10px 12px' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>📊 30日PnL</div>
                  <div style={{ fontSize: 15, fontWeight: 700, fontFamily: 'JetBrains Mono, monospace', color: circuitBreaker.monthLossTriggered ? 'var(--accent-red)' : (circuitBreaker.monthPnL >= 0 ? 'var(--accent-green)' : 'var(--accent-red)') }}>
                    {circuitBreaker.monthPnL >= 0 ? '+' : ''}{circuitBreaker.monthPnL.toFixed(2)} USDT
                  </div>
                  <div style={{ marginTop: 4, height: 4, borderRadius: 2, background: 'var(--border)', overflow: 'hidden' }}>
                    <div style={{
                      height: '100%', borderRadius: 2,
                      width: `${Math.min(100, (Math.abs(circuitBreaker.monthLossPct) / circuitBreaker.maxMonthLossPct) * 100)}%`,
                      background: circuitBreaker.monthLossTriggered ? 'var(--accent-red)' : 'var(--accent-green)',
                      transition: 'width 0.3s',
                    }} />
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── 币种信号概览 ── */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>📡 币种信号概览</span>
            {overviewLoading && <span className="spinner" style={{ width: 12, height: 12 }} />}
          </div>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            点击任一行切换详情
          </span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10 }}>
          {overviewData.length === 0 && !overviewLoading && (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', gridColumn: '1 / -1', padding: '8px 0' }}>
              正在获取信号数据...
            </div>
          )}
          {overviewData.map((s: any) => {
            const isLong   = s.signal === 'LONG';
            const isShort  = s.signal === 'SHORT';
            const isActive = s.symbol === symbol;
            const sigColor = isLong  ? 'var(--accent-green)'
                           : isShort ? 'var(--accent-red)'
                           : 'var(--text-muted)';
            const sigIcon  = isLong  ? '▲'
                           : isShort ? '▼'
                           : '—';
            return (
              <button
                key={s.symbol}
                onClick={() => setSymbol(s.symbol)}
                style={{
                  display: 'flex', flexDirection: 'column', gap: 6,
                  padding: '10px 12px', borderRadius: 8, cursor: 'pointer',
                  border: isActive ? '1px solid var(--accent-blue)' : '1px solid var(--border)',
                  background: isActive ? 'rgba(59,130,246,0.08)' : 'var(--bg-hover)',
                  color: 'var(--text-primary)', textAlign: 'left',
                  transition: 'all 0.15s', fontSize: 12,
                  fontFamily: 'inherit',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontWeight: 700, fontSize: 13 }}>
                    {s.symbol.replace('USDT', '')}
                  </span>
                  <span style={{ color: sigColor, fontWeight: 700, fontSize: 14 }}>
                    {sigIcon} {isLong ? '做多' : isShort ? '做空' : '无信号'}
                  </span>
                </div>
                {s.price > 0 && (
                  <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 13, fontWeight: 600 }}>
                    ${s.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                )}
                <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                  {s.signalReason}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* ── 信号面板 ── */}
      <div className="section" style={{ marginBottom: 16 }}>
        <div className="card" style={{ padding: '16px 20px' }}>
          <div className="signal-main" style={{ borderBottom: data ? '1px solid var(--border)' : 'none', paddingBottom: data ? 16 : 8, marginBottom: data ? 16 : 8 }}>
            <span className="signal-icon">{signalIcon}</span>
            <div style={{ flex: 1 }}>
              <div className="signal-direction" style={{ color: signalColor }}>
                {data?.signal === 'LONG'  ? '做多信号'
                 : data?.signal === 'SHORT' ? '做空信号'
                 : '无信号'}
              </div>
              <div className="signal-reason">{data?.signalReason ?? '正在等待数据同步...'}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 20, fontWeight: 700, fontFamily: 'JetBrains Mono, monospace', color: 'var(--text-primary)' }}>
                {data ? `$${data.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '---'}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{symbol.replace('USDT', '')}/USDT · {intervalTime.toUpperCase()}</div>
            </div>
          </div>

          {/* 这里的条件检查直接整合在状态栏下方 */}
          {data && (
            <div className="grid-2" style={{ gap: 30 }}>
              {/* 多头诊断 */}
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent-green)', marginBottom: 8, opacity: 0.8, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Bullish Check
                </div>
                <div className="condition-list">
                  {data.conditions.filter(c => c.label.includes('多') || c.label.includes('EMA >') || c.label.includes('RSI <')).map((c, i) => (
                    <div key={i} className={`condition-item ${c.met === true ? 'met' : c.met === 'partial' ? 'partial' : 'unmet'}`} style={{ fontSize: 12, padding: '4px 0' }}>
                      <div className={`check-icon ${c.met === true ? 'met' : c.met === 'partial' ? 'partial' : 'unmet'}`} style={{ width: 16, height: 16, fontSize: 10 }}>
                        {c.met === true ? '✓' : c.met === 'partial' ? '~' : '×'}
                      </div>
                      {c.label}
                    </div>
                  ))}
                </div>
              </div>

              {/* 空头诊断 */}
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent-red)', marginBottom: 8, opacity: 0.8, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Bearish Check
                </div>
                <div className="condition-list">
                  {data.conditions.filter(c => c.label.includes('空') || c.label.includes('EMA <') || c.label.includes('RSI >')).map((c, i) => (
                    <div key={i} className={`condition-item ${c.met === true ? 'met' : c.met === 'partial' ? 'partial' : 'unmet'}`} style={{ fontSize: 12, padding: '4px 0' }}>
                      <div className={`check-icon ${c.met === true ? 'met' : c.met === 'partial' ? 'partial' : 'unmet'}`} style={{ width: 16, height: 16, fontSize: 10 }}>
                        {c.met === true ? '✓' : c.met === 'partial' ? '~' : '×'}
                      </div>
                      {c.label}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── K 线图 ── */}
      <div className="section" style={{ marginBottom: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px 10px 4px' }}>
          <div style={{ display: 'flex', gap: 6 }}>
            {['15m', '30m', '1h', '4h', '1d'].map(tf => (
              <button 
                key={tf}
                onClick={() => setIntervalTime(tf)}
                style={{
                  padding: '4px 10px',
                  borderRadius: 4,
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: '1px solid var(--border)',
                  background: intervalTime === tf ? 'var(--accent-blue)' : 'var(--bg-secondary)',
                  color: intervalTime === tf ? '#fff' : 'var(--text-secondary)',
                  transition: 'all 0.15s ease'
                }}
              >
                {tf.toUpperCase()}
              </button>
            ))}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            监控：<b>{symbol}</b>
          </div>
        </div>
        {chartData && <BacktestCharts {...chartData} syncId="dashboardChartRange" />}
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">策略逻辑说明</div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            <p>1. <b>EMA 趋势</b>: 20线与55线的交叉决定大方向。</p>
            <p>2. <b>MACD 确认</b>: 柱状图(Hist)的正负表示动能是否反转。</p>
            <p>3. <b>RSI 过滤</b>: 避免在超买/超卖区追单，增加回调入场胜率。</p>
            <p style={{ marginTop: 8, color: 'var(--text-muted)' }}>* 必须所有条件同时满足才会触发交易信号。</p>
          </div>
        </div>

        <div className="card">
          <div className="card-header">指标详情</div>
          {[
            { label: 'MACD DIF',       value: data?.macdDif?.toFixed(4)  ?? '---' },
            { label: 'MACD DEA',       value: data?.macdDea?.toFixed(4)  ?? '---' },
            { label: 'MACD Histogram', value: data?.macdHist?.toFixed(4) ?? '---' },
            { label: 'MACD 多头状态（DIF > DEA）', value: data ? (data.macdGolden ? '✅ 是' : '❌ 否') : '---' },
            { label: 'MACD 空头状态（DIF < DEA）', value: data ? (data.macdDeath  ? '✅ 是' : '❌ 否') : '---' },
            { label: 'EMA 分离度',      value: data ? `${Math.abs(((data.ema20 - data.ema55) / data.ema55) * 100).toFixed(2)}%` : '---' },
          ].map(({ label, value }) => (
            <div className="indicator-row" key={label}>
              <span className="indicator-label">{label}</span>
              <span className="indicator-value">{value}</span>
            </div>
          ))}
        </div>
      </div>


      {/* ── 策略规则说明 ── */}
      <div className="card">
        <div className="card-header">📌 当前策略规则（与回测一致）</div>
        <div className="resp-gridBox-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-green)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 4 }}>
              <span>▲</span> 做多信号
            </div>
            {[
              'EMA20 > EMA55（多头排列）',
              'MACD 处于多头状态：DIF > DEA',
              '安全拦截：当前价距离 EMA20 < 1.5% 且 RSI < 65',
              '平仓：智能分批止盈 + 移动止损 / MACD 翻空 / EMA空头 / 硬止损',
            ].map(r => (
              <div key={r} style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '4px 0', borderBottom: '1px solid var(--border)', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                <span style={{ color: 'var(--text-muted)', marginTop: 1 }}>›</span>{r}
              </div>
            ))}
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-red)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 4 }}>
              <span>▼</span> 做空信号
            </div>
            {[
              'EMA20 < EMA55（空头排列）',
              'MACD 处于空头状态：DIF < DEA',
              '安全拦截：当前价距离 EMA20 < 1.5% 且 RSI > 35',
              '平仓：智能分批止盈 + 移动止损 / MACD 翻多 / EMA多头 / 硬止损',
            ].map(r => (
              <div key={r} style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '4px 0', borderBottom: '1px solid var(--border)', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                <span style={{ color: 'var(--text-muted)', marginTop: 1 }}>›</span>{r}
              </div>
            ))}
          </div>
        </div>
        <div style={{ marginTop: 12, padding: '8px 10px', background: 'var(--bg-hover)', borderRadius: 6, fontSize: 11, color: 'var(--text-muted)' }}>
          ⚠ 策略已引入追高保护防线：即使双信号共振，只要 K线脱离均线超 1.5% 或是 RSI 进入极端超买/超卖，仍会冷静拒绝开仓，耐心等待下一波精准回踩。
        </div>
      </div>
    </>
  );
}
