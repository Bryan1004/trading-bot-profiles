import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
import fs from 'fs';
import path from 'path';
import { isDemoMode, demoData } from '@/lib/demo-data';
import { isLocalDevReq, mockSettings as mockSettingsData } from '@/lib/local-mock';

const SETTINGS_PATH = path.join(process.cwd(), 'config', 'settings.json');

function ensureDir() {
  const dir = path.dirname(SETTINGS_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function readSettings(): Record<string, unknown> {
  try {
    ensureDir();
    if (!fs.existsSync(SETTINGS_PATH)) return {};
    return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'));
  } catch {
    return {};
  }
}

function writeSettings(data: Record<string, unknown>) {
  ensureDir();
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

export async function GET(request: Request) {
  // ── Local Dev Mock ──
  if (isLocalDevReq(request)) {
    return NextResponse.json(mockSettingsData);
  }

  // ── Demo Mode ──
  if (isDemoMode()) {
    return NextResponse.json(demoData.settings);
  }

  const settings = readSettings();
  // Mask sensitive fields for GET response
  const safe = { ...settings };
  if (safe.apiKey) safe.apiKey = (safe.apiKey as string).slice(0, 4) + '****';
  if (safe.apiSecret) safe.apiSecret = '****';
  if (safe.tgToken) safe.tgToken = (safe.tgToken as string).split(':')[0] + ':****';
  return NextResponse.json(safe);
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const current = readSettings();
    // Merge: keep existing sensitive fields if masked value received
    const merged = { ...current };
    for (const [k, v] of Object.entries(body)) {
      if (typeof v === 'string' && v.includes('****')) continue; // skip masked
      merged[k] = v;
    }
    writeSettings(merged);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Failed to save' }, { status: 500 });
  }
}
