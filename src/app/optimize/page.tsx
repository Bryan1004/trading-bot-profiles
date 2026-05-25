'use client';
import { useState } from 'react';

// ── Types ──────────────────────────────────────────────────────────────────────
interface ParamRange {
  min: number;
  max: number;
  step: number;
}

type TargetKey = 'sharpe' | 'calmar' | 'profitFactor' | 'totalReturn' | 'winRate';

const TARGET_LABELS: Record<TargetKey, string> = {
  sharpe: 'Sharpe Ratio',
  calmar: '收益回撤比 (Calmar)',
  profitFactor: '盈亏比 (Profit Factor)',
  totalReturn: '总收益率',
  winRate: '胜率',
};

interface Preset {
  id: string;
  label: string;
  icon: string;
  params: Record<string, ParamRange>;
}

const PRESETS: Preset[] = [
  {
    id: 'ema',
    label: 'EMA参数',
    icon: '📈',
    params: {
      ema1: { min: 5, max: 50, step: 5 },
      ema2: { min: 20, max: 200, step: 10 },
    },
  },
  {
    id: 'risk',
    label: '风控参数',
    icon: '🛡️',
    params: {
      slPct: { min: 1, max: 5, step: 0.5 },
      tpPct: { min: 1, max: 6, step: 0.5 },
      tsPct: { min: 0.5, max: 3, step: 0.5 },
    },
  },
  {
    id: 'adx',
    label: 'ADX参数',
    icon: '📡',
    params: {
      adxPeriod: { min: 7, max: 28, step: 2 },
      adxMin: { min: 15, max: 35, step: 2 },
    },
  },
  {
    id: 'rsi',
    label: 'RSI参数',
    icon: '📊',
    params: {
      rsiP: { min: 7, max: 21, step: 2 },
    },
  },
  {
    id: 'capital',
    label: '资金管理',
    icon: '💰',
    params: {
      riskPct: { min: 0.5, max: 3, step: 0.25 },
      tpQtyPct: { min: 25, max: 75, step: 10 },
    },
  },
  {
    id: 'all',
    label: '组合参数',
    icon: '🎯',
    params: {
      ema1: { min: 5, max: 50, step: 5 },
      ema2: { min: 20, max: 200, step: 10 },
      slPct: { min: 1, max: 5, step: 0.5 },
      tpPct: { min: 1, max: 6, step: 0.5 },
      tsPct: { min: 0.5, max: 3, step: 0.5 },
      adxPeriod: { min: 7, max: 28, step: 2 },
      adxMin: { min: 15, max: 35, step: 2 },
      rsiP: { min: 7, max: 21, step: 2 },
      riskPct: { min: 0.5, max: 3, step: 0.25 },
      tpQtyPct: { min: 25, max: 75, step: 10 },
    },
  },
];

interface OptimizeResult {
  params: Record<string, number>;
  totalReturn: number;
  winRate: number;
  sharpe: number;
  calmar: number;
  profitFactor: number;
  trades: number;
}

// ── Helpers ────────────────────────────────────────────────────────────────────
function combineParams(selected: string[]): Record<string, ParamRange> {
  const merged: Record<string, ParamRange> = {};
  for (const id of selected) {
    const preset = PRESETS.find(p => p.id === id);
    if (!preset) continue;
    for (const [key, range] of Object.entries(preset.params)) {
      if (merged[key]) {
        merged[key] = {
          min: Math.min(merged[key].min, range.min),
          max: Math.max(merged[key].max, range.max),
          step: Math.min(merged[key].step, range.step),
        };
      } else {
        merged[key] = { ...range };
      }
    }
  }
  return merged;
}

function formatParamLabel(key: string): string {
  const labels: Record<string, string> = {
    ema1: 'EMA 快线周期',
    ema2: 'EMA 慢线周期',
    slPct: '止损 %',
    tpPct: '止盈 %',
    tsPct: '移动回撤 %',
    adxPeriod: 'ADX 周期',
    adxMin: 'ADX 阈值',
    rsiP: 'RSI 周期',
    riskPct: '风险 %',
    tpQtyPct: '止盈比例 %',
    cooldown: '冷却期 (K线)',
  };
  return labels[key] || key;
}

function countCombinations(params: Record<string, ParamRange>): number {
  let total = 1;
  for (const range of Object.values(params)) {
    total *= Math.floor((range.max - range.min) / range.step) + 1;
  }
  return total;
}

function paramKeyLabel(key: string): string {
  const map: Record<string, string> = {
    ema1: 'EMA1',
    ema2: 'EMA2',
    slPct: 'SL%',
    tpPct: 'TP%',
    tsPct: 'TS%',
    adxPeriod: 'ADX_P',
    adxMin: 'ADX_M',
    rsiP: 'RSI',
    riskPct: 'Risk%',
    tpQtyPct: 'TP-Q%',
    cooldown: 'Cool',
  };
  return map[key] || key;
}

// ── Page ───────────────────────────────────────────────────────────────────────
export default function OptimizePage() {
  const [selectedPresets, setSelectedPresets] = useState<string[]>([]);
  const [target, setTarget] = useState<TargetKey>('sharpe');
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [interval, setInterval] = useState('4h');
  const [limit, setLimit] = useState(500);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<OptimizeResult[] | null>(null);
  const [error, setError] = useState('');
  const [abortController, setAbortController] = useState<AbortController | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [aborted, setAborted] = useState(false);
  const [running, setRunning] = useState(false);

  const togglePreset = (id: string) => {
    // 'all' is exclusive — selecting it clears others
    if (id === 'all') {
      setSelectedPresets(prev => prev.includes('all') ? [] : ['all']);
      return;
    }
    setSelectedPresets(prev => {
      // deselect 'all' if selecting anything else
      const cleaned = prev.filter(p => p !== 'all');
      if (cleaned.includes(id)) {
        return cleaned.filter(p => p !== id);
      }
      return [...cleaned, id];
    });
  };

  const activeParams = selectedPresets.length > 0 ? combineParams(selectedPresets) : {};
  const hasParams = Object.keys(activeParams).length > 0;
  const comboCount = countCombinations(activeParams);

  const canRun = hasParams && !loading;

  const runOptimize = async () => {
    if (!canRun) return;

    // Abort any previous run
    if (abortController) {
      abortController.abort();
    }

    const controller = new AbortController();
    setAbortController(controller);
    setLoading(true);
    setRunning(true);
    setError('');
    setResults(null);
    setProgress(null);
    setAborted(false);

    try {
      const res = await fetch('/api/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          params: activeParams,
          target,
          symbol,
          interval,
          limit,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `请求失败 (${res.status})`);
      }

      const data = await res.json();
      // data = { results, totalCombinations, completedCombinations, elapsedMs, aborted }
      setResults(data.results || []);
      setProgress({ done: data.completedCombinations || 0, total: data.totalCombinations || 0 });
      if (data.aborted) setAborted(true);
    } catch (e: unknown) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      setError(e instanceof Error ? e.message : '未知错误');
    } finally {
      setLoading(false);
      setRunning(false);
      setAbortController(null);
    }
  };

  const stopOptimize = async () => {
    try {
      await fetch('/api/optimize', { method: 'PUT' });
    } catch {}
    if (abortController) abortController.abort();
    setLoading(false);
    setRunning(false);
    setAborted(true);
  };

  const targetLabel = TARGET_LABELS[target];

  return (
    <>
      <div className="page-header">
        <h2>参数优化</h2>
        <p>选择参数范围进行网格搜索，基于目标指标自动排序最优参数组合</p>
      </div>

      <div className="backtest-layout">
        {/* ── Config Panel ── */}
        <div className="params-panel">
          <div className="card-header">优化配置</div>

          {/* Symbol & Interval */}
          <div className="form-group">
            <label className="form-label">交易对</label>
            <input className="form-input" value={symbol} onChange={e => setSymbol(e.target.value.toUpperCase())} />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">周期</label>
              <select className="form-select" value={interval} onChange={e => setInterval(e.target.value)}>
                {['15m', '30m', '1h', '4h', '1d'].map(v => <option key={v}>{v}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">K线数</label>
              <select className="form-select" value={limit} onChange={e => setLimit(+e.target.value)}>
                {[200, 500, 1000].map(v => <option key={v} value={v}>{v}</option>)}
              </select>
            </div>
          </div>

          <div className="divider" />

          {/* Presets */}
          <div className="form-group">
            <label className="form-label">预设参数组（可多选）</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {PRESETS.map(preset => {
                const active = selectedPresets.includes(preset.id);
                return (
                  <button
                    key={preset.id}
                    className="btn"
                    style={{
                      background: active ? 'var(--accent-blue-dim)' : 'var(--bg-primary)',
                      color: active ? 'var(--accent-blue)' : 'var(--text-secondary)',
                      border: `1px solid ${active ? 'var(--accent-blue)' : 'var(--border-light)'}`,
                      fontSize: 12,
                      padding: '5px 10px',
                      borderRadius: 6,
                    }}
                    onClick={() => togglePreset(preset.id)}
                  >
                    {preset.icon} {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="divider" />

          {/* Parameter ranges preview */}
          {hasParams && (
            <div className="section">
              <div className="form-label">参数范围</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.8 }}>
                {Object.entries(activeParams).map(([key, range]) => (
                  <div key={key} style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
                    <span style={{ color: 'var(--text-muted)' }}>{formatParamLabel(key)}</span>
                    <span style={{ fontFamily: "'JetBrains Mono', monospace", color: 'var(--text-primary)' }}>
                      {range.min} ~ {range.max} (步进 {range.step})
                    </span>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 6, fontSize: 11, color: 'var(--text-muted)', fontFamily: "'JetBrains Mono', monospace" }}>
                共 {comboCount.toLocaleString()} 种组合
                {comboCount > 2000 && (
                  <span style={{ color: 'var(--accent-red)', marginLeft: 6 }}>
                    🔴 超过 2000 种，将取前 2000 组合
                  </span>
                )}
                {comboCount > 5000 && (
                  <span style={{ color: 'var(--accent-red)', marginLeft: 6 }}>
                    ⚠ 建议减少参数范围，避免超时
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Optimization target */}
          <div className="form-group">
            <label className="form-label">优化目标</label>
            <select className="form-select" value={target} onChange={e => setTarget(e.target.value as TargetKey)}>
              {Object.entries(TARGET_LABELS).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
            <button
              className="btn btn-primary"
              style={{ flex: 1, justifyContent: 'center' }}
              onClick={runOptimize}
              disabled={!canRun || running}
            >
              {loading ? (
                <><span className="spinner" /> 优化中...</>
              ) : (
                '▶ 开始优化'
              )}
            </button>
            {running && (
              <button
                className="btn"
                style={{
                  flex: '0 0 auto', justifyContent: 'center',
                  background: 'rgba(239,68,68,0.15)', color: 'var(--accent-red)',
                  border: '1px solid rgba(239,68,68,0.3)',
                }}
                onClick={stopOptimize}
              >
                ⏹ 停止
              </button>
            )}
          </div>

          {loading && progress && (
            <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text-muted)', textAlign: 'center' }}>
              已测试 {progress.done.toLocaleString()} / {progress.total.toLocaleString()} 组合
            </div>
          )}

          {aborted && (
            <div style={{ marginTop: 8, fontSize: 12, color: 'var(--accent-yellow)', padding: '6px 10px', background: 'rgba(234,179,8,0.1)', borderRadius: 6, border: '1px solid rgba(234,179,8,0.3)' }}>
              ⏹ 优化已手动停止，显示已完成的 {results?.length || 0} 个结果
            </div>
          )}

          {error && (
            <div style={{ marginTop: 8, fontSize: 12, color: 'var(--accent-red)', padding: '6px 10px', background: 'var(--accent-red-dim)', borderRadius: 6 }}>
              ⚠ {error}
            </div>
          )}

          {!hasParams && !error && (
            <div style={{ marginTop: 12, fontSize: 11, color: 'var(--text-muted)', textAlign: 'center', padding: '8px 0' }}>
              请选择至少一组预设参数
            </div>
          )}
        </div>

        {/* ── Results ── */}
        <div>
          {loading && !results && (
            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 10, padding: 40, textAlign: 'center' }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
                <span className="spinner" style={{ width: 28, height: 28, borderWidth: 3 }} />
                <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                  正在优化中...
                </div>
                <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                  共 {comboCount.toLocaleString()} 种组合，请耐心等待
                </div>
              </div>
            </div>
          )}

          {!loading && !results && (
            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 10 }}>
              <div className="empty-state">
                <div className="empty-state-icon">🔬</div>
                <div>选择参数预设和目标后点击开始优化</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  系统将对所有参数组合进行网格搜索
                </div>
              </div>
            </div>
          )}

          {results && results.length > 0 && (
            <>
              {/* Best result stat cards */}
              <div className="card" style={{ marginBottom: 12 }}>
                <div className="card-header">
                  🏆 最优结果（按 {TARGET_LABELS[target]} 排序）
                </div>
                <div className="grid-4" style={{ marginBottom: 0 }}>
                  <div className="stat-card">
                    <div className="stat-label">最优 {TARGET_LABELS[target]}</div>
                    <div className="stat-value" style={{ fontSize: 20, color: 'var(--accent-green)' }}>
                      {target === 'winRate' ? results[0][target].toFixed(1) + '%' :
                       target === 'totalReturn' ? (results[0][target] >= 0 ? '+' : '') + results[0][target].toFixed(2) + '%' :
                       results[0][target].toFixed(3)}
                    </div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">总收益率</div>
                    <div className="stat-value" style={{ fontSize: 20, color: results[0].totalReturn >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                      {results[0].totalReturn >= 0 ? '+' : ''}{results[0].totalReturn.toFixed(2)}%
                    </div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">胜率</div>
                    <div className="stat-value" style={{ fontSize: 20, color: results[0].winRate >= 50 ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                      {results[0].winRate.toFixed(1)}%
                    </div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">交易次数</div>
                    <div className="stat-value" style={{ fontSize: 20, color: 'var(--text-primary)' }}>
                      {results[0].trades}
                    </div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">Sharpe Ratio</div>
                    <div className="stat-value" style={{ fontSize: 20, color: results[0].sharpe >= 1 ? 'var(--accent-green)' : 'var(--text-secondary)' }}>
                      {results[0].sharpe.toFixed(3)}
                    </div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">收益回撤比</div>
                    <div className="stat-value" style={{ fontSize: 20, color: results[0].calmar >= 1 ? 'var(--accent-green)' : 'var(--text-secondary)' }}>
                      {results[0].calmar.toFixed(3)}
                    </div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">盈亏比</div>
                    <div className="stat-value" style={{ fontSize: 20, color: results[0].profitFactor >= 1.5 ? 'var(--accent-green)' : 'var(--accent-yellow)' }}>
                      {results[0].profitFactor.toFixed(3)}
                    </div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">最优参数</div>
                    <div className="stat-value" style={{ fontSize: 12, fontFamily: "'JetBrains Mono', monospace", color: 'var(--accent-blue)', lineHeight: 1.5 }}>
                      {Object.entries(results[0].params).map(([k, v]) => `${paramKeyLabel(k)}=${v}`).join(' ')}
                    </div>
                  </div>
                </div>
              </div>

              {/* Results table */}
              <div className="card">
                <div className="card-header">
                  排名结果 ({results.length})
                </div>
                <div className="data-table-wrap" style={{ maxHeight: 480, overflowY: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th style={{ width: 44 }}>#</th>
                        {Object.keys(results[0].params).map(key => (
                          <th key={key}>{paramKeyLabel(key)}</th>
                        ))}
                        <th style={{ color: 'var(--accent-blue)' }}>得分</th>
                        <th>收益率</th>
                        <th>胜率</th>
                        <th>Sharpe</th>
                        <th>Calmar</th>
                        <th>盈亏比</th>
                        <th>交易</th>
                      </tr>
                    </thead>
                    <tbody>
                      {results.map((r, i) => {
                        const score = r[target];
                        const isTop3 = i < 3;

                        return (
                          <tr
                            key={i}
                            style={{
                              background: i === 0 ? 'var(--accent-green-dim)' :
                                          i === 1 ? 'var(--accent-blue-dim)' :
                                          i === 2 ? 'var(--accent-yellow-dim)' :
                                          i % 2 === 0 ? 'rgba(255,255,255,0.015)' : undefined,
                            }}
                          >
                            <td className="td-primary">
                              {i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`}
                            </td>
                            {Object.keys(r.params).map(key => (
                              <td key={key} className="td-primary" style={{ fontSize: 11 }}>
                                {r.params[key]}
                              </td>
                            ))}
                            <td className="td-primary" style={{ color: 'var(--accent-blue)', fontWeight: isTop3 ? 700 : 500 }}>
                              {target === 'winRate' ? score.toFixed(1) + '%' :
                               target === 'totalReturn' ? (score >= 0 ? '+' : '') + score.toFixed(2) + '%' :
                               score.toFixed(3)}
                            </td>
                            <td className={r.totalReturn >= 0 ? 'td-green' : 'td-red'} style={{ fontWeight: isTop3 ? 600 : 400 }}>
                              {r.totalReturn >= 0 ? '+' : ''}{r.totalReturn.toFixed(2)}%
                            </td>
                            <td className={r.winRate >= 50 ? 'td-green' : 'td-red'}>
                              {r.winRate.toFixed(1)}%
                            </td>
                            <td className={r.sharpe >= 1 ? 'td-green' : ''}>
                              {r.sharpe.toFixed(3)}
                            </td>
                            <td className={r.calmar >= 1 ? 'td-green' : ''}>
                              {r.calmar.toFixed(3)}
                            </td>
                            <td className={r.profitFactor >= 1.5 ? 'td-green' : ''}>
                              {r.profitFactor.toFixed(3)}
                            </td>
                            <td style={{ color: 'var(--text-secondary)', fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>
                              {r.trades}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {results && results.length === 0 && !loading && (
            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 10 }}>
              <div className="empty-state">
                <div className="empty-state-icon">📭</div>
                <div>没有返回优化结果</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>请检查参数范围后重试</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
