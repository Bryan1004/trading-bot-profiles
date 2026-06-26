import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
import fs from 'fs';
import path from 'path';

const CRON_OUTPUT = path.join(process.env.HOME || '/home/ubuntu', '.hermes', 'cron', 'output');
const RESOLVED_PATH = path.join(process.cwd(), 'config', 'issues_resolved.json');

// Known role directory names (new structure: {role}/{date}.md)
const ROLE_DIRS = [
  'data-engineer', 'execution-specialist', 'devops',
  'quant-researcher', 'backtesting', 'risk', 'performance',
  'frontend', 'qa', 'tutor', 'architect',
];

interface Issue {
  issueKey: string;
  date: string;
  role: string;
  checkId: string;
  text: string;
  status: 'open' | 'resolved';
  resolvedAt?: string;
}

function readResolved(): Record<string, string> {
  try {
    if (!fs.existsSync(RESOLVED_PATH)) return {};
    return JSON.parse(fs.readFileSync(RESOLVED_PATH, 'utf-8'));
  } catch { return {}; }
}

function writeResolved(data: Record<string, string>) {
  try {
    const dir = path.dirname(RESOLVED_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(RESOLVED_PATH, JSON.stringify(data, null, 2), 'utf-8');
  } catch {}
}

function normalizeRole(raw: string): string {
  // Map old filename-based roles to new role directory names
  const m: Record<string, string> = {
    'phase0_data_engineer_report': 'data-engineer',
    'data_engineer': 'data-engineer',
    'execution_specialist_report': 'execution-specialist',
    'execution_specialist': 'execution-specialist',
    'execution report': 'execution-specialist',
    'devops_report': 'devops',
    'devops report': 'devops',
    'reports': 'devops',
  };
  if (m[raw]) return m[raw];
  // Try substring matching
  if (raw.includes('data_engineer') || raw.includes('data engineer')) return 'data-engineer';
  if (raw.includes('execution_specialist') || raw.includes('execution specialist')) return 'execution-specialist';
  if (raw.includes('devops')) return 'devops';
  return raw;
}

function extractChecklistFromFile(content: string): { id: string; text: string }[] {
  const items: { id: string; text: string }[] = [];
  const lines = content.split('\n');
  let inChecklist = false;
  for (const line of lines) {
    const t = line.trim();
    if (t.startsWith('## 检查清单')) { inChecklist = true; continue; }
    if (inChecklist && (t.startsWith('## ') || t.startsWith('# '))) break;
    if (!inChecklist || !t.startsWith('|') || t.includes('---')) continue;
    const cells = t.split('|').filter(Boolean).map(c => c.trim().replace(/\*\*/g, ''));
    if (cells.length < 3) continue;
    const id = cells[0];
    if (!/^[A-Z]{2}-\d{2}$/.test(id)) continue;
    const text = cells[cells.length - 2];
    const statusCell = cells[cells.length - 1];
    // Only capture actual failures: ❌ emoji, or explicit FAIL label (not false positives like "execution_failures")
    const isFail = statusCell.startsWith('❌')
      || statusCell.startsWith('🔴')
      || /^(fail|error|critical)/i.test(statusCell)
      || statusCell.includes('**FAIL**')
      || statusCell.includes('**ERROR**');
    if (!isFail) continue;
    items.push({ id, text });
  }
  return items;
}

function scanIssues(): Issue[] {
  const issues: Issue[] = [];
  if (!fs.existsSync(CRON_OUTPUT)) return issues;

  const resolved = readResolved();
  const seen = new Set<string>(); // dedup by issueKey

  const add = (issue: Issue) => {
    if (seen.has(issue.issueKey)) return;
    seen.add(issue.issueKey);
    issues.push(issue);
  };

  // ─── New structure: {role}/{date}.md ───
  for (const roleDir of ROLE_DIRS) {
    const rolePath = path.join(CRON_OUTPUT, roleDir);
    if (!fs.existsSync(rolePath)) continue;
    const files = fs.readdirSync(rolePath, { withFileTypes: true });
    for (const f of files) {
      if (!f.isFile() || !f.name.endsWith('.md')) continue;
      // Match both {date}.md and {date}-manual.md
      const match = f.name.match(/^(\d{4}-\d{2}-\d{2})(-manual)?\.md$/);
      if (!match) continue;
      const date = match[1];
      try {
        const content = fs.readFileSync(path.join(rolePath, f.name), 'utf-8');
        for (const item of extractChecklistFromFile(content)) {
          const issueKey = `${date}:${roleDir}:${item.id}`;
          add({
            issueKey,
            date,
            role: roleDir.replace(/-/g, ' '),
            checkId: item.id,
            text: item.text,
            status: resolved[issueKey] ? 'resolved' : 'open',
            resolvedAt: resolved[issueKey] || undefined,
          });
        }
      } catch {}
    }
  }

  // ─── Legacy structure: {date}/... (recursive scan) ───
  const dateDirs = fs.readdirSync(CRON_OUTPUT, { withFileTypes: true })
    .filter(d => d.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(d.name))
    .map(d => d.name);

  const scanLegacyDir = (dir: string, role: string, date: string) => {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of entries) {
      if (e.isDirectory()) {
        scanLegacyDir(path.join(dir, e.name), role === '' ? e.name : role, date);
        continue;
      }
      if (!e.name.endsWith('.md')) continue;
      try {
        const content = fs.readFileSync(path.join(dir, e.name), 'utf-8');
        for (const item of extractChecklistFromFile(content)) {
          const rawRole = role || path.basename(e.name, '.md').replace(/_report|phase\d_/g, '').replace(/_/g, ' ');
          const roleName = normalizeRole(rawRole);
          const issueKey = `${date}:${roleName}:${item.id}`;
          add({
            issueKey,
            date,
            role: roleName,
            checkId: item.id,
            text: item.text,
            status: resolved[issueKey] ? 'resolved' : 'open',
            resolvedAt: resolved[issueKey] || undefined,
          });
        }
      } catch {}
    }
  };

  for (const date of dateDirs) {
    scanLegacyDir(path.join(CRON_OUTPUT, date), '', date);
  }

  // Sort: newest dates first, then by role
  issues.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return a.role.localeCompare(b.role);
  });

  return issues;
}

export async function GET() {
  const issues = scanIssues();
  const open = issues.filter(i => i.status === 'open');
  const resolved = issues.filter(i => i.status === 'resolved');

  return NextResponse.json({
    total: issues.length,
    openCount: open.length,
    resolvedCount: resolved.length,
    issues,
  });
}

export async function PUT(req: Request) {
  try {
    const body = await req.json();
    const { issueKey, resolved: shouldResolve } = body;

    if (!issueKey) {
      return NextResponse.json({ error: 'issueKey required' }, { status: 400 });
    }

    const data = readResolved();

    if (shouldResolve) {
      data[issueKey] = new Date().toISOString().split('T')[0];
    } else {
      delete data[issueKey];
    }

    writeResolved(data);

    return NextResponse.json({ issueKey, status: shouldResolve ? 'resolved' : 'open', updated: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
