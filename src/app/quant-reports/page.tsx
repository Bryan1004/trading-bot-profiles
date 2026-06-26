'use client';
import { useState, useEffect, useCallback } from 'react';

interface RoleInfo {
  key: string;
  label: string;
  icon: string;
  desc: string;
  enabled: boolean;
}

interface RoleCatalog {
  totalUnique: number;
  daily: RoleInfo[];
  optimize: RoleInfo[];
  dailyEnabledCount: number;
  optimizeEnabledCount: number;
}

interface ReportMeta {
  key: string;
  label: string;
  icon: string;
  content: string;
  desc: string;
  hasContent: boolean;
  preview: string;
  checklist: { id: string; text: string; status: string }[];
  file?: string;
  fileList?: string[];
}

interface DateInfo {
  date: string;
  mode: 'daily' | 'optimize';
  modeLabel: string;
  preview?: string;
}

interface DateDetail {
  date: string;
  mode: 'daily' | 'optimize';
  modeLabel: string;
  reports: ReportMeta[];
  summary?: string;
}

const MODE_TAG_COLORS: Record<string, { bg: string; color: string; border: string }> = {
  'daily': { bg: 'rgba(59,130,246,0.12)', color: '#60a5fa', border: 'rgba(59,130,246,0.25)' },
  'optimize': { bg: 'rgba(139,92,246,0.12)', color: '#a78bfa', border: 'rgba(139,92,246,0.25)' },
  'manual': { bg: 'rgba(249,115,22,0.12)', color: '#fb923c', border: 'rgba(249,115,22,0.25)' },
};

function formatDate(dateStr: string) {
  const isManual = dateStr.endsWith('-manual');
  const baseDate = isManual ? dateStr.replace('-manual', '') : dateStr;
  const d = new Date(baseDate + 'T12:00:00');
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
  return {
    full: dateStr,
    display: isManual ? baseDate.slice(5) + ' 手动' : baseDate.slice(5),
    weekday: weekdays[d.getDay()],
    monthDay: `${parseInt(baseDate.slice(5, 7))}月${parseInt(baseDate.slice(8))}日`,
  };
}

export default function QuantReportsPage() {
  const [dates, setDates] = useState<DateInfo[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [detail, setDetail] = useState<DateDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | 'daily' | 'optimize' | 'manual'>('all');
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const [searchTerm, setSearchTerm] = useState('');

  // 角色配置状态
  const [roleCatalog, setRoleCatalog] = useState<RoleCatalog | null>(null);
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [roleSaving, setRoleSaving] = useState(false);

  // 获取角色目录
  const fetchRoles = useCallback(async () => {
    try {
      const res = await fetch('/api/quant-reports/roles');
      if (res.ok) {
        setRoleCatalog(await res.json());
      }
    } catch {}
  }, []);

  // 获取日期列表
  const fetchDates = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/quant-reports');
      const json = await res.json();
      if (json.dates) {
        setDates(json.dates);
        if (json.dates.length > 0 && !selectedDate) {
          setSelectedDate(json.dates[0].date);
        }
      }
    } catch {
      setError('加载报告列表失败');
    } finally {
      setLoading(false);
    }
  }, [selectedDate]);

  // 获取日期详情
  const fetchDetail = useCallback(async (date: string) => {
    if (!date) return;
    try {
      setDetailLoading(true);
      const res = await fetch(`/api/quant-reports?date=${date}`);
      if (!res.ok) {
        setDetail(null);
        return;
      }
      const json = await res.json();
      setDetail(json);
      // 不自动展开 — 由用户手动点击
      setExpandedKeys(new Set());
    } catch {
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => { fetchRoles(); }, []);
  useEffect(() => { fetchDates(); }, [fetchDates]);
  useEffect(() => { fetchDetail(selectedDate); }, [selectedDate, fetchDetail]);

  const filteredDates = dates.filter(d => modeFilter === 'all' || d.mode === modeFilter);

  const toggleExpand = (key: string) => {
    setExpandedKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // 角色切换
  const toggleRole = (mode: 'daily' | 'optimize', key: string) => {
    if (!roleCatalog) return;
    setRoleCatalog(prev => {
      if (!prev) return prev;
      const list = mode === 'daily' ? [...prev.daily] : [...prev.optimize];
      const idx = list.findIndex(r => r.key === key);
      if (idx === -1) return prev;
      list[idx] = { ...list[idx], enabled: !list[idx].enabled };
      return {
        ...prev,
        daily: mode === 'daily' ? list : prev.daily,
        optimize: mode === 'optimize' ? list : prev.optimize,
        dailyEnabledCount: mode === 'daily'
          ? list.filter(r => r.enabled).length
          : prev.dailyEnabledCount,
        optimizeEnabledCount: mode === 'optimize'
          ? list.filter(r => r.enabled).length
          : prev.optimizeEnabledCount,
      };
    });
  };

  // 保存角色配置
  const saveRoleConfig = async () => {
    if (!roleCatalog) return;
    setRoleSaving(true);
    try {
      // 逐个保存变更
      for (const role of roleCatalog.daily) {
        await fetch('/api/quant-reports/roles', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'daily', key: role.key, enabled: role.enabled }),
        });
      }
      for (const role of roleCatalog.optimize) {
        await fetch('/api/quant-reports/roles', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'optimize', key: role.key, enabled: role.enabled }),
        });
      }
      // 重新读取确认
      await fetchRoles();
      setShowRoleModal(false);
    } catch (e) {
      console.error('保存失败', e);
    } finally {
      setRoleSaving(false);
    }
  };

  // 简单 Markdown 渲染
  function renderMarkdown(text: string) {
    if (!text) return '<p class="text-muted" style="padding: 12px; font-style: italic;">暂无内容</p>';

    let html = text
      // 标题
      .replace(/^### (.+)$/gm, '<h4>$1</h4>')
      .replace(/^## (.+)$/gm, '<h3>$1</h3>')
      .replace(/^# (.+)$/gm, '<h2>$1</h2>')
      // 表格
      .replace(/\|(.+)\|/g, (m: string) => {
        if (m.includes('---')) return '';
        const cells = m.split('|').filter(Boolean).map(c => c.trim());
        if (cells.length === 0) return '';
        return `<tr>${cells.map(c => {
          const isNum = /^[-\d.,%$✅❌⚠️]+$/.test(c);
          return isNum ? `<td style="text-align:right;font-family:JetBrains Mono,monospace">${c}</td>` : `<td>${c}</td>`;
        }).join('')}</tr>`;
      })
      // 粗体
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      // 行内代码
      .replace(/`(.+?)`/g, '<code>$1</code>')
      // 列表
      .replace(/^- (.+)$/gm, '<li>$1</li>')
      // 换行
      .replace(/\n\n/g, '</p><p>')
      .replace(/\n/g, '<br>');

    return html;
  }

  return (
    <>
      <div className="page-header">
        <div className="header-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h2>📋 量化分析</h2>
            <p>每日监控 & 双周优化 — 各角色分析报告一览</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {['all', 'daily', 'optimize', 'manual'].map(m => (
              <button
                key={m}
                onClick={() => setModeFilter(m as any)}
                className={`btn ${modeFilter === m ? 'btn-primary' : 'btn-outline'}`}
                style={{ fontSize: 12, padding: '5px 10px' }}
              >
                {m === 'all' ? '全部' : m === 'daily' ? '📋 每日' : m === 'optimize' ? '🔬 双周' : '🖐️ 手动'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="quant-layout">
        {/* 左侧：日期列表 */}
        <aside className="quant-sidebar">
          <div className="quant-date-search">
            <input
              type="text"
              placeholder="搜索日期..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="quant-search-input"
            />
          </div>
          <div className="quant-date-list">
            {loading ? (
              <div className="quant-loading">加载中...</div>
            ) : filteredDates.length === 0 ? (
              <div className="quant-loading">暂无数据</div>
            ) : (
              filteredDates
                .filter(d => !searchTerm || d.date.includes(searchTerm))
                .map(d => {
                  const fmt = formatDate(d.date);
                  const tagColor = MODE_TAG_COLORS[d.mode];
                  return (
                    <div
                      key={d.date}
                      className={`quant-date-item ${selectedDate === d.date ? 'active' : ''}`}
                      onClick={() => setSelectedDate(d.date)}
                    >
                      <div className="quant-date-top">
                        <span className="quant-date-num">{fmt.display}</span>
                        <span className="quant-date-weekday">周{fmt.weekday}</span>
                      </div>
                      <span
                        className="quant-mode-tag"
                        style={{
                          background: tagColor.bg,
                          color: tagColor.color,
                          border: `1px solid ${tagColor.border}`,
                        }}
                      >
                        {d.modeLabel}
                      </span>
                      {d.preview && (
                        <div className="quant-date-preview">{d.preview.slice(0, 80)}...</div>
                      )}
                    </div>
                  );
                })
            )}
          </div>
        </aside>

        {/* 右侧：报告详情 */}
        <main className="quant-main">
          {/* 角色概览卡片 */}
          {roleCatalog && (
            <div className="role-overview-bar" onClick={() => setShowRoleModal(true)} style={{ cursor: 'pointer' }}>
              <span className="role-overview-icon">👥</span>
              <span className="role-overview-text">
                <strong>共 {roleCatalog.totalUnique} 个角色身份</strong>
              </span>
              <span className="role-overview-modes">
                <span className="role-overview-tag daily-tag">📋 每日: {roleCatalog.dailyEnabledCount}</span>
                <span className="role-overview-tag optimize-tag">🔬 双周: {roleCatalog.optimizeEnabledCount}</span>
              </span>
              <span className="role-overview-action">⚙️ 配置</span>
            </div>
          )}

          {detailLoading ? (
            <div className="quant-loading-large">加载分析报告中...</div>
          ) : !detail ? (
            <div className="quant-empty">
              <div style={{ fontSize: 48, marginBottom: 12 }}>📭</div>
              <p>选择左侧日期查看报告</p>
            </div>
          ) : (
            <>
              {/* 日期间隔栏 */}
              <div className="quant-date-header">
                <span className="quant-date-title">{formatDate(detail.date).monthDay}</span>
                <span
                  className="quant-mode-tag-large"
                  style={{
                    background: MODE_TAG_COLORS[detail.mode].bg,
                    color: MODE_TAG_COLORS[detail.mode].color,
                    border: `1px solid ${MODE_TAG_COLORS[detail.mode].border}`,
                  }}
                >
                  {detail.modeLabel}
                </span>
                <span className="quant-report-count">
                  {detail.reports.filter(r => r.hasContent).length} 个角色报告
                </span>
              </div>

              {/* 角色报告卡片 */}
              <div className="quant-roles-grid">
                {detail.reports.map(report => (
                  <div key={report.key} className={`quant-role-card ${!report.hasContent ? 'empty' : ''}`}>
                    <div className="quant-role-header" onClick={() => report.hasContent && toggleExpand(report.key)}>
                      <div className="quant-role-info">
                        <span className="quant-role-icon">{report.icon}</span>
                        <div>
                          <span className="quant-role-name">{report.label}</span>
                          <span className="quant-role-desc">{report.desc}</span>
                        </div>
                      </div>
                      <div className="quant-role-actions">
                        {report.hasContent ? (
                          <span className={`quant-expand-btn ${expandedKeys.has(report.key) ? 'expanded' : ''}`}>
                            ▶
                          </span>
                        ) : (
                          <span className="quant-no-data">暂无数据</span>
                        )}
                        {report.fileList && report.fileList.length > 0 && (
                          <span className="quant-file-badge">{report.fileList.length} 文件</span>
                        )}
                      </div>
                    </div>
                    {/* 折叠时显示概览 + 检查清单 */}
                    {!expandedKeys.has(report.key) && report.hasContent && (
                      <>
                        {report.preview && (
                          <div className="quant-role-preview">{report.preview}</div>
                        )}
                        {report.checklist && report.checklist.length > 0 && (
                          <div className="quant-role-checklist">
                            {report.checklist.map(item => (
                              <span
                                key={item.id}
                                className={`checklist-badge ${item.status}`}
                                title={`${item.id}: ${item.text}`}
                              >
                                {item.text} {item.status === 'pass' ? '✅' : item.status === 'fail' ? '❌' : '⬜'}
                              </span>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                    {expandedKeys.has(report.key) && report.hasContent && (
                      <div className="quant-role-content">
                        <div
                          className="quant-markdown"
                          dangerouslySetInnerHTML={{ __html: renderMarkdown(report.content) }}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Summary (优化模式) */}
              {detail.summary && (
                <div className="quant-summary-section">
                  <div className="quant-summary-header" onClick={() => toggleExpand('__summary__')}>
                    <span>📑 综合摘要</span>
                    <span className={`quant-expand-btn ${expandedKeys.has('__summary__') ? 'expanded' : ''}`}>▶</span>
                  </div>
                  {expandedKeys.has('__summary__') && (
                    <div className="quant-role-content">
                      <div
                        className="quant-markdown"
                        dangerouslySetInnerHTML={{ __html: renderMarkdown(detail.summary) }}
                      />
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* 角色配置弹窗 */}
      {showRoleModal && roleCatalog && (
        <div className="role-modal-overlay" onClick={() => setShowRoleModal(false)}>
          <div className="role-modal" onClick={e => e.stopPropagation()}>
            <div className="role-modal-header">
              <h3>👥 角色配置</h3>
              <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                共 {roleCatalog.totalUnique} 个角色身份（每日 {roleCatalog.dailyEnabledCount} 个 · 双周 {roleCatalog.optimizeEnabledCount} 个）
              </span>
              <button className="role-modal-close" onClick={() => setShowRoleModal(false)}>✕</button>
            </div>

            <div className="role-modal-body">
              {/* 每日监控 */}
              <div className="role-mode-section">
                <div className="role-mode-title" style={{ color: '#60a5fa' }}>
                  📋 每日监控 — {roleCatalog.daily.length} 个角色
                </div>
                <div className="role-mode-desc">每天 12:00 CST 运行，自动生成监控报告</div>
                {roleCatalog.daily.map(role => (
                  <label key={role.key} className="role-item">
                    <div className="role-item-info">
                      <span className="role-item-icon">{role.icon}</span>
                      <div>
                        <span className="role-item-name">{role.label}</span>
                        <span className="role-item-desc">{role.desc}</span>
                      </div>
                    </div>
                    <div
                      className={`role-toggle ${role.enabled ? 'on' : 'off'}`}
                      onClick={() => toggleRole('daily', role.key)}
                    >
                      <div className="role-toggle-knob" />
                    </div>
                  </label>
                ))}
              </div>

              {/* 双周优化 */}
              <div className="role-mode-section">
                <div className="role-mode-title" style={{ color: '#a78bfa' }}>
                  🔬 双周优化 — {roleCatalog.optimize.length} 个角色
                </div>
                <div className="role-mode-desc">每月 1 日、15 日运行，全量 Pipeline（含策略研究、回测、风控等）</div>
                {roleCatalog.optimize.map(role => (
                  <label key={role.key} className="role-item">
                    <div className="role-item-info">
                      <span className="role-item-icon">{role.icon}</span>
                      <div>
                        <span className="role-item-name">{role.label}</span>
                        <span className="role-item-desc">{role.desc}</span>
                      </div>
                    </div>
                    <div
                      className={`role-toggle ${role.enabled ? 'on' : 'off'}`}
                      onClick={() => toggleRole('optimize', role.key)}
                    >
                      <div className="role-toggle-knob" />
                    </div>
                  </label>
                ))}
              </div>
            </div>

            <div className="role-modal-footer">
              <button className="btn btn-outline" onClick={() => { fetchRoles(); setShowRoleModal(false); }}>
                取消
              </button>
              <button className="btn btn-primary" onClick={saveRoleConfig} disabled={roleSaving}>
                {roleSaving ? '保存中...' : '保存配置'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
