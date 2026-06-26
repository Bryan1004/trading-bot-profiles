import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { isDemoMode, demoData } from '@/lib/demo-data';
import { isLocalDevReq, mockActivePositions, mockClosedPositions } from '@/lib/local-mock';

const SETTINGS_PATH = path.join(process.cwd(), 'config', 'settings.json');

// ... (rest unchanged)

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
  // ── Local Dev Mock ──
  if (isLocalDevReq(req)) {
    const url = new URL(req.url);
    const symbol = url.searchParams.get('symbol') ?? '';
    const closedPnl = symbol
      ? mockClosedPositions.filter(p => p.symbol === symbol)
      : mockClosedPositions;
    return NextResponse.json({
      environment: 'MOCK',
      activePositions: mockActivePositions,
      closedPositions: closedPnl,
    });
  }

  // ── Demo Mode: return mock data when DEMO_MODE=true ──
  if (isDemoMode()) {
    const url = new URL(req.url);
    const symbol = url.searchParams.get('symbol') ?? '';
    const closedPnl = symbol
      ? demoData.closedPnl.filter(p => p.symbol === symbol)
      : demoData.closedPnl;
    return NextResponse.json({
      environment: 'DEMO',
      activePositions: demoData.activePositions,
      closedPositions: closedPnl,
    });
  }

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

  const endpoints = [
    { url: 'https://api.bybit.com',      label: 'LIVE' },
    { url: 'https://api-demo.bybit.com', label: 'DEMO' },
  ];

  let lastError = '';

  for (const { url: baseUrl, label } of endpoints) {
    try {
      // ── 1. 活跃仓位 ────────────────────────────────────────────────────────────
      const posJson = await fetchBybit(baseUrl, apiKey, apiSecret, '/v5/position/list', paramsAcc);

      if (INVALID_KEY_CODES.has(posJson.retCode)) {
        lastError = `${label}: ${posJson.retMsg}`;
        continue;
      }
      if (posJson.retCode !== 0) {
        return NextResponse.json({ error: `Bybit ${label}: ${posJson.retMsg}` }, { status: 400 });
      }

      const posList = (posJson.result?.list as any[]) || [];

      // ── 从 position_events.jsonl 读取真实入口时间（Bybit Demo 可能返回历史仓位的旧时间）──
      const entryTimes: Record<string, number> = {}; // key: "SYMBOL:SIDE_NORM"
      const normSide = (s: string) => s === 'Sell' ? 'SHORT' : s === 'Buy' ? 'LONG' : s.toUpperCase();
      try {
        const eventsPath = path.join(process.cwd(), 'config', 'position_events.jsonl');
        if (fs.existsSync(eventsPath)) {
          const lines = fs.readFileSync(eventsPath, 'utf-8').trim().split('\n');
          for (const line of lines) {
            try {
              const evt = JSON.parse(line);
              if (evt.eventType === 'entry' && evt.symbol && evt.side && evt.timestamp) {
                const key = `${evt.symbol}:${evt.side.toUpperCase()}`;
                const ts = new Date(evt.timestamp).getTime();
                if (!entryTimes[key] || ts > entryTimes[key]) entryTimes[key] = ts;
              }
            } catch {}
          }
        }
      } catch {}

      const activePositions = posList.filter(p => parseFloat(p.size) > 0).map(p => {
        const entryKey = `${p.symbol}:${normSide(p.side)}`;
        const realCreatedTime = entryTimes[entryKey] || parseInt(p.createdTime);
        return {
        symbol:        p.symbol,
        side:          p.side,
        size:          parseFloat(p.size),
        avgPrice:      parseFloat(p.avgPrice),
        positionValue: parseFloat(p.positionValue),
        unrealisedPnl: parseFloat(p.unrealisedPnl),
        markPrice:     parseFloat(p.markPrice),
        leverage:      parseFloat(p.leverage),
        stopLoss:      parseFloat(p.stopLoss || '0'),
        takeProfit:    parseFloat(p.takeProfit || '0'),
        trailingStop:  parseFloat(p.trailingStop || '0'),
        activePrice:   parseFloat(p.activePrice || '0'),
        createdTime:   realCreatedTime,
      }});

      // ── 2. 平仓记录：分窗口拉取（默认4个窗口≈28天，可通过 startTime/endTime 自定义）──
      const windowMs   = 7 * 24 * 60 * 60 * 1000;
      const customStart = url.searchParams.get('startTime');
      const customEnd   = url.searchParams.get('endTime');
      const allClosed: any[] = [];

      if (customStart && customEnd) {
        // 自定义时间段：按 7 天分割，最多 12 个窗口（约 3 个月）
        let endTs   = parseInt(customEnd);
        const startTs = parseInt(customStart);
        while (endTs > startTs) {
          const segStart = Math.max(startTs, endTs - windowMs + 60_000);
          const paramsClosed: Record<string, string> = {
            category: 'linear', limit: '50',
            startTime: segStart.toString(), endTime: endTs.toString(),
          };
          if (symbol) paramsClosed.symbol = symbol;
          const j = await fetchBybit(baseUrl, apiKey, apiSecret, '/v5/position/closed-pnl', paramsClosed);
          if (j.retCode === 0 && j.result?.list) allClosed.push(...j.result.list);
          endTs = segStart - 60_000;
        }
      } else {
        // 默认：固定 4 个 7 天窗口（约 28 天）
        let endTime = Date.now();
        for (let w = 0; w < 12; w++) {
          const startTime = endTime - windowMs + 60_000;
          const paramsClosed: Record<string, string> = {
            category: 'linear', limit: '50',
            startTime: startTime.toString(), endTime: endTime.toString(),
          };
          if (symbol) paramsClosed.symbol = symbol;
          const j = await fetchBybit(baseUrl, apiKey, apiSecret, '/v5/position/closed-pnl', paramsClosed);
          if (j.retCode === 0 && j.result?.list) allClosed.push(...j.result.list);
          endTime = startTime - 60_000;
        }
      }


      // 去重 + 排序
      const seenOrders = new Set<string>();
      const closedPositions = allClosed
        .filter((p: any) => {
          if (seenOrders.has(p.orderId)) return false;
          seenOrders.add(p.orderId);
          return true;
        })
        .map((p: any) => {
          const closedPnl = parseFloat(p.closedPnl);
          let closeReason = p.orderType || 'Market';
          
          if (p.orderType === 'Limit' && closedPnl > 0) {
            closeReason = '部分止盈';
          } else if (p.orderType === 'Market') {
            if (closedPnl < 0) {
              closeReason = '止损 / 反手(亏)';
            } else if (closedPnl > 0) {
              closeReason = '移动止损 / 反手(盈)';
            }
          }

          return {
            orderId:       p.orderId,
            symbol:        p.symbol,
            side:          p.side,
            qty:           parseFloat(p.qty),
            orderPrice:    parseFloat(p.orderPrice),
            orderType:     p.orderType,
            closeReason,
            closedPnl,
            avgEntryPrice: parseFloat(p.avgEntryPrice),
            avgExitPrice:  parseFloat(p.avgExitPrice),
            createdTime:   parseInt(p.createdTime),
            updatedTime:   parseInt(p.updatedTime),
          };
        })
        .sort((a: any, b: any) => b.createdTime - a.createdTime);

      return NextResponse.json({
        environment: label,
        activePositions,
        closedPositions,
      });

    } catch {
      lastError = `${label} 环境连接超时`;
      continue;
    }
  }

  return NextResponse.json({ error: lastError || 'LIVE/DEMO 均无法验证 API Key' }, { status: 400 });
}

