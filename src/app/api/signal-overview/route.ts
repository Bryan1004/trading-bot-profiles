import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
import fs from 'fs';
import path from 'path';
import { fetchKlines, type Exchange } from '@/lib/klines';
import { computeSignal } from '@/lib/strategy/signals';
import { computeADX } from '@/lib/indicators';
import { isDemoMode, demoData } from '@/lib/demo-data';
import { isLocalDevReq, mockSignalOverview } from '@/lib/local-mock';

const SETTINGS_PATH = path.join(process.cwd(), 'config', 'settings.json');

function readSettings(): Record<string, any> {
  try {
    if (!fs.existsSync(SETTINGS_PATH)) return {};
    return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'));
  } catch { return {}; }
}

interface SignalOverview {
  symbol: string;
  price: number;
  ema20: number;
  ema55: number;
  rsi: number;
  adx: number;
  deviationPct: number;
  signal: 'LONG' | 'SHORT' | 'NONE';
  signalReason: string;
  bullTrend: boolean;
  bearTrend: boolean;
  macdGolden: boolean;
  macdDeath: boolean;
  safeDeviation: boolean;
  rsiSafe: boolean;
  lastUpdated: string;
}

export async function GET(request: Request) {
  // ── Local Dev Mock ──
  if (isLocalDevReq(request)) {
    return NextResponse.json(mockSignalOverview);
  }

  // ── Demo Mode ──
  if (isDemoMode()) {
    return NextResponse.json({ symbols: demoData.signalOverview, interval: '4h', exchange: 'bybit' });
  }

  try {
    const settings = readSettings();
    const symbols: string[] = settings.symbols || ['BTCUSDT'];
    const interval = settings.interval || '4h';
    const exchange: Exchange = settings.exchange || 'bybit';
    const adxPeriod = settings.adxPeriod || 14;

    const results: SignalOverview[] = [];

    for (const symbol of symbols) {
      try {
        const klines = await fetchKlines(exchange, symbol, interval, { limit: 500 });
        if (klines.length < 60) {
          results.push({
            symbol, price: 0, ema20: 0, ema55: 0, rsi: 0, adx: 0, deviationPct: 0,
            signal: 'NONE', signalReason: 'K线数据不足',
            bullTrend: false, bearTrend: false,
            macdGolden: false, macdDeath: false,
            safeDeviation: false, rsiSafe: false,
            lastUpdated: new Date().toISOString(),
          });
          continue;
        }

        // ── 共享信号计算（单一真相源） ──
        const sig = computeSignal(klines);

        // ── ADX 计算 ──
        const highs = klines.map(k => k[2]);
        const lows = klines.map(k => k[3]);
        const closes = klines.map(k => k[4]);
        const adxArr = computeADX(highs, lows, closes, adxPeriod);
        const adx = adxArr[adxArr.length - 1] || 0;

        results.push({
          symbol,
          price: sig.price, ema20: sig.ema20, ema55: sig.ema55,
          rsi: sig.rsi, adx,
          deviationPct: sig.deviationPct,
          signal: sig.signal, signalReason: sig.signalReason,
          bullTrend: sig.bullTrend, bearTrend: sig.bearTrend,
          macdGolden: sig.macdGolden, macdDeath: sig.macdDeath,
          safeDeviation: sig.safeDeviation, rsiSafe: sig.rsiSafe,
          lastUpdated: new Date().toISOString(),
        });
      } catch (symErr: any) {
        results.push({
          symbol, price: 0, ema20: 0, ema55: 0, rsi: 0, adx: 0, deviationPct: 0,
          signal: 'NONE', signalReason: `错误: ${symErr.message}`,
          bullTrend: false, bearTrend: false,
          macdGolden: false, macdDeath: false,
          safeDeviation: false, rsiSafe: false,
          lastUpdated: new Date().toISOString(),
        });
      }
    }

    return NextResponse.json({ symbols: results, interval, exchange });

  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
