'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { globalCache } from '@/lib/cache';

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

const navItems = [
  { href: '/', icon: '🏠', label: '主页' },
  { href: '/backtest', icon: '📊', label: '回测' },
  { href: '/optimize', icon: '🔬', label: '优化' },
  { href: '/positions', icon: '💼', label: '持仓' },
  { href: '/report', icon: '📋', label: '交易报告' },
  { href: '/logs', icon: '📝', label: '日志' },
  { href: '/settings', icon: '⚙️', label: '设置' },
];

export default function Sidebar() {
  const [collapsed, setCollapsed] = useState(false);
  const pathname = usePathname();
  const isMobile = useMediaQuery('(max-width: 768px)');
  const botActive = globalCache.botActive === true;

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
            <span className="nav-icon">
              {item.icon}
              {item.href === '/' && (
                <span
                  className={`bot-status-dot ${botActive ? 'active' : 'inactive'}`}
                />
              )}
            </span>
            <span className="nav-label">{item.label}</span>
          </Link>
        ))}
      </nav>

      {!isMobile && (
        <div className="sidebar-footer">
          <button className="collapse-toggle" onClick={() => setCollapsed(!collapsed)}>
            <span className="nav-icon">{collapsed ? '▶' : '◀'}</span>
            <span className="nav-label">收起菜单</span>
          </button>
        </div>
      )}
    </aside>
  );
}
