import { NextRequest, NextResponse } from 'next/server';

const BYBIT_INTERVAL_MAP: Record<string, string> = {
  '1m': '1', '3m': '3', '5m': '5', '15m': '15', '30m': '30',
  '1h': '60', '2h': '120', '4h': '240', '6h': '360', '12h': '720',
  '1d': 'D', '1w': 'W', '1M': 'M',
};

async function fetchBybitKlines(symbol: string, interval: string, limit: number, start?: number, end?: number) {
  const bybitInterval = BYBIT_INTERVAL_MAP[interval] || interval;
  let url = `https://api.bybit.com/v5/market/kline?category=linear&symbol=${symbol}&interval=${bybitInterval}&limit=${limit}`;
  if (start) url += `&start=${start}`;
  if (end) url += `&end=${end}`;
  const res = await fetch(url, { next: { revalidate: 10 }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Bybit API error: ${res.status}`);
  const json = await res.json();
  if (json.retCode !== 0 || !json.result?.list) throw new Error(`Bybit: ${json.retMsg}`);
  return {
    exchange: 'bybit',
    klines: json.result.list.map((k: string[]) => ({
      time: parseInt(k[0]),
      open: parseFloat(k[1]),
      high: parseFloat(k[2]),
      low: parseFloat(k[3]),
      close: parseFloat(k[4]),
      volume: parseFloat(k[5]),
    })).reverse(),
  };
}

async function fetchBinanceKlines(symbol: string, interval: string, limit: number, start?: number, end?: number) {
  let url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`;
  if (start) url += `&startTime=${start}`;
  if (end) url += `&endTime=${end}`;
  const res = await fetch(url, { next: { revalidate: 10 } });
  if (!res.ok) throw new Error(`Binance API error: ${res.status}`);
  const json = await res.json();
  return {
    exchange: 'binance',
    klines: json.map((k: (number | string)[]) => ({
      time: k[0] as number,
      open: parseFloat(k[1] as string),
      high: parseFloat(k[2] as string),
      low: parseFloat(k[3] as string),
      close: parseFloat(k[4] as string),
      volume: parseFloat(k[5] as string),
    })),
  };
}

async function fetchOkxKlines(symbol: string, interval: string, limit: number, start?: number, end?: number) {
  // OKX interval format: 1m, 3m, 5m, 15m, 30m, 1H, 2H, 4H, 6H, 12H, 1D, 1W, 1M
  const okxInterval = interval.replace('h', 'H');
  const okxSymbol = symbol.replace('USDT', '-USDT-SWAP');
  let url = `https://www.okx.com/api/v5/market/candles?instId=${okxSymbol}&bar=${okxInterval}&limit=${limit}`;
  if (start) url += `&before=${start}`;
  if (end) url += `&after=${end}`;
  const res = await fetch(url, { next: { revalidate: 10 }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`OKX API error: ${res.status}`);
  const json = await res.json();
  if (!json.data) throw new Error('OKX: no data');
  return {
    exchange: 'okx',
    klines: json.data.map((k: string[]) => ({
      time: parseInt(k[0]),
      open: parseFloat(k[1]),
      high: parseFloat(k[2]),
      low: parseFloat(k[3]),
      close: parseFloat(k[4]),
      volume: parseFloat(k[5]),
    })).reverse(),
  };
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const exchange = searchParams.get('exchange') || 'bybit';
  const symbol = searchParams.get('symbol') || 'BTCUSDT';
  const interval = searchParams.get('interval') || '5m';
  const limit = Math.min(parseInt(searchParams.get('limit') || '500'), 1000);
  const start = searchParams.get('start') ? parseInt(searchParams.get('start')!) : undefined;
  const end = searchParams.get('end') ? parseInt(searchParams.get('end')!) : undefined;

  try {
    let result;
    switch (exchange) {
      case 'binance':
        result = await fetchBinanceKlines(symbol, interval, limit, start, end);
        break;
      case 'okx':
        result = await fetchOkxKlines(symbol, interval, limit, start, end);
        break;
      case 'bybit':
      default:
        result = await fetchBybitKlines(symbol, interval, limit, start, end);
        break;
    }
    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 502 });
  }
}
