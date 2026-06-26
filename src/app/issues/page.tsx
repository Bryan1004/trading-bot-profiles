'use client';
import { useState, useEffect, useCallback } from 'react';

interface Issue {
  issueKey: string;
  date: string;
  role: string;
  checkId: string;
  text: string;
  status: 'open' | 'resolved';
  resolvedAt?: string;
}

interface IssuesData {
  total: number;
  openCount: number;
  resolvedCount: number;
  issues: Issue[];
}

const ROLE_LABELS: Record<string, string> = {
  'data engineer': '数据工程师',
  'execution specialist': '执行专家',
  'devops': 'DevOps',
  'quant researcher': '量化研究员',
  'backtesting': '回测专家',
  'risk': '风控经理',
  'performance': '绩效分析师',
  'frontend': '前端架构师',
  'qa': 'QA测试',
  'tutor': '量化导师',
  'architect': '系统架构师',
};

export default function IssuesPage() {
  const [data, setData] = useState<IssuesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'open' | 'resolved'>('open');

  const fetchIssues = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/issues');
      if (res.ok) setData(await res.json());
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => { fetchIssues(); }, [fetchIssues]);

  const toggleResolve = async (issueKey: string, current: string) => {
    try {
      await fetch('/api/issues', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issueKey, resolved: current === 'open' }),
      });
      fetchIssues();
    } catch {}
  };

  const filtered = data?.issues.filter(i =>
    filter === 'all' ? true : i.status === filter
  ) || [];

  return (
    <>
      <div className="page-header">
        <div className="header-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h2>🐛 问题追踪</h2>
            <p>每日检查清单中检测到的问题 — 标记已解决</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {(['open', 'resolved'] as const).map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`btn ${filter === f ? 'btn-primary' : 'btn-outline'}`}
                style={{ fontSize: 12, padding: '5px 10px' }}
              >
                {f === 'open' ? `🔴 未解决 (${data?.openCount || 0})` : `🟢 已解决 (${data?.resolvedCount || 0})`}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="issues-table-wrap">
        {loading ? (
          <div className="quant-loading-large">加载中...</div>
        ) : !data || filtered.length === 0 ? (
          <div className="quant-empty">
            <div style={{ fontSize: 48, marginBottom: 12 }}>🎉</div>
            <p>{filter === 'resolved' ? '暂无已解决的问题' : '没有待解决的问题'}</p>
          </div>
        ) : (
          <table className="data-table issues-table">
            <thead>
              <tr>
                <th style={{ width: 100 }}>日期</th>
                <th style={{ width: 110 }}>来源角色</th>
                <th style={{ width: 60 }}>编号</th>
                <th>问题描述</th>
                <th style={{ width: 105 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(issue => (
                <tr key={issue.issueKey} className={issue.status === 'resolved' ? 'issue-resolved' : ''}>
                  <td className="issues-date">{issue.date}</td>
                  <td>
                    <span className="issues-role-badge">{ROLE_LABELS[issue.role] || issue.role}</span>
                  </td>
                  <td className="mono">{issue.checkId}</td>
                  <td className="issues-desc">{issue.text}</td>
                  <td>
                    <button
                      className={`btn ${issue.status === 'open' ? 'btn-primary' : 'btn-outline'}`}
                      style={{ fontSize: 11, padding: '3px 8px', whiteSpace: 'nowrap' }}
                      onClick={() => toggleResolve(issue.issueKey, issue.status)}
                    >
                      {issue.status === 'open' ? '标记已解决' : '重新打开'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
