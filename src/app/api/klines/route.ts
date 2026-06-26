import { NextRequest, NextResponse } from 'next/server';
import { isDemoMode, demoData } from '@/lib/demo-data';
import { isLocalDevReq, getMockKlines } from '@/lib/local-mock';

const BYBIT_INTERVAL_MAP: Record<string, string> = {
  '1m': '1', '3m': '3', '5m': '5', '15m': '15', '30m': '30',
  '1h': '60', '2h': '120', '4h': '240', '6h': '360', '12h': '720',
  '1d': 'D', '1w': 'W', '1M': 'M',
};

/** interval 字符串 → 毫秒 */
function intervalToMs(interval: string): number {
  const map: Record<string, number> = {
    '1m': 60_000, '3m': 180_000, '5m': 300_000, '15m': 900_000, '30m': 1_800_000,
    '1h': 3_600_000, '2h': 7_200_000, '4h': 14_400_000, '6h': 21_600_000, '12h': 43_200_000,
    '1d': 86_400_000, '1w': 604_800_000, '1M': 2_592_000_000,
  };
  return map[interval] || 14_400_000;
}

type Kline = { time: number; open: number; high: number; low: number; close: number; volume: number };

// ── 单次拉取函数 ──────────────────────────────────────────────────────────────

async function fetchBybitOnce(symbol: string, interval: string, limit: number, start?: number, end?: number): Promise<Kline[]> {
  const bybitInterval = BYBIT_INTERVAL_MAP[interval] || interval;
  let url = `https://api.bybit.com/v5/market/kline?category=linear&symbol=${symbol}&interval=${bybitInterval}&limit=${limit}`;
  if (start) url += `&start=${start}`;
  if (end) url += `&end=${end}`;
  const res = await fetch(url, { next: { revalidate: 10 }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Bybit API error: ${res.status}`);
  const json = await res.json();
  if (json.retCode !== 0 || !json.result?.list) throw new Error(`Bybit: ${json.retMsg}`);
  return json.result.list.map((k: string[]) => ({
    time: parseInt(k[0]), open: parseFloat(k[1]), high: parseFloat(k[2]),
    low: parseFloat(k[3]), close: parseFloat(k[4]), volume: parseFloat(k[5]),
  })).reverse();
}

async function fetchBinanceOnce(symbol: string, interval: string, limit: number, start?: number, end?: number): Promise<Kline[]> {
  let url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`;
  if (start) url += `&startTime=${start}`;
  if (end) url += `&endTime=${end}`;
  const res = await fetch(url, { next: { revalidate: 10 }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Binance API error: ${res.status}`);
  const json = await res.json();
  return json.map((k: (number | string)[]) => ({
    time: k[0] as number, open: parseFloat(k[1] as string), high: parseFloat(k[2] as string),
    low: parseFloat(k[3] as string), close: parseFloat(k[4] as string), volume: parseFloat(k[5] as string),
  }));
}

async function fetchOkxOnce(symbol: string, interval: string, limit: number, start?: number, end?: number): Promise<Kline[]> {
  const okxInterval = interval.replace('h', 'H');
  const okxSymbol = symbol.replace('USDT', '-USDT-SWAP');
  let url = `https://www.okx.com/api/v5/market/candles?instId=${okxSymbol}&bar=${okxInterval}&limit=${limit}`;
  if (start) url += `&before=${start}`;
  if (end) url += `&after=${end}`;
  const res = await fetch(url, { next: { revalidate: 10 }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`OKX API error: ${res.status}`);
  const json = await res.json();
  if (!json.data) throw new Error('OKX: no data');
  return json.data.map((k: string[]) => ({
    time: parseInt(k[0]), open: parseFloat(k[1]), high: parseFloat(k[2]),
    low: parseFloat(k[3]), close: parseFloat(k[4]), volume: parseFloat(k[5]),
  })).reverse();
}

// ── 分页拉取：日期范围模式 ────────────────────────────────────────────────────

const PAGE_LIMIT = 1000; // 每次最多拉 1000 根
const MAX_PAGES = 20;    // 安全上限，防止死循环（最多 20000 根）

async function fetchRange(
  exchange: string, symbol: string, interval: string, start: number, end: number
): Promise<Kline[]> {
  const fetcher = exchange === 'binance' ? fetchBinanceOnce
                : exchange === 'okx'     ? fetchOkxOnce
                :                          fetchBybitOnce;

  const all: Kline[] = [];
  let cursor = start;
  let pages = 0;

  while (cursor < end && pages < MAX_PAGES) {
    pages++;
    const batch = await fetcher(symbol, interval, PAGE_LIMIT, cursor, end);
    if (batch.length === 0) break;
    all.push(...batch);

    // 下一页的起点 = 最后一根 K 线的时间 + 1 个 interval
    const lastTime = batch[batch.length - 1].time;
    const nextCursor = lastTime + intervalToMs(interval);
    if (nextCursor <= cursor) break; // 防止无限循环
    cursor = nextCursor;

    // 如果本次返回不满，说明已经到头
    if (batch.length < PAGE_LIMIT) break;
  }

  // 去重（按 time）& 过滤范围
  const seen = new Set<number>();
  return all.filter(k => {
    if (k.time < start || k.time > end) return false;
    if (seen.has(k.time)) return false;
    seen.add(k.time);
    return true;
  });
}

// ── API Handler ───────────────────────────────────────────────────────────────

export async function GET(request: NextRequest) {
  // ── Local Dev Mock ──
  if (isLocalDevReq(request)) {
    const { searchParams } = new URL(request.url);
    const symbol = searchParams.get('symbol') || 'BTCUSDT';
    const interval = searchParams.get('interval') || '4h';
    const limit = Math.min(parseInt(searchParams.get('limit') || '500'), 1000);
    const candles = getMockKlines(symbol, interval, limit);
    return NextResponse.json(candles.map(c => ({
      time: c[0], open: c[1], high: c[2], low: c[3], close: c[4], volume: c[5],
    })));
  }

  // ── Demo Mode ──
  if (isDemoMode()) {
    const { searchParams } = new URL(request.url);
    const symbol = searchParams.get('symbol') || 'BTCUSDT';
    const interval = searchParams.get('interval') || '4h';
    const limit = Math.min(parseInt(searchParams.get('limit') || '500'), 1000);
    const candles = demoData.klines(symbol, interval, limit);
    return NextResponse.json(candles.map(c => ({
      time: c[0], open: c[1], high: c[2], low: c[3], close: c[4], volume: c[5],
    })));
  }

  const { searchParams } = new URL(request.url);
  const exchange = searchParams.get('exchange') || 'bybit';
  const symbol = searchParams.get('symbol') || 'BTCUSDT';
  const interval = searchParams.get('interval') || '5m';
  const limit = Math.min(parseInt(searchParams.get('limit') || '500'), 1000);
  const start = searchParams.get('start') ? parseInt(searchParams.get('start')!) : undefined;
  const end = searchParams.get('end') ? parseInt(searchParams.get('end')!) : undefined;

  // 模式判断：同时有 start+end → 日期范围模式（忽略 limit，自动分页拉取全部）
  const isRangeMode = !!(start && end && end > start);

  try {
    let klines: Kline[];

    if (isRangeMode) {
      klines = await fetchRange(exchange, symbol, interval, start!, end!);
    } else {
      // 传统模式：按 limit 拉取最近 N 根
      const fetcher = exchange === 'binance' ? fetchBinanceOnce
                    : exchange === 'okx'     ? fetchOkxOnce
                    :                          fetchBybitOnce;
      klines = await fetcher(symbol, interval, limit, start, end);
    }

    // 计算覆盖天数
    let coverDays = 0;
    if (klines.length >= 2) {
      coverDays = Math.round((klines[klines.length - 1].time - klines[0].time) / 86_400_000);
    }

    return NextResponse.json({
      exchange,
      mode: isRangeMode ? 'range' : 'limit',
      total: klines.length,
      coverDays,
      klines,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 502 });
  }
}
