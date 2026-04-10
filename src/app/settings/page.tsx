'use client';
import { useState, useEffect } from 'react';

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
  cooldownBars?: number;
}

type ToastState = { msg: string; type: 'success' | 'error' } | null;

export default function SettingsPage() {
  const [settings, setSettings] = useState<Settings>({
    exchange: 'binance',
    interval: '1h',
    riskPct: 1,
    slPct: 2,
    cooldownBars: 3,
  });
  const [showKey, setShowKey] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [toast, setToast] = useState<ToastState>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    fetch('/api/settings')
      .then(r => r.json())
      .then(data => setSettings(prev => ({ ...prev, ...data })))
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
      if (!res.ok) throw new Error();
      showToast('设置已保存', 'success');
    } catch {
      showToast('保存失败，请重试', 'error');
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
            <input
              type="text"
              className="form-input form-input-mono"
              placeholder="-100123456789"
              value={settings.tgChatId ?? ''}
              onChange={e => set('tgChatId', e.target.value)}
            />
          </div>

          <div style={{ marginTop: 'auto', paddingTop: 10 }}>
            <button className="btn btn-outline" style={{ width: '100%', justifyContent: 'center' }} onClick={testTelegram} disabled={testing}>
              {testing ? <><span className="spinner" /> 发送中...</> : '📨 发送测试消息'}
            </button>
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
