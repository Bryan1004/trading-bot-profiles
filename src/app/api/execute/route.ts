import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const SETTINGS_PATH = path.join(process.cwd(), 'config', 'settings.json');

function readSettings(): Record<string, any> {
  try {
    if (!fs.existsSync(SETTINGS_PATH)) return {};
    return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'));
  } catch {
    return {};
  }
}

function bybitSign(apiKey: string, apiSecret: string, params: Record<string, any> | string, isPost = false) {
  const timestamp   = Date.now().toString();
  const recvWindow  = '5000';
  const payloadStr  = isPost ? (typeof params === 'string' ? params : JSON.stringify(params)) : new URLSearchParams(params as Record<string, string>).toString();
  const preHash     = `${timestamp}${apiKey}${recvWindow}${payloadStr}`;
  const signature   = crypto.createHmac('sha256', apiSecret).update(preHash).digest('hex');
  return { timestamp, recvWindow, signature, payloadStr };
}

async function requestBybit(baseUrl: string, apiKey: string, apiSecret: string, method: 'GET'|'POST', endpoint: string, params: any) {
  const isPost = method === 'POST';
  const { timestamp, recvWindow, signature, payloadStr } = bybitSign(apiKey, apiSecret, params, isPost);
  const url = isPost ? `${baseUrl}${endpoint}` : `${baseUrl}${endpoint}?${payloadStr}`;
  const res = await fetch(url, {
    method,
    headers: {
      'X-BAPI-API-KEY':     apiKey,
      'X-BAPI-TIMESTAMP':   timestamp,
      'X-BAPI-RECV-WINDOW': recvWindow,
      'X-BAPI-SIGN':        signature,
      ...(isPost ? { 'Content-Type': 'application/json' } : {})
    },
    body: isPost ? payloadStr : undefined,
    signal: AbortSignal.timeout(5000),
  });
  return res.json();
}

async function sendTelegram(token: string, chatId: string, msg: string) {
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: msg }),
    });
  } catch {}
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { symbol, signal, price } = body;

    const settings = readSettings();
    if (!settings.botActive) return NextResponse.json({ ignored: true, reason: 'Bot is disabled globally' });
    const { apiKey, apiSecret, riskPct = 1, slPct = 2, tgToken, tgChatId } = settings;
    if (!apiKey || !apiSecret) return NextResponse.json({ error: 'No API Key' }, { status: 400 });

    // 1. Find correct endpoint
    const endpoints = ['https://api.bybit.com', 'https://api-demo.bybit.com'];
    let validUrl = '';
    for (const url of endpoints) {
      try {
        const bal = await requestBybit(url, apiKey, apiSecret, 'GET', '/v5/account/wallet-balance', { accountType: 'UNIFIED' });
        if (bal.retCode === 0) { validUrl = url; break; }
      } catch {}
    }
    if (!validUrl) return NextResponse.json({ error: 'Invalid API Key' }, { status: 400 });

    // 2. Check current position & Handle Reversals
    const posRes = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/position/list', { category: 'linear', symbol });
    if (posRes.retCode !== 0) return NextResponse.json({ error: 'Failed to fetch positions' }, { status: 500 });
    
    const positions = posRes.result?.list || [];
    const openPos   = positions.find((p: any) => parseFloat(p.size) > 0);
    
    let isPyramiding = false;
    if (openPos) {
      const currentSide = openPos.side === 'Buy' ? 'LONG' : 'SHORT';
      
      // 🔄 反手逻辑 (Reversal): 如果信号与持仓相反
      if (currentSide !== signal) {
        // 先平掉旧仓位
        const closeRes = await requestBybit(validUrl, apiKey, apiSecret, 'POST', '/v5/order/create', {
          category: 'linear',
          symbol,
          side: currentSide === 'LONG' ? 'Sell' : 'Buy', // 与当前持仓相反的方向
          orderType: 'Market',
          qty: openPos.size,
          reduceOnly: true,
          timeInForce: 'IOC',
          orderLinkId: `TB_REV_${process.env.NODE_ENV === 'production' ? 'SVR' : 'LOC'}_${Date.now()}`
        });

        if (closeRes.retCode !== 0) {
          if (tgToken && tgChatId) sendTelegram(tgToken, tgChatId, `⚠️ TradingBot 尝试反手平仓(${currentSide})失败: \n${closeRes.retMsg}`);
          return NextResponse.json({ error: `Reversal Close Failed: ${closeRes.retMsg}` }, { status: 500 });
        }

        if (tgToken && tgChatId) sendTelegram(tgToken, tgChatId, `🔄 趋势反转！已平掉旧的 ${currentSide} 仓位，准备反手开 ${signal}。`);
        // 平仓成功后，继续向下执行开新仓逻辑
      } else {
        // 顺势持仓：执行加仓判定
        const unrealisedPnl = parseFloat(openPos.unrealisedPnl || '0');
        if (unrealisedPnl <= 0) {
          return NextResponse.json({ ignored: true, reason: `现有持仓处于亏损或未盈利状态，触发防扛单拦截，拒绝向下补仓` });
        }

        const avgPrice = parseFloat(openPos.avgPrice || '0');
        const distPct = Math.abs(price - avgPrice) / avgPrice;
        if (distPct < 0.005) {
          return NextResponse.json({ ignored: true, reason: `距离持仓均价不足 0.5%，忽略重叠加仓` });
        }
        isPyramiding = true;
      }
    }

    // 3. Fetch Balance
    const balRes = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/account/wallet-balance', { accountType: 'UNIFIED' });
    const totalEquity = parseFloat(balRes.result?.list?.[0]?.totalEquity || '0');
    if (totalEquity <= 0) return NextResponse.json({ error: 'Insufficient balance' }, { status: 400 });

    // 4. Calculate Risk & Qty
    const riskAmount = totalEquity * (riskPct / 100);
    const isLong = signal === 'LONG';
    
    // 如果是加仓，依然基于新价格和比例计算追加份量与新止损线
    // Bybit V5 会自动将此止损合并应用到您的整个多头/空头仓位上！
    const slPrice = isLong ? price * (1 - slPct / 100) : price * (1 + slPct / 100);
    const slDist = Math.abs(price - slPrice);
    let qty = riskAmount / slDist;
    
    // BTC typical rounding (Bybit requires 3 decimals for BTCUSDT)
    qty = Math.floor(qty * 1000) / 1000;
    if (qty <= 0.001) qty = 0.001; // Fallback to minimum
    
    // 5. Place Order
    const orderRes = await requestBybit(validUrl, apiKey, apiSecret, 'POST', '/v5/order/create', {
      category: 'linear',
      symbol,
      side: isLong ? 'Buy' : 'Sell',
      orderType: 'Market',
      qty: qty.toString(),
      stopLoss: slPrice.toFixed(2), // 提交新止损
      timeInForce: 'IOC',
      orderLinkId: `TB_NEW_${process.env.NODE_ENV === 'production' ? 'SVR' : 'LOC'}_${Date.now()}`
    });

    if (orderRes.retCode !== 0) {
      if (tgToken && tgChatId) sendTelegram(tgToken, tgChatId, `❌ TradingBot 自动${isPyramiding ? '加仓' : '建仓'}失败: \n${orderRes.retMsg}`);
      return NextResponse.json({ error: orderRes.retMsg }, { status: 400 });
    }

    // 6. Notify
    const envLabel = validUrl.includes('demo') ? '[DEMO]' : '[LIVE]';
    const actionLabel = isPyramiding ? '自动金字塔顺势加仓' : '自动建仓';
    const msg = `🚀 ${envLabel} TradingBot ${actionLabel}成功!\n\n🔹 交易方向: ${isLong ? '🟢 做多 (LONG)' : '🔴 做空 (SHORT)'}\n💲 参考市价: $${price}\n📦 ${isPyramiding ? '追加' : '购买'}数量: ${qty} ${symbol}\n🛑 新止损线: $${slPrice.toFixed(2)}\n💰 当前总资金: $${totalEquity.toFixed(2)}`;
    if (tgToken && tgChatId) sendTelegram(tgToken, tgChatId, msg);

    return NextResponse.json({ success: true, order: orderRes.result });
  } catch (err: any) {
    return NextResponse.json({ error: 'Internal order execution error' }, { status: 500 });
  }
}
