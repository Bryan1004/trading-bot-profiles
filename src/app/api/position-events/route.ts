import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
import fs from 'fs';
import path from 'path';
import { isDemoMode, demoData } from '@/lib/demo-data';
import { isLocalDevReq, mockPositionEvents } from '@/lib/local-mock';

const POS_EVENTS_PATH = path.join(process.cwd(), 'config', 'position_events.jsonl');

export async function GET(req: Request) {
  // ── Local Dev Mock ──
  if (isLocalDevReq(req)) {
    return NextResponse.json({ events: mockPositionEvents });
  }

  // ── Demo Mode ──
  if (isDemoMode()) {
    const url = new URL(req.url);
    const limit = parseInt(url.searchParams.get('limit') || '200');
    const events = demoData.positionEvents.slice(-limit);
    return NextResponse.json({ events });
  }

  try {
    if (!fs.existsSync(POS_EVENTS_PATH)) {
      return NextResponse.json({ events: [] });
    }

    const url = new URL(req.url);
    const limit = parseInt(url.searchParams.get('limit') || '200');

    const content = fs.readFileSync(POS_EVENTS_PATH, 'utf-8');
    const lines = content.trim().split('\n').filter(Boolean);

    // Take the most recent N events
    const recent = lines.slice(-limit);
    const events = recent.map(line => {
      try { return JSON.parse(line); }
      catch { return null; }
    }).filter(Boolean);

    return NextResponse.json({ events });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
