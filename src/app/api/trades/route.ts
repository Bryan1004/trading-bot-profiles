import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { isDemoMode, demoData } from '@/lib/demo-data';
import { isLocalDevReq, mockExecutions } from '@/lib/local-mock';

const SETTINGS_PATH = path.join(process.cwd(), 'config', 'settings.json');

function readSettings(): Record<string, any> {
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
  // ── Local Dev Mock ──
  if (isLocalDevReq(req)) {
    const url = new URL(req.url);
    const symbol = url.searchParams.get('symbol') ?? '';
    const execs = symbol
      ? mockExecutions.filter(e => e.symbol === symbol)
      : mockExecutions;
    return NextResponse.json({ environment: 'MOCK', executions: execs });
  }

  // ── Demo Mode ──
  if (isDemoMode()) {
    const url = new URL(req.url);
    const symbol = url.searchParams.get('symbol') ?? '';
    const execs = demoData.executions(symbol || undefined);
    return NextResponse.json({
      environment: 'DEMO',
      executions: execs,
    });
  }

  const settings  = readSettings();
  const apiKey    = settings.apiKey;
  const apiSecret = settings.apiSecret;

  if (!apiKey || !apiSecret || apiKey.includes('****')) {
    return NextResponse.json({ error: 'API Key 未配置' }, { status: 400 });
  }

  const url     = new URL(req.url);
  const symbol  = url.searchParams.get('symbol') ?? '';

  // ── 无指定币种时，从 settings 获取所有币种 ──
  const allSymbols: string[] = symbol
    ? [symbol]
    : (settings.symbols as string[]) || ['BTCUSDT'];

  const endpoints = [
    { url: 'https://api.bybit.com',      label: 'LIVE' },
    { url: 'https://api-demo.bybit.com', label: 'DEMO' },
  ];

  let lastError = '';

  for (const { url: baseUrl, label } of endpoints) {
    let allList: any[] = [];
    let success = false;

    try {
      for (const sym of allSymbols) {
        // Bybit 限制单次查询跨度 7 天。循环抓取最近 4 个 7 天（约 28-30 天）
        const windowMs = 7 * 24 * 60 * 60 * 1000;
        let endTime = Date.now();

        for (let i = 0; i < 12; i++) {
          const startTime = endTime - windowMs + 60000;
          const params: Record<string, string> = {
            category: 'linear',
            symbol: sym,
            limit: '100',
            startTime: startTime.toString(),
            endTime: endTime.toString(),
          };

          const json = await fetchBybit(baseUrl, apiKey, apiSecret, '/v5/execution/list', params);

          if (json.retCode === 0) {
            success = true;
            if (json.result?.list) {
              allList = allList.concat(json.result.list);
            }
            endTime = startTime - 60000;
          } else if (INVALID_KEY_CODES.has(json.retCode)) {
            lastError = `${label}: ${json.retMsg}`;
            break;
          } else {
            lastError = `${label}: ${json.retMsg} (${json.retCode})`;
            break;
          }
        }
      }
    } catch (err: any) {
      lastError = `${label} 连接异常: ${err.message}`;
      continue;
    }

    if (!success && lastError) continue;
    if (success) {
      // ── 解析并去重成交记录 ──
      const seen = new Set();
      const trades = allList
        .map(t => ({
          execId:    t.execId,
          orderId:   t.orderId,
          symbol:    t.symbol,
          side:      t.side,
          orderType: t.orderType || 'UNKNOWN',
          execType:  t.execType || 'Trade',
          execPrice: parseFloat(t.execPrice  ?? '0'),
          execQty:   parseFloat(t.execQty   ?? '0'),
          execValue: parseFloat(t.execValue ?? '0'),
          execTime:  parseInt(t.execTime     ?? '0'),
          closedSize: parseFloat(t.closedSize ?? '0'),
          isMaker:   t.isMaker === '1',
          orderLinkId: t.orderLinkId || '',
        }))
        .filter(t => {
          if (seen.has(t.execId)) return false;
          seen.add(t.execId);
          return true;
        })
        .sort((a, b) => a.execTime - b.execTime);

      return NextResponse.json({
        environment: label,
        symbol: symbol || 'ALL',
        trades,
      });
    }
  }

  return NextResponse.json({ error: lastError || '无法获取交易记录' }, { status: 400 });
}
