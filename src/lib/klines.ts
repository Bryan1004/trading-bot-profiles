/**
 * 统一 K 线数据获取模块
 * 根据用户设置的交易所（Bybit / Binance / OKX）自动切换数据源
 *
 * 返回格式统一为升序数组：
 * [[startTime(ms), open, high, low, close, volume], ...]
 */

export type KlineRow = [number, number, number, number, number, number];
export type Exchange = 'bybit' | 'binance' | 'okx';

// ── Interval 格式转换 ─────────────────────────────────────────────────────────

/** 通用 interval（如 "4h"）→ Bybit 格式（如 "240"） */
function toBybitInterval(interval: string): string {
  const map: Record<string, string> = {
    '1m': '1', '3m': '3', '5m': '5', '15m': '15', '30m': '30',
    '1h': '60', '2h': '120', '4h': '240', '6h': '360', '12h': '720',
    '1d': 'D', '1w': 'W', '1M': 'M',
  };
  return map[interval] || interval;
}

/** 通用 interval（如 "4h"）→ OKX 格式（如 "4H"） */
function toOkxInterval(interval: string): string {
  const map: Record<string, string> = {
    '1m': '1m', '3m': '3m', '5m': '5m', '15m': '15m', '30m': '30m',
    '1h': '1H', '2h': '2H', '4h': '4H', '6h': '6H', '12h': '12H',
    '1d': '1D', '1w': '1W', '1M': '1M',
  };
  return map[interval] || interval;
}

// ── Interval → 毫秒 ──────────────────────────────────────────────────────────

export function getIntervalMs(interval: string): number {
  const map: Record<string, number> = {
    '1': 60_000, '3': 180_000, '5': 300_000, '15': 900_000,
    '30': 1_800_000, '60': 3_600_000, '120': 7_200_000,
    '240': 14_400_000, '360': 21_600_000, '720': 43_200_000,
    'D': 86_400_000, 'W': 604_800_000,
    '1m': 60_000, '3m': 180_000, '5m': 300_000, '15m': 900_000,
    '30m': 1_800_000, '1h': 3_600_000, '2h': 7_200_000,
    '4h': 14_400_000, '6h': 21_600_000, '8h': 28_800_000,
    '12h': 43_200_000, '1d': 86_400_000, '1w': 604_800_000,
    '1H': 3_600_000, '2H': 7_200_000, '4H': 14_400_000,
    '6H': 21_600_000, '12H': 43_200_000, '1D': 86_400_000, '1W': 604_800_000,
  };
  return map[interval] || 14_400_000;
}

// ── 各交易所 K 线获取 ─────────────────────────────────────────────────────────

async function fetchBybitKlines(symbol: string, interval: string, opts: KlineOptions): Promise<KlineRow[]> {
  const bybitInterval = toBybitInterval(interval);
  let url = `https://api.bybit.com/v5/market/kline?category=linear&symbol=${symbol}&interval=${bybitInterval}&limit=${opts.limit}`;
  if (opts.end) url += `&end=${opts.end}`;
  if (opts.start) url += `&start=${opts.start}`;

  const res = await fetch(url, { signal: AbortSignal.timeout(8000), cache: 'no-store' });
  const json = await res.json();
  if (json.retCode !== 0 || !json.result?.list) {
    throw new Error(`Bybit kline error: ${json.retMsg || 'unknown'}`);
  }

  // Bybit 返回降序，反转为升序
  return (json.result.list as string[][])
    .map((k: string[]): KlineRow => [
      parseInt(k[0]), parseFloat(k[1]), parseFloat(k[2]),
      parseFloat(k[3]), parseFloat(k[4]), parseFloat(k[5]),
    ])
    .reverse();
}

async function fetchBinanceKlines(symbol: string, interval: string, opts: KlineOptions): Promise<KlineRow[]> {
  let url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${opts.limit}`;
  if (opts.end) url += `&endTime=${opts.end}`;
  if (opts.start) url += `&startTime=${opts.start}`;

  const res = await fetch(url, { signal: AbortSignal.timeout(8000), cache: 'no-store' });
  if (!res.ok) throw new Error('Binance kline API error');
  const raw: any[][] = await res.json();

  // Binance 返回升序
  return raw.map((k): KlineRow => [
    parseInt(k[0]), parseFloat(k[1]), parseFloat(k[2]),
    parseFloat(k[3]), parseFloat(k[4]), parseFloat(k[5]),
  ]);
}

async function fetchOkxKlines(symbol: string, interval: string, opts: KlineOptions): Promise<KlineRow[]> {
  // OKX 合约 symbol 格式：BTC-USDT-SWAP
  const okxSymbol = symbol.replace('USDT', '-USDT-SWAP');
  const okxInterval = toOkxInterval(interval);
  let url = `https://www.okx.com/api/v5/market/candles?instId=${okxSymbol}&bar=${okxInterval}&limit=${opts.limit}`;
  if (opts.end) url += `&after=${opts.end}`;
  if (opts.start) url += `&before=${opts.start}`;

  const res = await fetch(url, { signal: AbortSignal.timeout(8000), cache: 'no-store' });
  const json = await res.json();
  if (json.code !== '0' || !json.data) {
    throw new Error(`OKX kline error: ${json.msg || 'unknown'}`);
  }

  // OKX 返回降序，反转为升序
  return (json.data as string[][])
    .map((k: string[]): KlineRow => [
      parseInt(k[0]), parseFloat(k[1]), parseFloat(k[2]),
      parseFloat(k[3]), parseFloat(k[4]), parseFloat(k[5]),
    ])
    .reverse();
}

// ── 统一接口 ──────────────────────────────────────────────────────────────────

interface KlineOptions {
  limit: number;
  start?: number;
  end?: number;
}

/**
 * 根据交易所获取 K 线数据（统一升序返回）
 */
export async function fetchKlines(
  exchange: Exchange,
  symbol: string,
  interval: string,
  opts: KlineOptions
): Promise<KlineRow[]> {
  switch (exchange) {
    case 'bybit':   return fetchBybitKlines(symbol, interval, opts);
    case 'binance': return fetchBinanceKlines(symbol, interval, opts);
    case 'okx':     return fetchOkxKlines(symbol, interval, opts);
    default:        return fetchBybitKlines(symbol, interval, opts);
  }
}

/**
 * 获取历史 K 线（对齐到已收盘的 K 线边界）
 * 用于 report 评分等需要精确历史数据的场景
 */
export async function fetchHistoricalKlines(
  exchange: Exchange,
  symbol: string,
  interval: string,
  endTs: number,
  limit = 200
): Promise<KlineRow[]> {
  // 将 endTs 对齐到 K 线边界，确保只拉取已完全收盘的 K 线
  const intervalMs = getIntervalMs(interval);
  const alignedEnd = Math.floor(endTs / intervalMs) * intervalMs - 1;

  return fetchKlines(exchange, symbol, interval, { limit, end: alignedEnd });
}
