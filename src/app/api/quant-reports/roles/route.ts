import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
import fs from 'fs';
import path from 'path';

const CONFIG_PATH = path.join(process.env.HOME || '/home/ubuntu', 'trading-bot-panel', 'config', 'role_config.json');

/** 全部角色定义 (唯一身份) */
const ALL_ROLES: Record<string, { label: string; icon: string; desc: string }> = {
  'data-engineer':        { label: '数据工程师',   icon: '🔧', desc: '数据质量验证、文件完整性检查' },
  'execution-specialist': { label: '执行专家',     icon: '⚡', desc: '信号⇔执行一致性检查、滑点分析' },
  'devops':               { label: 'DevOps 报告',  icon: '📋', desc: '报告聚合、DOCX 生成、交付' },
  'quant-researcher':     { label: '量化研究员',   icon: '🔬', desc: '策略研究、SDD 文档生成' },
  'backtesting':          { label: '回测专家',     icon: '📊', desc: '策略回测、参数优化' },
  'execution':            { label: '执行专家',     icon: '⚡', desc: '实盘订单跟踪、TCA' },
  'risk':                 { label: '风控经理',     icon: '🛡️', desc: '回撤、杠杆、熔断检查' },
  'performance':          { label: '绩效分析师',   icon: '📈', desc: '收益归因、衰减分析、夏普率' },
  'frontend':             { label: '前端架构师',   icon: '🎨', desc: '仪表盘、可视化方案' },
  'qa':                   { label: 'QA 测试',     icon: '✅', desc: '功能测试、UX 体验' },
  'tutor':                { label: '量化导师',     icon: '📖', desc: '策略原理教学' },
  'architect':            { label: '系统架构师',   icon: '🏗️', desc: '最终审查、架构决策' },
};

/** 每日监控角色列表 (按执行顺序) */
const DAILY_ROLES_CONFIG = [
  { key: 'data-engineer',        enabled: true },
  { key: 'execution-specialist', enabled: true },
  { key: 'devops',               enabled: true },
];

/** 双周优化角色列表 (按执行顺序) */
const OPTIMIZE_ROLES_CONFIG = [
  { key: 'data-engineer',        enabled: true },
  { key: 'quant-researcher',     enabled: true },
  { key: 'backtesting',          enabled: true },
  { key: 'execution',            enabled: true },
  { key: 'risk',                 enabled: true },
  { key: 'performance',          enabled: true },
  { key: 'frontend',             enabled: true },
  { key: 'qa',                   enabled: true },
  { key: 'tutor',                enabled: true },
  { key: 'architect',            enabled: true },
  { key: 'devops',               enabled: true },
];

interface RoleConfig {
  key: string;
  enabled: boolean;
}

interface SavedConfig {
  daily: { key: string; enabled: boolean }[];
  optimize: { key: string; enabled: boolean }[];
}

/** 读取持久化配置 */
function readConfig(): SavedConfig {
  try {
    if (!fs.existsSync(CONFIG_PATH)) {
      const defaultCfg: SavedConfig = {
        daily: DAILY_ROLES_CONFIG,
        optimize: OPTIMIZE_ROLES_CONFIG,
      };
      fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
      fs.writeFileSync(CONFIG_PATH, JSON.stringify(defaultCfg, null, 2));
      return defaultCfg;
    }
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
  } catch {
    return { daily: DAILY_ROLES_CONFIG, optimize: OPTIMIZE_ROLES_CONFIG };
  }
}

/** 将角色列表扩展为完整对象 (合并 config 与 ALL_ROLES 元信息) */
function enrichRoles(roleList: RoleConfig[], mode: 'daily' | 'optimize') {
  return roleList.map(r => ({
    ...r,
    ...ALL_ROLES[r.key] || { label: r.key, icon: '❓', desc: '' },
  }));
}

/** 计算不重复角色数 (统计所有 key 去重) */
function countUnique(roles: SavedConfig): number {
  const set = new Set<string>();
  for (const r of roles.daily) set.add(r.key);
  for (const r of roles.optimize) set.add(r.key);
  return set.size;
}

export async function GET() {
  const config = readConfig();
  const daily = enrichRoles(config.daily, 'daily');
  const optimize = enrichRoles(config.optimize, 'optimize');

  return NextResponse.json({
    totalUnique: countUnique(config),
    daily,
    optimize,
    dailyEnabledCount: daily.filter(r => r.enabled).length,
    optimizeEnabledCount: optimize.filter(r => r.enabled).length,
  });
}

export async function PUT(req: Request) {
  try {
    const body = await req.json();
    const { mode, key, enabled } = body;

    if (!['daily', 'optimize'].includes(mode)) {
      return NextResponse.json({ error: 'mode must be "daily" or "optimize"' }, { status: 400 });
    }
    if (!key || typeof enabled !== 'boolean') {
      return NextResponse.json({ error: 'key (string) and enabled (boolean) required' }, { status: 400 });
    }

    const config = readConfig();
    const list = config[mode as 'daily' | 'optimize'];
    const idx = list.findIndex(r => r.key === key);
    if (idx === -1) {
      return NextResponse.json({ error: `Role "${key}" not found in ${mode}` }, { status: 404 });
    }

    list[idx].enabled = enabled;

    fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));

    const daily = enrichRoles(config.daily, 'daily');
    const optimize = enrichRoles(config.optimize, 'optimize');

    return NextResponse.json({
      totalUnique: countUnique(config),
      daily,
      optimize,
      dailyEnabledCount: daily.filter(r => r.enabled).length,
      optimizeEnabledCount: optimize.filter(r => r.enabled).length,
      saved: true,
    });
  } catch (err: any) {
    return NextResponse.json({ error: `保存配置失败: ${err.message}` }, { status: 500 });
  }
}
