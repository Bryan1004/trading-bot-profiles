import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const SETTINGS_PATH     = path.join(process.cwd(), 'config', 'settings.json');
const POS_STATE_PATH    = path.join(process.cwd(), 'config', 'last_positions.json');

function readSettings(): Record<string, string> {
  try { return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8')); } catch { return {}; }
}

function readPosState(): Record<string, any>[] {
  try { return JSON.parse(fs.readFileSync(POS_STATE_PATH, 'utf-8')); } catch { return []; }
}

function writePosState(state: Record<string, any>[]) {
  fs.writeFileSync(POS_STATE_PATH, JSON.stringify(state, null, 2));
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
    signal: AbortSignal.timeout(8000),
  });
  return res.json();
}

async function sendTelegram(token: string, chatId: string, msg: string) {
  try {
    const url = `https://api.telegram.org/bot${token}/sendMessage`;
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: msg, parse_mode: 'HTML' }),
      signal: AbortSignal.timeout(6000),
    });
  } catch {}
}

const INVALID_KEY_CODES = new Set([10003, 10004, 33004]);

// Position key: symbol+side (Bybit only allows one position per symbol/side in linear)
function posKey(p: { symbol: string; side: string }) {
  return `${p.symbol}:${p.side}`;
}

export async function GET() {
  const settings  = readSettings();
  const apiKey    = settings.apiKey;
  const apiSecret = settings.apiSecret;
  const tgToken   = settings.tgToken;
  const tgChatId  = settings.tgChatId;

  if (!apiKey || !apiSecret) {
    return NextResponse.json({ ok: false, reason: 'No API key' });
  }

  const endpoints = [
    { url: 'https://api.bybit.com',      label: 'LIVE' },
    { url: 'https://api-demo.bybit.com', label: 'DEMO' },
  ];

  const closures: string[] = [];

  for (const { url: baseUrl, label } of endpoints) {
    try {
      // 1. Get current open positions
      const posJson = await fetchBybit(baseUrl, apiKey, apiSecret, '/v5/position/list', {
        category: 'linear', settleCoin: 'USDT',
      });

      if (INVALID_KEY_CODES.has(posJson.retCode)) continue;
      if (posJson.retCode !== 0) continue;

      const posList = (posJson.result?.list as any[]) || [];
      const now: Record<string, any>[] = posList
        .filter((p: any) => parseFloat(p.size) > 0)
        .map((p: any) => ({
          symbol:        p.symbol,
          side:          p.side,
          size:          parseFloat(p.size),
          avgPrice:      parseFloat(p.avgPrice),
          unrealisedPnl: parseFloat(p.unrealisedPnl),
          markPrice:     parseFloat(p.markPrice),
          stopLoss:      parseFloat(p.stopLoss || '0'),
          takeProfit:    parseFloat(p.takeProfit || '0'),
          createdTime:   parseInt(p.createdTime),
        }));

      // 2. Load previous state
      const prev = readPosState();
      const prevMap = new Map<string, (typeof prev)[number]>();
      for (const p of prev) {
        prevMap.set(posKey({ symbol: String(p.symbol || ''), side: String(p.side || '') }), p);
      }

      // 3. Detect closures: was in prev, not in now
      for (const p of prev) {
        const key = posKey({ symbol: String(p.symbol || ''), side: String(p.side || '') });
        const still = now.find(n => posKey({ symbol: String(n.symbol || ''), side: String(n.side || '') }) === key);
        if (!still) {
          // Position was closed — query closed PnL for details
          try {
            const endTs = Date.now();
            const startTs = endTs - 2 * 60 * 60 * 1000; // look back 2 hours
            const pnlRes = await fetchBybit(baseUrl, apiKey, apiSecret, '/v5/position/closed-pnl', {
              category: 'linear',
              symbol: p.symbol,
              startTime: startTs.toString(),
              endTime: endTs.toString(),
              limit: '10',
            });

            if (pnlRes.retCode === 0 && pnlRes.result?.list) {
              const closedList: any[] = pnlRes.result.list;
              // Find the most recent closure for this symbol+side
              const match = closedList.find((c: any) =>
                c.symbol === p.symbol && c.side === p.side
              );
              if (match) {
                const pnl = parseFloat(match.closedPnl);
                const pnlSign = pnl >= 0 ? '+' : '';
                const pnlIcon = pnl >= 0 ? '✅' : '❌';
                const pnlPct = p.avgPrice > 0
                  ? ((parseFloat(match.avgExitPrice) - p.avgPrice) / p.avgPrice * 100 * (p.side === 'Buy' ? 1 : -1)).toFixed(2)
                  : 'N/A';

                const env = label === 'DEMO' ? '[DEMO]' : '[LIVE]';
                const sideLabel = p.side === 'Buy' ? '📈 多头' : '📉 空头';
                let reason = '交易所平仓';
                if (parseFloat(match.closedPnl) < 0) reason = '止损';
                else if (parseFloat(match.closedPnl) > 0) reason = '止盈 / 移动止损';

                const msg = [
                  `📤 ${env} 仓位已关闭 | ${reason}`,
                  ``,
                  `${sideLabel} | ${p.symbol}`,
                  `入场均价: $${p.avgPrice?.toFixed(2)}`,
                  `离场均价: $${parseFloat(match.avgExitPrice).toFixed(2)}`,
                  `数量: ${p.size}`,
                  ``,
                  `${pnlIcon} 盈亏: ${pnlSign}${pnl.toFixed(2)} USDT (${pnlPct}%)`,
                ].join('\n');

                if (tgToken && tgChatId) {
                  await sendTelegram(tgToken, tgChatId, msg);
                  closures.push(`${label} ${p.symbol} ${p.side}: ${pnlSign}${pnl.toFixed(2)} USDT`);
                }
              }
            }
          } catch {}
        }
      }

      // 4. Save current state
      writePosState(now);
    } catch {}
  }

  return NextResponse.json({
    ok: true,
    closures: closures.length > 0 ? closures : ['no closures detected'],
  });
}
