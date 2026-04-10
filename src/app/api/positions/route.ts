import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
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

  const url     = new URL(req.url);
  const symbol  = url.searchParams.get('symbol')  ?? '';
  const limit   = url.searchParams.get('limit')   ?? '50';

  const paramsAcc: Record<string, string> = { category: 'linear', settleCoin: 'USDT' };
  if (symbol) paramsAcc.symbol = symbol;

  const paramsClosed: Record<string, string> = { category: 'linear', limit };
  if (symbol) paramsClosed.symbol = symbol;

  const endpoints = [
    { url: 'https://api.bybit.com',      label: 'LIVE' },
    { url: 'https://api-demo.bybit.com', label: 'DEMO' },
  ];

  let lastError = '';

  for (const { url: baseUrl, label } of endpoints) {
    let posJson, closedJson;
    try {
      posJson = await fetchBybit(baseUrl, apiKey, apiSecret, '/v5/position/list', paramsAcc);
      closedJson = await fetchBybit(baseUrl, apiKey, apiSecret, '/v5/position/closed-pnl', paramsClosed);
    } catch {
      lastError = `${label} 环境连接超时`;
      continue;
    }

    if (INVALID_KEY_CODES.has(posJson.retCode) || INVALID_KEY_CODES.has(closedJson.retCode)) {
      lastError = `${label}: ${posJson.retCode !== 0 ? posJson.retMsg : closedJson.retMsg}`;
      continue;
    }
    
    if (posJson.retCode !== 0) {
      return NextResponse.json({ error: `Bybit ${label}: ${posJson.retMsg}` }, { status: 400 });
    }

    const posList = (posJson.result?.list as any[]) || [];
    // Only return those with size > 0
    const activePositions = posList.filter(p => parseFloat(p.size) > 0).map(p => ({
      symbol: p.symbol,
      side: p.side,
      size: parseFloat(p.size),
      avgPrice: parseFloat(p.avgPrice),
      positionValue: parseFloat(p.positionValue),
      unrealisedPnl: parseFloat(p.unrealisedPnl),
      markPrice: parseFloat(p.markPrice),
      leverage: parseFloat(p.leverage),
      stopLoss: parseFloat(p.stopLoss || '0'),
      takeProfit: parseFloat(p.takeProfit || '0'),
      createdTime: parseInt(p.createdTime),
    }));

    const closedList = (closedJson.result?.list as any[]) || [];
    const closedPositions = closedList.map(p => ({
      orderId: p.orderId,
      symbol: p.symbol,
      side: p.side, // This is the direction of the closed position
      qty: parseFloat(p.qty),
      orderPrice: parseFloat(p.orderPrice),
      orderType: p.orderType,
      closedPnl: parseFloat(p.closedPnl),
      avgEntryPrice: parseFloat(p.avgEntryPrice),
      avgExitPrice: parseFloat(p.avgExitPrice),
      createdTime: parseInt(p.createdTime),
      updatedTime: parseInt(p.updatedTime),
    }));

    return NextResponse.json({
      environment: label,
      activePositions,
      closedPositions,
    });
  }

  return NextResponse.json({ error: lastError || 'LIVE/DEMO 均无法验证 API Key' }, { status: 400 });
}
