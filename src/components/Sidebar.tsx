'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const navItems = [
  { href: '/', icon: '🏠', label: '主页' },
  { href: '/positions', icon: '💼', label: '持仓' },
  { href: '/logs', icon: '📝', label: '交易记录' },
  { href: '/quant-reports', icon: '📋', label: '量化分析' },
  { href: '/issues', icon: '🐛', label: '问题追踪' },
  { href: '/backtest', icon: '📊', label: '回测' },
  { href: '/optimize', icon: '🔬', label: '优化' },
  { href: '/settings', icon: '⚙️', label: '设置' },
];

export default function Sidebar() {
  // Start collapsed on tablet (768–1023px), expanded on desktop (≥1024px)
  const [collapsed, setCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false;
    const w = window.innerWidth;
    return w >= 768 && w < 1024;
  });
  const pathname = usePathname();

  // Keep in sync if the window resizes across breakpoints
  useEffect(() => {
    const handler = () => {
      const w = window.innerWidth;
      if (w >= 768 && w < 1024) setCollapsed(true);
      else if (w >= 1024) setCollapsed(false);
    };
    window.addEventListener('resize', handler);
    return () => window.removeEventListener('resize', handler);
  }, []);


  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`}>
      <div className="sidebar-logo">
        <div className="logo-icon">🤖</div>
        <div className="logo-text">
          <h1>TradingBot</h1>
          <span>EMA · RSI · MACD</span>
        </div>
      </div>
      
      <nav className="sidebar-nav">
        {navItems.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={`nav-item ${pathname === item.href ? 'active' : ''}`}
            title={collapsed ? item.label : ''}
          >
            <span className="nav-icon">{item.icon}</span>
            <span className="nav-label">{item.label}</span>
          </Link>
        ))}
      </nav>

      <div className="sidebar-footer">
        <button className="collapse-toggle" onClick={() => setCollapsed(!collapsed)}>
          <span className="nav-icon">{collapsed ? '▶' : '◀'}</span>
          <span className="nav-label">收起菜单</span>
        </button>
      </div>
    </aside>
  );
}
