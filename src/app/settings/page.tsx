'use client';
import { useState, useEffect } from 'react';
import { globalCache } from '@/lib/cache';

interface Settings {
  botActive?: boolean;
  exchange?: string;
  interval?: string;
  apiKey?: string;
  apiSecret?: string;
  tgToken?: string;
  tgChatId?: string;
  riskPct?: number;
  slPct?: number;
  tpPct?: number;
  tpQtyPct?: number;
  tsPct?: number;
  cooldownBars?: number;
  symbols?: string[];
  totalRiskCap?: number;
  circuitBreakerEnabled?: boolean;
  maxDrawdownPct?: number;
  drawdownBufferPct?: number;
  maxConsecutiveLossDays?: number;
  maxDailyLossPct?: number;
  maxLeverage?: number;
  maxMonthLossPct?: number;
  adxPeriod?: number;
  adxMin?: number;
  maxPyramid?: number;
  pyramidMinDist?: number;
  useAtrSl?: boolean;
  atrMult?: number;
}

type ToastState = { msg: string; type: 'success' | 'error' } | null;

export default function SettingsPage() {
  const [settings, setSettings] = useState<Settings>(globalCache.settingsData || {
    exchange: 'binance',
    interval: '1h',
    riskPct: 1,
    slPct: 2,
    tpPct: 2,
    tpQtyPct: 50,
    tsPct: 1,
    cooldownBars: 3,
    symbols: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT'],
    totalRiskCap: 3,
    circuitBreakerEnabled: true,
    maxDrawdownPct: 15,
    drawdownBufferPct: 14.5,
    maxConsecutiveLossDays: 3,
    maxDailyLossPct: 5,
    maxLeverage: 3,
    maxMonthLossPct: 5,
  });
  const [showKey, setShowKey] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [toast, setToast] = useState<ToastState>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (globalCache.settingsLoaded) return; // Don't refetch if already loaded
    fetch('/api/settings')
      .then(r => r.json())
      .then(data => {
        setSettings(prev => {
          const merged = { ...prev, ...data };
          globalCache.settingsData = merged;
          globalCache.settingsLoaded = true;
          return merged;
        });
      })
      .catch(() => {});
  }, []);

  const set = (key: keyof Settings, val: string | number | boolean | string[]) =>
    setSettings(prev => ({ ...prev, [key]: val }));

  const showToast = (msg: string, type: 'success' | 'error') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  const saveSettings = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      if (!res.ok) throw new Error('保存失败');
      
      globalCache.settingsData = settings;
      showToast('设置已保存并生效', 'success');
    } catch {
      showToast('保存失败，请检查网络', 'error');
    } finally {
      setSaving(false);
    }
  };

  const testTelegram = async () => {
    if (!settings.tgToken || !settings.tgChatId) {
      showToast('请先填写 Bot Token 和 Chat ID', 'error');
      return;
    }
    setTesting(true);
    try {
      const res = await fetch(
        `https://api.telegram.org/bot${settings.tgToken}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: settings.tgChatId,
            text: '✅ TradingBot Panel 通知测试成功！',
          }),
        }
      );
      const data = await res.json();
      if (data.ok) showToast('Telegram 测试消息发送成功 ✓', 'success');
      else showToast(`发送失败: ${data.description}`, 'error');
    } catch {
      showToast('请求失败，请检查网络或 Token', 'error');
    } finally {
      setTesting(false);
    }
  };

  const resetPeakEquity = async () => {
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resetPeakEquity: true }),
      });
      if (!res.ok) throw new Error('重置失败');
      showToast('权益峰值已重置 ✓', 'success');
    } catch {
      showToast('重置失败，请检查网络', 'error');
    }
  };

  return (
    <>
      <div className="page-header">
        <div className="header-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h2>设置</h2>
            <p>配置交易所 API、通知和风险参数</p>
          </div>
        </div>
      </div>

      <div className="grid-2 section">
        {/* Exchange API */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-header header-actions" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>交易所 API</span>
            <button className="btn btn-primary" onClick={saveSettings} disabled={saving} style={{ padding: '4px 12px', fontSize: 13, height: 32 }}>
              {saving ? <><span className="spinner" /> 保存中</> : '💾 保存配置'}
            </button>
          </div>

          <div className="form-group">
            <label className="form-label">交易所</label>
            <select className="form-select" value={settings.exchange} onChange={e => set('exchange', e.target.value)}>
              <option value="binance">Binance</option>
              <option value="okx">OKX</option>
              <option value="bybit">Bybit</option>
            </select>
          </div>

          <div className="form-group">
            <label className="form-label">API Key</label>
            <div className="input-with-action">
              <input
                type={showKey ? 'text' : 'password'}
                className="form-input form-input-mono"
                placeholder="输入 API Key..."
                value={settings.apiKey ?? ''}
                onChange={e => set('apiKey', e.target.value)}
              />
              <button className="btn btn-outline" style={{ flexShrink: 0 }} onClick={() => setShowKey(v => !v)}>
                {showKey ? '隐藏' : '显示'}
              </button>
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">API Secret</label>
            <div className="input-with-action">
              <input
                type={showSecret ? 'text' : 'password'}
                className="form-input form-input-mono"
                placeholder="输入 API Secret..."
                value={settings.apiSecret ?? ''}
                onChange={e => set('apiSecret', e.target.value)}
              />
              <button className="btn btn-outline" style={{ flexShrink: 0 }} onClick={() => setShowSecret(v => !v)}>
                {showSecret ? '隐藏' : '显示'}
              </button>
            </div>
          </div>

          <div style={{ marginTop: 'auto', paddingTop: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: 7, fontSize: 11, color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
              <span>🔒 凭证仅本地保存</span>
            </div>
          </div>
        </div>

        {/* Telegram */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-header header-actions" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>TELEGRAM 通知</span>
            <button className="btn btn-primary" onClick={saveSettings} disabled={saving} style={{ padding: '4px 12px', fontSize: 13, height: 32 }}>
              {saving ? <><span className="spinner" /> 保存中</> : '💾 保存配置'}
            </button>
          </div>

          <div className="form-group">
            <label className="form-label">Bot Token</label>
            <div className="input-with-action">
              <input
                type={showToken ? 'text' : 'password'}
                className="form-input form-input-mono"
                placeholder="1234567890:ABCdef..."
                value={settings.tgToken ?? ''}
                onChange={e => set('tgToken', e.target.value)}
              />
              <button className="btn btn-outline" style={{ flexShrink: 0 }} onClick={() => setShowToken(v => !v)}>
                {showToken ? '隐藏' : '显示'}
              </button>
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Chat ID</label>
            <div className="input-with-action">
              <input
                type="text"
                className="form-input form-input-mono"
                placeholder="-100123456789"
                value={settings.tgChatId ?? ''}
                onChange={e => set('tgChatId', e.target.value)}
              />
              <button className="btn btn-outline" style={{ flexShrink: 0 }} onClick={testTelegram} disabled={testing}>
                {testing ? <><span className="spinner" /> 发送中</> : '📨 测试消息'}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="grid-2 section">
        {/* Strategy Params */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-header header-actions" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>策略参数</span>
            <button className="btn btn-primary" onClick={saveSettings} disabled={saving} style={{ padding: '4px 12px', fontSize: 13, height: 32 }}>
              {saving ? <><span className="spinner" /> 保存中</> : '💾 保存配置'}
            </button>
          </div>

          <div className="form-group">
            <label className="form-label">实盘 K 线周期 (Timeframe)</label>
            <select className="form-select" value={settings.interval ?? '1h'} onChange={e => set('interval', e.target.value)}>
              <option value="15m">15m</option>
              <option value="30m">30m</option>
              <option value="1h">1H</option>
              <option value="4h">4H</option>
              <option value="1d">1D</option>
            </select>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>建议在回测确认最佳周期后再进行修改</div>
          </div>

          <div className="form-group">
            <label className="form-label">冷却 K 线数量</label>
            <input
              type="number"
              className="form-input"
              min="0"
              max="20"
              value={settings.cooldownBars ?? 3}
              onChange={e => set('cooldownBars', +e.target.value)}
            />
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>每次交易后等待 N 根 K 线再开新仓</div>
          </div>

          <div className="form-group">
            <label className="form-label">交易币种</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
              {['BTCUSDT','ETHUSDT','SOLUSDT','XRPUSDT','DOGEUSDT','BNBUSDT','ADAUSDT','AVAXUSDT'].map(c => {
                const checked = (settings.symbols ?? []).includes(c);
                return (
                  <label key={c} style={{
                    display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', userSelect: 'none',
                    padding: '5px 10px', borderRadius: 6, fontSize: 12,
                    background: checked ? 'rgba(99,102,241,0.12)' : 'var(--bg-hover)',
                    border: checked ? '1px solid rgba(99,102,241,0.35)' : '1px solid var(--border-light)',
                    color: checked ? 'var(--accent-blue)' : 'var(--text-secondary)',
                    transition: 'all 0.1s',
                  }}>
                    <input type="checkbox" checked={checked} onChange={() => {
                      const cur = settings.symbols ?? [];
                      set('symbols', checked ? cur.filter(s => s !== c) : [...cur, c]);
                    }} style={{ accentColor: 'var(--accent-blue)', width: 14, height: 14 }} />
                    {c.replace('USDT', '')}
                  </label>
                );
              })}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6 }}>
              勾选即可启用对应币种的监控和交易。如需其他币种，请在下方手动输入：
            </div>
            <input
              type="text"
              className="form-input form-input-mono"
              style={{ marginTop: 6 }}
              placeholder="自定义币种（逗号分隔），如 BCHUSDT, LINKUSDT"
              value={(settings.symbols ?? []).filter(s => !['BTCUSDT','ETHUSDT','SOLUSDT','XRPUSDT','DOGEUSDT','BNBUSDT','ADAUSDT','AVAXUSDT'].includes(s)).join(', ')}
              onChange={e => {
                const preset = ['BTCUSDT','ETHUSDT','SOLUSDT','XRPUSDT','DOGEUSDT','BNBUSDT','ADAUSDT','AVAXUSDT'].filter(c => (settings.symbols ?? []).includes(c));
                const custom = e.target.value.split(',').map((s: string) => s.trim()).filter(Boolean);
                set('symbols', [...preset, ...custom]);
              }}
            />
          </div>
        </div>

        {/* Risk Management */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-header header-actions" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>风险管控</span>
            <button className="btn btn-primary" onClick={saveSettings} disabled={saving} style={{ padding: '4px 12px', fontSize: 13, height: 32 }}>
              {saving ? <><span className="spinner" /> 保存中</> : '💾 保存配置'}
            </button>
          </div>

          <div className="form-group">
            <label className="form-label">单笔风险 (%)</label>
            <input
              type="number"
              className="form-input"
              step="0.1"
              min="0.1"
              max="5"
              value={settings.riskPct ?? 1}
              onChange={e => set('riskPct', +e.target.value)}
            />
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>建议不超过账户资金 2%</div>
          </div>

          <div className="form-group">
            <label className="form-label">总风险上限 (%)</label>
            <input
              type="number"
              className="form-input"
              step="0.1"
              min="0.5"
              max="20"
              value={settings.totalRiskCap ?? 3}
              onChange={e => set('totalRiskCap', +e.target.value)}
            />
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>所有币种总风险敞口上限，建议 3% ~ 5%</div>
          </div>

          <div className="form-group">
            <label className="form-label">止损比例 (%)</label>
            <input
              type="number"
              className="form-input"
              step="0.1"
              min="0.5"
              max="10"
              value={settings.slPct ?? 2}
              onChange={e => set('slPct', +e.target.value)}
            />
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>建议 1.5% ~ 2%</div>
          </div>

          <div className="form-group grid-2">
            <div style={{ gridColumn: '1 / -1' }}>
              <label className="form-label" style={{ borderBottom: '1px dashed var(--border)', paddingBottom: 8, marginBottom: 8 }}>📡 ADX 趋势过滤</label>
            </div>
            <div>
              <label className="form-label">ADX 周期</label>
              <input type="number" className="form-input" min="5" max="50" value={settings.adxPeriod ?? 14} onChange={e => set('adxPeriod', +e.target.value)} />
            </div>
            <div>
              <label className="form-label">ADX 最低阈值</label>
              <input type="number" className="form-input" min="0" max="50" value={settings.adxMin ?? 20} onChange={e => set('adxMin', +e.target.value)} />
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>ADX 低于此值时不开仓（0=不过滤）</div>
            </div>
          </div>

          <div className="form-group grid-2">
            <div style={{ gridColumn: '1 / -1' }}>
              <label className="form-label" style={{ borderBottom: '1px dashed var(--border)', paddingBottom: 8, marginBottom: 8 }}>🔺 金字塔加仓</label>
            </div>
            <div>
              <label className="form-label">最大加仓次数</label>
              <input type="number" className="form-input" min="0" max="10" value={settings.maxPyramid ?? 3} onChange={e => set('maxPyramid', +e.target.value)} />
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>0=禁用加仓</div>
            </div>
            <div>
              <label className="form-label">加仓最小间距 (%)</label>
              <input type="number" className="form-input" step="0.1" min="0.1" max="5" value={settings.pyramidMinDist ?? 0.5} onChange={e => set('pyramidMinDist', +e.target.value)} />
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>距均价至少偏离此%才允许加仓</div>
            </div>
          </div>

          <div className="form-group grid-2" style={{ alignItems: 'start' }}>
            <div style={{ gridColumn: '1 / -1' }}>
              <label className="form-label" style={{ borderBottom: '1px dashed var(--border)', paddingBottom: 8, marginBottom: 8 }}>🛡️ ATR 动态止损（可选）</label>
            </div>
            <div>
              <label className="form-label">ATR 止损</label>
              <div style={{ display: 'flex', alignItems: 'center', height: 38 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', margin: 0 }}>
                  <input type="checkbox" checked={settings.useAtrSl ?? false} onChange={e => set('useAtrSl', e.target.checked)} style={{ width: 16, height: 16, cursor: 'pointer' }} />
                  <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>启用 ATR 止损</span>
                </label>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>替代固定%止损，根据波动率动态计算</div>
            </div>
            <div>
              <label className="form-label">ATR 倍数</label>
              <input type="number" className="form-input" style={{ height: 38 }} step="0.1" min="0.5" max="5" value={settings.atrMult ?? 2} onChange={e => set('atrMult', +e.target.value)} />
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>止损距离 = ATR × 此倍数</div>
            </div>
          </div>

          <div className="form-group grid-2">
            <div style={{ gridColumn: '1 / -1' }}>
              <label className="form-label" style={{ borderBottom: '1px dashed var(--border)', paddingBottom: 8, marginBottom: 8 }}>智能分批止盈与移动止损</label>
            </div>
            <div>
              <label className="form-label">首屏止盈涨幅 (%)</label>
              <input type="number" className="form-input" step="0.1" value={settings.tpPct ?? 2} onChange={e => set('tpPct', +e.target.value)} />
            </div>
            <div>
              <label className="form-label">首屏止盈仓位比例 (%)</label>
              <input type="number" className="form-input" min="10" max="100" value={settings.tpQtyPct ?? 50} onChange={e => set('tpQtyPct', +e.target.value)} />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label className="form-label">剩余仓位：移动止损回撤距离 (%)</label>
              <input type="number" className="form-input" step="0.1" value={settings.tsPct ?? 1} onChange={e => set('tsPct', +e.target.value)} />
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>达到首屏止盈后激活。若设定 1%，则从最高点回落 1% 时自动全部清仓。</div>
            </div>
          </div>
        </div>
      </div>

      {/* 熔断保护 */}
      <div className="section" style={{ marginBottom: 16 }}>
        <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-header header-actions" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>🛡️ 熔断保护</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-outline" onClick={resetPeakEquity} style={{ padding: '4px 12px', fontSize: 13, height: 32 }}>
                🔄 重置权益峰值
              </button>
              <button className="btn btn-primary" onClick={saveSettings} disabled={saving} style={{ padding: '4px 12px', fontSize: 13, height: 32 }}>
                {saving ? <><span className="spinner" /> 保存中</> : '💾 保存配置'}
              </button>
            </div>
          </div>

          <div className="form-group">
            <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                checked={settings.circuitBreakerEnabled ?? true}
                onChange={e => set('circuitBreakerEnabled', e.target.checked)}
                style={{ width: 16, height: 16, cursor: 'pointer' }}
              />
              启用熔断保护
            </label>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
              达到阈值时自动暂停交易并发送通知
            </div>
          </div>

          <div className="grid-2" style={{ gap: 16, marginTop: 4 }}>
            <div className="form-group">
              <label className="form-label">最大回撤阈值 (%)</label>
              <input
                type="number"
                className="form-input"
                step="0.1"
                min="1"
                max="50"
                value={settings.maxDrawdownPct ?? 15}
                onChange={e => set('maxDrawdownPct', +e.target.value)}
              />
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>从权益峰值回撤超过此比例时触发</div>
            </div>
            <div className="form-group">
              <label className="form-label">回撤缓冲线 (%)</label>
              <input
                type="number"
                className="form-input"
                step="0.1"
                min="1"
                max="50"
                value={settings.drawdownBufferPct ?? 14.5}
                onChange={e => set('drawdownBufferPct', +e.target.value)}
              />
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                回撤达到此线时：<strong>禁止新开仓</strong>（持有持仓不受影响）。应低于硬熔断值，留安全余量。
              </div>
            </div>
            <div className="form-group">
              <label className="form-label">最大连续亏损天数</label>
              <input
                type="number"
                className="form-input"
                min="1"
                max="30"
                value={settings.maxConsecutiveLossDays ?? 3}
                onChange={e => set('maxConsecutiveLossDays', +e.target.value)}
              />
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>连续亏损达到此天数时触发</div>
            </div>
            <div className="form-group">
              <label className="form-label">单日最大亏损 (%)</label>
              <input
                type="number"
                className="form-input"
                step="0.1"
                min="0.5"
                max="20"
                value={settings.maxDailyLossPct ?? 5}
                onChange={e => set('maxDailyLossPct', +e.target.value)}
              />
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>当日亏损超过此比例时触发</div>
            </div>
            <div className="form-group">
              <label className="form-label">最大杠杆</label>
              <input
                type="number"
                className="form-input"
                step="0.1"
                min="1"
                max="100"
                value={settings.maxLeverage ?? 3}
                onChange={e => set('maxLeverage', +e.target.value)}
              />
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>仓位杠杆超过此倍数时触发</div>
            </div>
            <div className="form-group">
              <label className="form-label">30日亏损阈值 (%)</label>
              <input
                type="number"
                className="form-input"
                step="0.1"
                min="1"
                max="50"
                value={settings.maxMonthLossPct ?? 5}
                onChange={e => set('maxMonthLossPct', +e.target.value)}
              />
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>30日累计亏损超过此比例时触发</div>
            </div>
          </div>
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div className={`toast ${toast.type}`}>
          {toast.type === 'success' ? '✓' : '✕'} {toast.msg}
        </div>
      )}
    </>
  );
}
