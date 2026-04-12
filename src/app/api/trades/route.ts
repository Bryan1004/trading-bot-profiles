import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const SETTINGS_PATH = path.join(process.cwd(), 'config', 'settings.json');

function readSettings(): Record<string, string> {
  try {
    if (!fs.existsSync(SETTINGS_PATH)) return {};
    return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'));
  } catch { return {}; }
}

function bybitSign(apiKey: string, apiSecret: string, params: Record<string, string>) {
  const timestamp   = Date.now().toString();
  const recvWindow  = '5000';
  const queryString = new URLSearchParams(params).toString();
  const preHash     = `${timestamp}${apiKey}${recvWindow}${queryString}`;
  const signature   = crypto.createHmac('sha256', apiSecret).update(preHash).digest('hex');
  return { timestamp, recvWindow, signature, queryString };
}

async function fetchBybit(baseUrl: string, apiKey: string, apiSecret: string, endpoint: string, params: Record<string, string>) {
  const { timestamp, recvWindow, signature, queryString } = bybitSign(apiKey, apiSecret, params);
  const res = await fetch(`${baseUrl}${endpoint}?${queryString}`, {
    headers: {
      'X-BAPI-API-KEY':     apiKey,
      'X-BAPI-TIMESTAMP':   timestamp,
      'X-BAPI-RECV-WINDOW': recvWindow,
      'X-BAPI-SIGN':        signature,
    },
    signal: AbortSignal.timeout(6000),
  });
  return res.json();
}

const INVALID_KEY_CODES = new Set([10003, 10004, 33004]);

export async function GET(req: Request) {
  const settings  = readSettings();
  const apiKey    = settings.apiKey;
  const apiSecret = settings.apiSecret;

  if (!apiKey || !apiSecret || apiKey.includes('****')) {
    return NextResponse.json({ error: 'API Key 未配置' }, { status: 400 });
  }

  // 可选：通过 query params 筛选交易对和数量
  const url     = new URL(req.url);
  const symbol  = url.searchParams.get('symbol')  ?? 'BTCUSDT';
  const limit   = url.searchParams.get('limit')   ?? '50';

  const params: Record<string, string> = {
    category: 'linear',   // USDT 永续合约
    symbol,
    limit,
  };

  const endpoints = [
    { url: 'https://api.bybit.com',      label: 'LIVE' },
    { url: 'https://api-demo.bybit.com', label: 'DEMO' },
  ];

  let lastError = '';

  for (const { url: baseUrl, label } of endpoints) {
    let json: Record<string, unknown>;
    try {
      json = await fetchBybit(baseUrl, apiKey, apiSecret, '/v5/execution/list', params);
    } catch {
      lastError = `${label} 环境连接超时`;
      continue;
    }

    const retCode = json.retCode as number;
    if (INVALID_KEY_CODES.has(retCode)) {
      lastError = `${label}: ${json.retMsg}`;
      continue;
    }
    if (retCode !== 0) {
      return NextResponse.json({ error: `Bybit ${label}: ${json.retMsg} (${retCode})` }, { status: 400 });
    }

    // ── 解析成交记录 ───────────────────────────────────────────────────────────
    const result = json.result as Record<string, unknown>;
    const list   = (result?.list as Record<string, string>[]) ?? [];

    const trades = list.map(t => ({
      execId:    t.execId,
      orderId:   t.orderId,
      symbol:    t.symbol,
      side:      t.side,           // 'Buy' | 'Sell'
      orderType: t.orderType || 'UNKNOWN',  // 回退显示
      execType:  t.execType || 'Trade',    // 'Trade' | 'Funding' | 'Adl' etc.
      execPrice: parseFloat(t.execPrice  ?? '0'),
      execQty:   parseFloat(t.execQty   ?? '0'),
      execValue: parseFloat(t.execValue ?? '0'),
      execTime:  parseInt(t.execTime     ?? '0'),    // ms 时间戳
      closedSize: parseFloat(t.closedSize ?? '0'),   // > 0 表示是平仓
      isMaker:   t.isMaker === '1',
      orderLinkId: t.orderLinkId || '',            // 新增来源标识
    })).sort((a, b) => a.execTime - b.execTime);     // 按时间升序

    return NextResponse.json({
      environment: label,
      symbol,
      trades,
    });
  }

  return NextResponse.json({ error: lastError || 'LIVE/DEMO 均无法验证 API Key' }, { status: 400 });
}
