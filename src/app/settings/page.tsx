'use client';
import { useState, useEffect } from 'react';
import { globalCache } from '@/lib/cache';

/* ── useMediaQuery hook (shared pattern from Sidebar) ── */
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia(query);
    setMatches(mql.matches);
    const handler = (e: MediaQueryListEvent) => setMatches(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, [query]);
  return matches;
}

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
}

interface TestResult {
  status: 'testing' | 'ok' | 'error';
  detail: string;
}

type ToastState = { msg: string; type: 'success' | 'error' } | null;

const DEFAULTS: Settings = {
  exchange: 'binance',
  interval: '1h',
  riskPct: 1,
  slPct: 2,
  tpPct: 2,
  tpQtyPct: 50,
  tsPct: 1,
  cooldownBars: 3,
};

/* ── Section keys for mobile collapsible toggles ── */
type SectionKey = 'exchange' | 'telegram' | 'strategy' | 'risk';

export default function SettingsPage() {
  const isMobile = useMediaQuery('(max-width: 768px)');
  const [settings, setSettings] = useState<Settings>(globalCache.settingsData || { ...DEFAULTS });
  const [showKey, setShowKey] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [toast, setToast] = useState<ToastState>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [exchangeTest, setExchangeTest] = useState<TestResult | null>(null);

  /* Mobile collapsible sections: all open by default */
  const [collapsed, setCollapsed] = useState<Record<SectionKey, boolean>>({
    exchange: false,
    telegram: false,
    strategy: false,
    risk: false,
  });

  useEffect(() => {
    if (globalCache.settingsLoaded) return;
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

  const set = (key: keyof Settings, val: string | number | boolean) =>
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

  const testExchange = async () => {
    if (!settings.apiKey || !settings.apiSecret) {
      showToast('请先填写 API Key 和 Secret', 'error');
      return;
    }
    setExchangeTest({ status: 'testing', detail: '正在验证连接…' });
    try {
      const res = await fetch('/api/balance');
      const data = await res.json();
      if (res.ok && data.balances) {
        const total = Object.keys(data.balances).length;
        setExchangeTest({ status: 'ok', detail: `连接成功 ✓  共 ${total} 个币种可用` });
      } else {
        setExchangeTest({ status: 'error', detail: data.error || 'API 返回异常' });
      }
    } catch {
      setExchangeTest({ status: 'error', detail: '请求失败，请检查网络或 API 配置' });
    }
  };

  const resetDefaults = () => {
    setSettings({ ...DEFAULTS });
    showToast('已重置为默认值，请保存生效', 'success');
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

  const toggleSection = (key: SectionKey) =>
    setCollapsed(prev => ({ ...prev, [key]: !prev[key] }));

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
        {/* ── Exchange API ── */}
        <SectionWrapper
          isMobile={isMobile}
          collapsed={collapsed.exchange}
          onToggle={() => toggleSection('exchange')}
          title="交易所 API"
        >
          <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
            <div className="card-header header-actions" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>交易所 API</span>
              {!isMobile && (
                <button className="btn btn-primary" onClick={saveSettings} disabled={saving} style={{ padding: '4px 12px', fontSize: 13, height: 32 }}>
                  {saving ? <><span className="spinner" /> 保存中</> : '💾 保存配置'}
                </button>
              )}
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
                <button
                  className="btn btn-outline settings-toggle-btn"
                  style={{ flexShrink: 0 }}
                  onClick={() => setShowKey(v => !v)}
                >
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
                <button
                  className="btn btn-outline settings-toggle-btn"
                  style={{ flexShrink: 0 }}
                  onClick={() => setShowSecret(v => !v)}
                >
                  {showSecret ? '隐藏' : '显示'}
                </button>
              </div>
            </div>

            {/* Test Exchange Connection */}
            <div className="form-group">
              <button
                className="btn btn-outline"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={testExchange}
                disabled={exchangeTest?.status === 'testing'}
              >
                {exchangeTest?.status === 'testing' ? (
                  <><span className="spinner" /> 测试中…</>
                ) : (
                  '🔌 测试交易所连接'
                )}
              </button>
              {exchangeTest && (
                <div className={`settings-test-result ${exchangeTest.status}`}>
                  {exchangeTest.detail}
                </div>
              )}
            </div>

            <div style={{ marginTop: 'auto', paddingTop: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: 7, fontSize: 11, color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                <span>🔒 凭证仅本地保存</span>
              </div>
            </div>
          </div>
        </SectionWrapper>

        {/* ── Telegram ── */}
        <SectionWrapper
          isMobile={isMobile}
          collapsed={collapsed.telegram}
          onToggle={() => toggleSection('telegram')}
          title="TELEGRAM 通知"
        >
          <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
            <div className="card-header header-actions" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>TELEGRAM 通知</span>
              {!isMobile && (
                <button className="btn btn-primary" onClick={saveSettings} disabled={saving} style={{ padding: '4px 12px', fontSize: 13, height: 32 }}>
                  {saving ? <><span className="spinner" /> 保存中</> : '💾 保存配置'}
                </button>
              )}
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
                  inputMode="url"
                  autoCapitalize="off"
                  autoCorrect="off"
                />
                <button
                  className="btn btn-outline settings-toggle-btn"
                  style={{ flexShrink: 0 }}
                  onClick={() => setShowToken(v => !v)}
                >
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
                  inputMode="numeric"
                  autoCapitalize="off"
                  autoCorrect="off"
                />
                <button className="btn btn-outline settings-toggle-btn" style={{ flexShrink: 0 }} onClick={testTelegram} disabled={testing}>
                  {testing ? <><span className="spinner" /> 发送中</> : '📨 测试消息'}
                </button>
              </div>
            </div>
          </div>
        </SectionWrapper>
      </div>

      <div className="grid-2 section">
        {/* ── Strategy Params ── */}
        <SectionWrapper
          isMobile={isMobile}
          collapsed={collapsed.strategy}
          onToggle={() => toggleSection('strategy')}
          title="策略参数"
        >
          <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
            <div className="card-header header-actions" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>策略参数</span>
              {!isMobile && (
                <button className="btn btn-primary" onClick={saveSettings} disabled={saving} style={{ padding: '4px 12px', fontSize: 13, height: 32 }}>
                  {saving ? <><span className="spinner" /> 保存中</> : '💾 保存配置'}
                </button>
              )}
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
          </div>
        </SectionWrapper>

        {/* ── Risk Management ── */}
        <SectionWrapper
          isMobile={isMobile}
          collapsed={collapsed.risk}
          onToggle={() => toggleSection('risk')}
          title="风险管控"
        >
          <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
            <div className="card-header header-actions" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>风险管控</span>
              {!isMobile && (
                <button className="btn btn-primary" onClick={saveSettings} disabled={saving} style={{ padding: '4px 12px', fontSize: 13, height: 32 }}>
                  {saving ? <><span className="spinner" /> 保存中</> : '💾 保存配置'}
                </button>
              )}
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
        </SectionWrapper>
      </div>

      {/* ── Bottom action bar (sticky on mobile) ── */}
      {isMobile && (
        <div className="settings-sticky-bar">
          <div style={{ display: 'flex', gap: 8, width: '100%', flexWrap: 'wrap' }}>
            <button
              className="btn btn-outline"
              style={{ flex: 1, minWidth: 80, justifyContent: 'center' }}
              onClick={resetDefaults}
            >
              ↩️ 重置默认
            </button>
            <button
              className="btn btn-primary"
              style={{ flex: 2, minWidth: 120, justifyContent: 'center', height: 44 }}
              onClick={saveSettings}
              disabled={saving}
            >
              {saving ? <><span className="spinner" /> 保存中</> : '💾 保存配置'}
            </button>
          </div>
        </div>
      )}

      {/* ── Desktop reset button ── */}
      {!isMobile && (
        <div style={{ textAlign: 'center', marginTop: 8, marginBottom: 16 }}>
          <button
            className="btn btn-outline"
            style={{ fontSize: 12, padding: '6px 16px' }}
            onClick={resetDefaults}
          >
            ↩️ 重置为默认值
          </button>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className={`toast ${toast.type}`}>
          {toast.type === 'success' ? '✓' : '✕'} {toast.msg}
        </div>
      )}
    </>
  );
}

/* ── Mobile collapsible wrapper ── */
function SectionWrapper({
  isMobile,
  collapsed,
  onToggle,
  title,
  children,
}: {
  isMobile: boolean;
  collapsed: boolean;
  onToggle: () => void;
  title: string;
  children: React.ReactNode;
}) {
  if (!isMobile) return <>{children}</>;

  return (
    <div className="settings-collapsible-section">
      <button
        className="settings-section-toggle"
        onClick={onToggle}
        aria-expanded={!collapsed}
      >
        <span>{title}</span>
        <span className="settings-toggle-icon">{collapsed ? '+' : '−'}</span>
      </button>
      {!collapsed && <div className="settings-section-body">{children}</div>}
    </div>
  );
}
