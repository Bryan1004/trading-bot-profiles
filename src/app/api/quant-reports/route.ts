import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
import fs from 'fs';
import path from 'path';

const CRON_OUTPUT = path.join(process.env.HOME || '/home/ubuntu', '.hermes', 'cron', 'output');

/** 所有角色定义 */
const ALL_ROLES: { key: string; label: string; icon: string; desc: string }[] = [
  { key: 'data-engineer',       label: '数据工程师',   icon: '🔧', desc: '数据质量验证、文件完整性检查' },
  { key: 'execution-specialist',label: '执行专家',     icon: '⚡', desc: '信号⇔执行一致性检查、滑点分析' },
  { key: 'devops',              label: 'DevOps 报告',  icon: '📋', desc: '报告聚合、DOCX 生成、交付' },
  { key: 'quant-researcher',    label: '量化研究员',   icon: '🔬', desc: '策略研究、SDD 文档生成' },
  { key: 'backtesting',         label: '回测专家',     icon: '📊', desc: '策略回测、参数优化' },
  { key: 'risk',                label: '风控经理',     icon: '🛡️', desc: '回撤、杠杆、熔断检查' },
  { key: 'performance',         label: '绩效分析师',   icon: '📈', desc: '收益归因、衰减分析、夏普率' },
  { key: 'frontend',            label: '前端架构师',   icon: '🎨', desc: '仪表盘、可视化方案' },
  { key: 'qa',                  label: 'QA 测试',      icon: '✅', desc: '功能测试、UX 体验' },
  { key: 'tutor',               label: '量化导师',     icon: '📖', desc: '策略原理教学' },
  { key: 'architect',           label: '系统架构师',   icon: '🏗️', desc: '最终审查、架构决策' },
];

/** 每日监控角色 key */
const DAILY_KEYS = new Set(['data-engineer', 'execution-specialist', 'devops']);

/** 双周优化角色 key */
const OPTIMIZE_KEYS = new Set([
  'data-engineer', 'quant-researcher', 'backtesting', 'execution-specialist',
  'risk', 'performance', 'frontend', 'qa', 'tutor', 'architect', 'devops',
]);

/** 从 .md 文件中提取 YAML frontmatter 的 tag 字段 */
function extractTag(content: string): string | null {
  const m = content.match(/^---\s*\n([\s\S]+?)\n---/);
  if (!m) return null;
  const fm = m[1];
  const tagMatch = fm.match(/^tag:\s*(.+)$/m);
  return tagMatch ? tagMatch[1].trim() : null;
}

function readFileSafe(p: string): string {
  try {
    if (!fs.existsSync(p)) return '';
    return fs.readFileSync(p, 'utf-8');
  } catch { return ''; }
}

/**
 * 从报告中提取检查清单
 */
function extractChecklist(content: string): { id: string; text: string; status: 'pass' | 'fail' | 'unknown' }[] {
  if (!content) return [];
  const lines = content.split('\n');
  const items: { id: string; text: string; status: 'pass' | 'fail' | 'unknown' }[] = [];
  let inChecklist = false;

  for (const line of lines) {
    const t = line.trim();
    if (t.startsWith('## 检查清单') || t.startsWith('## Checklist')) { inChecklist = true; continue; }
    if (inChecklist && (t.startsWith('## ') || t.startsWith('# '))) break;
    if (!inChecklist || !t.startsWith('|') || t.includes('---')) continue;
    const cells = t.split('|').filter(Boolean).map(c => c.trim().replace(/\*\*/g, ''));
    if (cells.length < 3) continue;
    const id = cells[0];
    if (!/^[A-Z]{2}-\d{2}$/.test(id)) continue;
    const text = cells.length >= 3 ? cells[cells.length - 2] : cells[1];
    const statusCell = cells[cells.length - 1];
    let status: 'pass' | 'fail' | 'unknown' = 'unknown';
    if (statusCell.includes('✅') || statusCell.toLowerCase().includes('pass')) status = 'pass';
    else if (statusCell.includes('❌') || statusCell.toLowerCase().includes('fail')) status = 'fail';
    items.push({ id, text, status });
  }
  return items;
}

/**
 * 从报告中提取预览摘要
 */
function generatePreview(content: string): string {
  if (!content || content.length < 50) return '';
  const lines = content.split('\n');
  const maxLen = 110;

  // 评分行
  const scorePatterns = [
    /^#*\s*\*?\*?Overall\s*(?:Data Quality\s*)?Score\*?\*?:\s*(.+)$/i,
    /^#*\s*\*?\*?(?:综合|总体|整体)评[分级]\*?\*?[:：]\s*(.+)$/,
    /^#*\s*\*?\*?(?:综合|总体|执行)?\s*(?:评分|评级|健康)\*?\*?[:：]\s*(.+)$/,
  ];
  for (let i = 0; i < Math.min(25, lines.length); i++) {
    for (const pat of scorePatterns) {
      const m = lines[i].match(pat);
      if (m) {
        let text = m[1].trim().replace(/\*\*/g, '');
        if (text.length < 3) continue;
        // 追加表格评分
        for (let j = i + 1; j < Math.min(i + 16, lines.length); j++) {
          const next = lines[j].trim();
          if (next.startsWith('|') && (next.includes('Overall') || next.includes('综合'))) {
            const cells = next.split('|').filter(Boolean).map(c => c.trim().replace(/\*\*/g, ''));
            if (cells.length >= 4) { text += ' · 各维度: ' + cells[cells.length - 1]; break; }
          }
          if (next && !next.startsWith('#') && !next.startsWith('|') && !next.startsWith('```') && next.length < 80) {
            text += ' · ' + next.replace(/\*\*/g, '').trim(); break;
          }
        }
        return text.length > maxLen ? text.slice(0, maxLen - 3) + '...' : text;
      }
    }
  }

  // 健康检查 section
  const healthBlocks = ['⚡ 执行健康检查', '⚡ 执行摘要', '执行健康检查 —'];
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (healthBlocks.some(h => t.includes(h)) || /^(?:状态|信号|活跃持仓)\s*:/.test(t)) {
      let collected = ''; let added = 0;
      for (let j = i + 1; j < Math.min(i + 8, lines.length) && added < 3; j++) {
        const l = lines[j].trim();
        if (l.startsWith('```') || l.startsWith('---') || l.startsWith('===')) continue;
        if (l.startsWith('#') || !l || l.startsWith('|')) continue;
        if (/^[─━═]+$/.test(l)) continue;
        const c = l.replace(/\*\*/g, '').trim();
        if (c.length > 3) { collected += c + ' · '; added++; }
      }
      collected = collected.replace(/\s*·\s*$/, '').trim();
      if (collected.length > 8) return collected.length > maxLen ? collected.slice(0, maxLen - 3) + '...' : collected;
    }
  }

  // 第一个有意义段落
  for (const line of lines) {
    const t = line.trim();
    if (!t || t.startsWith('#') || t.startsWith('|') || t.startsWith('```')) continue;
    if (t.startsWith('---') || t.startsWith('===')) continue;
    if (t.startsWith('**') && t.endsWith('**') && t.length < 30) continue;
    let clean = t.replace(/\*\*/g, '').replace(/环境:\s*生产/, '环境: Demo (Bybit)').trim();
    if (clean.length < 8) continue;
    return clean.length > maxLen ? clean.slice(0, maxLen - 3) + '...' : clean;
  }
  return '';
}

export async function GET(req: Request) {
  const reqUrl = new URL(req.url);
  const dateParam = reqUrl.searchParams.get('date');

  // ── 单日期详情 ──
  if (dateParam) {
    const isManual = dateParam.endsWith('-manual');
    const baseDate = isManual ? dateParam.replace('-manual', '') : dateParam;
    const reports: any[] = [];

    for (const role of ALL_ROLES) {
      const fileName = isManual ? `${baseDate}-manual.md` : `${dateParam}.md`;
      const filePath = path.join(CRON_OUTPUT, role.key, fileName);
      const content = readFileSafe(filePath);
      const hasContent = content.length > 50;

      reports.push({
        key: role.key,
        label: role.label,
        icon: role.icon,
        content,
        desc: role.desc,
        hasContent,
        preview: hasContent ? generatePreview(content) : '',
        checklist: hasContent ? extractChecklist(content) : [],
      });
    }

    // 判断模式
    let mode: 'daily' | 'optimize' | 'manual' = isManual ? 'manual' : 'daily';
    let modeLabel = isManual ? '🖐️ 手动' : '📋 每日监控';
    if (!isManual) {
      const hasManualTag = reports.some(r => extractTag(r.content) === 'manual');
      if (hasManualTag) {
        mode = 'manual';
        modeLabel = '🖐️ 手动';
      } else {
        const optimizeRoles = reports.filter(r => r.hasContent && !DAILY_KEYS.has(r.key));
        mode = optimizeRoles.length >= 3 ? 'optimize' : 'daily';
        modeLabel = mode === 'daily' ? '📋 每日监控' : '🔬 双周优化';
      }
    }

    return NextResponse.json({
      date: dateParam,
      mode,
      modeLabel,
      reports: reports.filter(r => r.hasContent),
    });
  }

  // ── 日期列表 ──
  const allDates = new Set<string>();
  const dateMode: Record<string, string> = {};
  // Track which dates have manual overrides
  const manualDates = new Set<string>();

  for (const role of ALL_ROLES) {
    const roleDir = path.join(CRON_OUTPUT, role.key);
    if (!fs.existsSync(roleDir)) continue;
    try {
      const files = fs.readdirSync(roleDir).filter(f => f.endsWith('.md'));
      for (const f of files) {
        // Handle manual suffix: 2026-06-26-manual.md → manual entry
        const manualMatch = f.match(/^(\d{4}-\d{2}-\d{2})-manual\.md$/);
        if (manualMatch) {
          manualDates.add(manualMatch[1]);
          continue;
        }
        // Regular date file
        const dateMatch = f.match(/^(\d{4}-\d{2}-\d{2})\.md$/);
        if (!dateMatch) continue;
        const date = dateMatch[1];
        allDates.add(date);
        // Check for manual tag in frontmatter
        const reportContent = readFileSafe(path.join(roleDir, f));
        const tag = extractTag(reportContent);
        if (tag === 'manual') {
          dateMode[date] = 'manual';
        } else if (!DAILY_KEYS.has(role.key)) {
          dateMode[date] = 'optimize';
        } else if (!dateMode[date]) {
          dateMode[date] = 'daily';
        }
      }
    } catch {}
  }

  const sorted = Array.from(allDates).sort().reverse();

  // Build date entries with previews
  const dates: any[] = [];
  for (const date of sorted.slice(0, 60)) {
    const mode = dateMode[date] || 'daily';
    const dePath = path.join(CRON_OUTPUT, 'data-engineer', `${date}.md`);
    let preview = '';
    const de = readFileSafe(dePath);
    if (de) {
      const lines = de.split('\n').filter(l => l.startsWith('|') && l.includes('✅'));
      preview = lines.slice(0, 3).join('; ');
    }

    dates.push({
      date,
      mode,
      modeLabel: mode === 'daily' ? '每日监控' : mode === 'optimize' ? '双周优化' : '手动',
      preview: preview || undefined,
    });

    // Add manual override entry if it exists for this date
    if (manualDates.has(date)) {
      const manualPath = path.join(CRON_OUTPUT, 'data-engineer', `${date}-manual.md`);
      const manualContent = readFileSafe(manualPath);
      let manualPreview = '';
      if (manualContent) {
        const lines = manualContent.split('\n').filter(l => l.startsWith('|') && l.includes('✅'));
        manualPreview = lines.slice(0, 3).join('; ');
      }
      dates.push({
        date: `${date}-manual`,
        mode: 'manual',
        modeLabel: '🖐️ 手动',
        preview: manualPreview || undefined,
      });
    }
  }

  return NextResponse.json({ dates });
}
