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

function bybitSign(apiKey: string, apiSecret: string, body: string) {
  const timestamp  = Date.now().toString();
  const recvWindow = '5000';
  const preHash    = `${timestamp}${apiKey}${recvWindow}${body}`;
  const signature  = crypto.createHmac('sha256', apiSecret).update(preHash).digest('hex');
  return { timestamp, recvWindow, signature };
}

async function bybitPost(baseUrl: string, apiKey: string, apiSecret: string, endpoint: string, payload: object) {
  const body = JSON.stringify(payload);
  const { timestamp, recvWindow, signature } = bybitSign(apiKey, apiSecret, body);
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type':       'application/json',
      'X-BAPI-API-KEY':     apiKey,
      'X-BAPI-TIMESTAMP':   timestamp,
      'X-BAPI-RECV-WINDOW': recvWindow,
      'X-BAPI-SIGN':        signature,
    },
    body,
    signal: AbortSignal.timeout(8000),
  });
  return res.json();
}

async function bybitGet(baseUrl: string, apiKey: string, apiSecret: string, endpoint: string, params: Record<string, string>) {
  const timestamp  = Date.now().toString();
  const recvWindow = '5000';
  const qs         = new URLSearchParams(params).toString();
  const preHash    = `${timestamp}${apiKey}${recvWindow}${qs}`;
  const signature  = crypto.createHmac('sha256', apiSecret).update(preHash).digest('hex');
  const res = await fetch(`${baseUrl}${endpoint}?${qs}`, {
    headers: {
      'X-BAPI-API-KEY':     apiKey,
      'X-BAPI-TIMESTAMP':   timestamp,
      'X-BAPI-RECV-WINDOW': recvWindow,
      'X-BAPI-SIGN':        signature,
    },
    signal: AbortSignal.timeout(8000),
  });
  return res.json();
}

const INVALID_KEY_CODES = new Set([10003, 10004, 33004]);

export async function POST() {
  const settings  = readSettings();
  const apiKey    = settings.apiKey;
  const apiSecret = settings.apiSecret;

  if (!apiKey || !apiSecret || apiKey.includes('****')) {
    return NextResponse.json({ error: 'API Key 未配置' }, { status: 400 });
  }

  const endpoints = [
    { url: 'https://api.bybit.com',      label: 'LIVE' },
    { url: 'https://api-demo.bybit.com', label: 'DEMO' },
  ];

  let lastError = '';

  for (const { url: baseUrl, label } of endpoints) {
    try {
      // 1. 获取所有活跃仓位
      const posJson = await bybitGet(baseUrl, apiKey, apiSecret, '/v5/position/list', {
        category:   'linear',
        settleCoin: 'USDT',
      });

      if (INVALID_KEY_CODES.has(posJson.retCode)) {
        lastError = `${label}: ${posJson.retMsg}`;
        continue;
      }
      if (posJson.retCode !== 0) {
        return NextResponse.json({ error: `获取仓位失败: ${posJson.retMsg}` }, { status: 400 });
      }

      const posList: any[] = (posJson.result?.list ?? []).filter((p: any) => parseFloat(p.size) > 0);

      if (posList.length === 0) {
        return NextResponse.json({ environment: label, message: '当前无持仓，无需平仓', closed: [] });
      }

      // 2. 逐个市价平仓
      const results: { symbol: string; side: string; size: string; success: boolean; msg: string }[] = [];

      for (const pos of posList) {
        const closeSide = pos.side === 'Buy' ? 'Sell' : 'Buy';
        const closeRes = await bybitPost(baseUrl, apiKey, apiSecret, '/v5/order/create', {
          category:    'linear',
          symbol:      pos.symbol,
          side:        closeSide,
          orderType:   'Market',
          qty:         pos.size,
          reduceOnly:  true,
          timeInForce: 'IOC',
        });

        results.push({
          symbol:  pos.symbol,
          side:    pos.side,
          size:    pos.size,
          success: closeRes.retCode === 0,
          msg:     closeRes.retMsg,
        });
      }

      // 3. 撤销所有挂单 (止盈止损单)
      await bybitPost(baseUrl, apiKey, apiSecret, '/v5/order/cancel-all', {
        category:   'linear',
        settleCoin: 'USDT',
      });

      return NextResponse.json({
        environment: label,
        message:     `已尝试平仓 ${posList.length} 个仓位`,
        closed:      results,
      });

    } catch (err: any) {
      lastError = `${label} 连接异常: ${err.message}`;
      continue;
    }
  }

  return NextResponse.json({ error: lastError || '无法连接到交易所' }, { status: 400 });
}
