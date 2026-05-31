import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
import fs from 'fs';
import path from 'path';

const POS_EVENTS_PATH = path.join(process.cwd(), 'config', 'position_events.jsonl');

export async function GET(req: Request) {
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
