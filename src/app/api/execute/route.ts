import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fetchKlines, fetchHistoricalKlines, type Exchange } from '@/lib/klines';
import { generateTradeCardImage, type EntryCardData, type ExitCardData } from '@/lib/trade-card';
import { computeEMA, computeRSI, computeMACD } from '@/lib/indicators';
import { computeSignal } from '@/lib/strategy/signals';

const SETTINGS_PATH = path.join(process.cwd(), 'config', 'settings.json');
const SNAPSHOTS_PATH = path.join(process.cwd(), 'config', 'trade-snapshots.json');
const POS_EVENTS_PATH = path.join(process.cwd(), 'config', 'position_events.jsonl');
const REJECTED_SIGNALS_PATH = path.join(process.cwd(), 'config', 'rejected_signals.jsonl');
const CB_EVENTS_PATH = path.join(process.cwd(), 'config', 'circuit_breaker_events.jsonl');

function readSettings(): Record<string, any> {
  try {
    if (!fs.existsSync(SETTINGS_PATH)) return {};
    return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'));
  } catch {
    return {};
  }
}

function writeSettings(data: Record<string, any>) {
  try {
    const dir = path.dirname(SETTINGS_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(SETTINGS_PATH, JSON.stringify(data, null, 2));
  } catch {}
}

// ── 被拒绝信号日志 ────────────────────────────────────────────────────────────
function logRejectedSignal(symbol: string, signal: string, price: number, reason: string, category: string) {
  try {
    const dir = path.dirname(REJECTED_SIGNALS_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const entry = JSON.stringify({ timestamp: new Date().toISOString(), symbol, signal, price, reason, category }) + '\n';
    fs.appendFileSync(REJECTED_SIGNALS_PATH, entry, 'utf-8');
  } catch {}
}

// ── 熔断事件日志 ──────────────────────────────────────────────────────────────
function logCircuitBreakerEvent(reason: string, category: string) {
  try {
    const dir = path.dirname(CB_EVENTS_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const entry = JSON.stringify({ timestamp: new Date().toISOString(), reason, category }) + '\n';
    fs.appendFileSync(CB_EVENTS_PATH, entry, 'utf-8');
  } catch {}
}

// ── 入场指标快照存储 ──────────────────────────────────────────────────────────
interface TradeSnapshot {
  orderId?: string;
  symbol: string;
  side: 'LONG' | 'SHORT';
  price: number;
  ema20: number;
  ema55: number;
  rsi: number;
  macdDif: number;
  macdDea: number;
  deviation: number;
  signal: string;
  timestamp: number;
  candleTs: number;
  interval: string;
}

function readSnapshots(): TradeSnapshot[] {
  try {
    if (!fs.existsSync(SNAPSHOTS_PATH)) return [];
    return JSON.parse(fs.readFileSync(SNAPSHOTS_PATH, 'utf-8'));
  } catch { return []; }
}

function saveSnapshot(snapshot: TradeSnapshot) {
  try {
    const dir = path.dirname(SNAPSHOTS_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const snapshots = readSnapshots();
    snapshots.push(snapshot);
    // 只保留最近 1000 条快照
    const trimmed = snapshots.slice(-1000);
    fs.writeFileSync(SNAPSHOTS_PATH, JSON.stringify(trimmed, null, 2));
  } catch (e) {
    console.error('[Snapshot] Failed to save:', e);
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

// ── 数量精度工具（按币种从 Bybit 获取 qtyStep） ────────────────────────────────
const lotSizeCache = new Map<string, { qtyStep: number; minQty: number }>();

async function getLotSize(symbol: string): Promise<{ qtyStep: number; minQty: number }> {
  const cached = lotSizeCache.get(symbol);
  if (cached) return cached;
  try {
    const res = await fetch(`https://api.bybit.com/v5/market/instruments-info?category=linear&symbol=${symbol}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { qtyStep: 0.001, minQty: 0.001 };
    const json = await res.json();
    if (json.retCode !== 0) return { qtyStep: 0.001, minQty: 0.001 };
    const lot = json.result?.list?.[0]?.lotSizeFilter;
    if (!lot) return { qtyStep: 0.001, minQty: 0.001 };
    const qtyStep = parseFloat(lot.qtyStep) || 0.001;
    const minQty = parseFloat(lot.minOrderQty) || 0.001;
    lotSizeCache.set(symbol, { qtyStep, minQty });
    console.log(`[LotSize] ${symbol}: qtyStep=${qtyStep}, minQty=${minQty}`);
    return { qtyStep, minQty };
  } catch {
    return { qtyStep: 0.001, minQty: 0.001 };
  }
}

// ── 熔断检查 ──────────────────────────────────────────────────────────────────
const CB_MAX_DRAWDOWN = 15;
const CB_MAX_CONSECUTIVE_LOSS = 3;
const CB_MAX_DAILY_LOSS = 5;
const CB_MAX_LEVERAGE = 3;
const CB_MAX_MONTH_LOSS = 5;
const DEFAULT_DRAWDOWN_BUFFER = 14.5;

async function checkCircuitBreaker(settings: Record<string, any>): Promise<{ triggered: boolean; reason: string }> {
  try {
    const { apiKey, apiSecret } = settings;
    if (!apiKey || !apiSecret) return { triggered: false, reason: '' };
    const endpoints = ['https://api.bybit.com', 'https://api-demo.bybit.com'];
    let validUrl = '';
    for (const url of endpoints) {
      try {
        const bal = await requestBybit(url, apiKey, apiSecret, 'GET', '/v5/account/wallet-balance', { accountType: 'UNIFIED' });
        if (bal.retCode === 0) { validUrl = url; break; }
      } catch { /* try next */ }
    }
    if (!validUrl) return { triggered: false, reason: '' };
    const balRes = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/account/wallet-balance', { accountType: 'UNIFIED' });
    const equity = parseFloat(balRes.result?.list?.[0]?.totalEquity || '0');
    const posRes = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/position/list', { category: 'linear' });
    const openPositions = (posRes.result?.list || []).filter((p: any) => parseFloat(p.size) > 0);
    let totalPosVal = 0;
    for (const p of openPositions) totalPosVal += Math.abs(parseFloat(p.size)) * parseFloat(p.markPrice || '0');
    const pnlRes = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/position/closed-pnl', { category: 'linear', limit: '10' });
    const closedTrades = pnlRes.result?.list || [];
    let peak = settings.peakEquity as number || equity;
    let needsSave = false;
    if (!settings.peakEquity) { peak = equity; needsSave = true; }
    else if (equity > peak) { peak = equity; needsSave = true; }
    if (needsSave) { settings.peakEquity = peak; writeSettings(settings); }
    const ddPct = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
    const todayStart = new Date(); todayStart.setUTCHours(0,0,0,0);
    const dailyMap = new Map<string, number>();
    for (const t of closedTrades) {
      const ts = parseInt(t.createdTime || '0'); if (ts <= 0) continue;
      const d = new Date(ts); const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-${String(d.getUTCDate()).padStart(2,'0')}`;
      dailyMap.set(key, (dailyMap.get(key)||0) + parseFloat(t.closedPnl??t.realisedPnl??'0'));
    }
    const sorted = Array.from(dailyMap).sort((a,b)=>b[0].localeCompare(a[0]));
    let lossDays = 0; for (const [,pnl] of sorted) { if (pnl<0) lossDays++; else break; }
    let todayPnl = 0;
    for (const t of closedTrades) if (parseInt(t.createdTime||'0') >= todayStart.getTime()) todayPnl += parseFloat(t.closedPnl??t.realisedPnl??'0');
    const dailyLossPct = equity > 0 ? (Math.abs(todayPnl)/equity)*100 : 0;
    const lev = equity > 0 ? totalPosVal/equity : 0;
    const thirtyAgo = Date.now() - 30*24*60*60*1000;
    let monthPnl = 0;
    for (const t of closedTrades) if (parseInt(t.createdTime||'0') >= thirtyAgo) monthPnl += parseFloat(t.closedPnl??t.realisedPnl??'0');
    const monthLossPct = equity > 0 ? (Math.abs(monthPnl)/equity)*100 : 0;
    const r: string[] = [];
    if (ddPct >= CB_MAX_DRAWDOWN) r.push(`回撤 ${ddPct.toFixed(2)}% 超过 ${CB_MAX_DRAWDOWN}%`);
    if (lossDays >= CB_MAX_CONSECUTIVE_LOSS) r.push(`连续 ${lossDays} 天亏损`);
    if (todayPnl < 0 && dailyLossPct >= CB_MAX_DAILY_LOSS) r.push(`今日亏损 ${dailyLossPct.toFixed(2)}% 超过 ${CB_MAX_DAILY_LOSS}%`);
    if (lev >= CB_MAX_LEVERAGE) r.push(`杠杆 ${lev.toFixed(2)}x 超过 ${CB_MAX_LEVERAGE}x`);
    if (monthPnl < 0 && monthLossPct >= CB_MAX_MONTH_LOSS) r.push(`30天亏损 ${monthLossPct.toFixed(2)}% 超过 ${CB_MAX_MONTH_LOSS}%`);
    return { triggered: r.length > 0, reason: r.join('; ') };
  } catch { return { triggered: false, reason: '' }; }
}
// ──────────────────────────────────────────────────────────────────────────────

async function sendTelegram(token: string, chatId: string, msg: string) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: msg }),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json();
    if (!data.ok) console.error('[TG Error]', data.description, '| chatId:', chatId);
    else console.log('[TG] Sent OK to chatId:', chatId);
  } catch (e) {
    console.error('[TG Network Error]', e);
  }
}

async function sendTelegramPhoto(token: string, chatId: string, imageBuffer: Buffer, caption?: string) {
  try {
    const formData = new FormData();
    formData.append('chat_id', chatId);
    formData.append('photo', new Blob([new Uint8Array(imageBuffer)], { type: 'image/png' }), 'trade-card.png');
    if (caption) formData.append('caption', caption);

    const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
      method: 'POST',
      body: formData,
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json();
    if (!data.ok) console.error('[TG Photo Error]', data.description);
    else console.log('[TG] Photo sent OK to chatId:', chatId);
  } catch (e) {
    console.error('[TG Photo Network Error]', e);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { symbol, signal, price, interval } = body;
    const intervalStr = interval || '未知';

    // ── 独立信号验证（execute 调 signals.ts 交叉验证） ──
    try {
      const exchange: Exchange = settings.exchange || 'bybit';
      const verifyKlines = await fetchKlines(exchange, symbol, intervalStr === '未知' ? '4h' : intervalStr, { limit: 500 });
      if (verifyKlines.length >= 60) {
        const sigResult = computeSignal(verifyKlines);
        if (sigResult.signal !== signal) {
          console.log(`[Execute Verify] ${symbol}: monitor sent "${signal}" but signals.ts computed "${sigResult.signal}" (reason: ${sigResult.signalReason}) — rejecting for safety`);
          return NextResponse.json({
            rejected: true,
            reason: `信号独立验证不通过: monitor=${signal}, signals.ts=${sigResult.signal} (${sigResult.signalReason})`,
            sigVerification: { monitor: signal, computed: sigResult.signal, reason: sigResult.signalReason },
          });
        }
        console.log(`[Execute Verify] ${symbol}: signal "${signal}" validated ✓ (deviation=${(sigResult.deviationPct as any)?.toFixed?.(2) || '?'}%)`);
      } else {
        console.warn(`[Execute Verify] ${symbol}: K-line data insufficient (${verifyKlines.length}), skipping verification`);
      }
    } catch (verifyErr: any) {
      console.error(`[Execute Verify] ${symbol}: verification error (${verifyErr.message}), proceeding anyway`);
    }

    const settings = readSettings();
    if (!settings.botActive) return NextResponse.json({ ignored: true, reason: 'Bot is disabled globally' });
    const { apiKey, apiSecret, riskPct = 1, slPct = 2, tgToken, tgChatId } = settings;

    // ── 独立信号验证（execute 调 signals.ts 交叉验证） ──
    try {
      const exchange: Exchange = settings.exchange || 'bybit';
      const verifyKlines = await fetchKlines(exchange, symbol, intervalStr === '未知' ? '4h' : intervalStr, { limit: 500 });
      if (verifyKlines.length >= 60) {
        const sigResult = computeSignal(verifyKlines);
        if (sigResult.signal !== signal) {
          console.log(`[Execute Verify] ${symbol}: monitor sent "${signal}" but signals.ts computed "${sigResult.signal}" (reason: ${sigResult.signalReason}) — rejecting for safety`);
          return NextResponse.json({
            rejected: true,
            reason: `信号独立验证不通过: monitor=${signal}, signals.ts=${sigResult.signal} (${sigResult.signalReason})`,
            sigVerification: { monitor: signal, computed: sigResult.signal, reason: sigResult.signalReason },
          });
        }
        console.log(`[Execute Verify] ${symbol}: signal "${signal}" validated ✓ (deviation=${(sigResult.deviationPct as any)?.toFixed?.(2) || '?'}%)`);
      } else {
        console.warn(`[Execute Verify] ${symbol}: K-line data insufficient (${verifyKlines.length}), skipping verification`);
      }
    } catch (verifyErr: any) {
      console.error(`[Execute Verify] ${symbol}: verification error (${verifyErr.message}), proceeding anyway`);
    }

    if (!apiKey || !apiSecret) return NextResponse.json({ error: 'No API Key' }, { status: 400 });

    // ── 0. Server-side idempotency check (per-symbol, prevents double-exec from cloud + local) ──
    const candleTs = body.candleTs as number; // Unix timestamp of the current candle
    if (candleTs && settings.lastExecCandle?.[symbol] === candleTs) {
      return NextResponse.json({ ignored: true, reason: `K线 ${candleTs} 本周期信号已执行，跳过重复下单` });
    }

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

    // ── 0.5 Circuit Breaker Check ──
    const cb = await checkCircuitBreaker(settings);
    if (cb.triggered) {
      console.warn(`[CircuitBreaker] 熔断已触发: ${cb.reason}`);
      if (tgToken && tgChatId) sendTelegram(tgToken, tgChatId, `🔥 TradingBot 熔断触发! 跳过信号执行。\\n原因: ${cb.reason}`);
      logCircuitBreakerEvent(cb.reason, 'circuit_breaker');
      logRejectedSignal(symbol, signal, price, cb.reason, 'circuit_breaker');
      return NextResponse.json({ rejected: true, reason: `熔断已触发: ${cb.reason}`, circuitBreaker: true });
    }
    // ── 0.6 Drawdown Buffer Check (soft — block new opens only) ──
    try {
      const bufferPct = settings.drawdownBufferPct ?? DEFAULT_DRAWDOWN_BUFFER;
      if (bufferPct > 0) {
        const peakEq = settings.peakEquity as number || 0;
        if (peakEq > 0) {
          // Fetch current equity for buffer check
          const bufBal = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/account/wallet-balance', { accountType: 'UNIFIED' });
          const currentEq = parseFloat(bufBal.result?.list?.[0]?.totalEquity || '0');
          const currentDD = peakEq > 0 ? ((peakEq - currentEq) / peakEq) * 100 : 0;
          if (currentDD >= bufferPct) {
            const msg = `回撤 ${currentDD.toFixed(2)}% 达到缓冲线 ${bufferPct}%，禁止开新仓 (剩 ${Math.max(0, (bufferPct - currentDD)).toFixed(2)}% 至硬熔断)`;
            console.warn(`[DrawdownBuffer] ${msg}`);
            if (tgToken && tgChatId) sendTelegram(tgToken, tgChatId, `⚠️ 回撤缓冲拦截! ${msg}`);
            logRejectedSignal(symbol, signal, price, msg, 'drawdown_buffer');
            return NextResponse.json({ rejected: true, reason: msg, bufferTriggered: true });
          }
        }
      }
    } catch (e) {
      console.error('[DrawdownBuffer] Check failed, proceeding:', e);
    }
    // ──────────────────────────────────────────────────────────────────────────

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
          orderLinkId: `TB_REV_${process.env.NODE_ENV === 'production' ? 'SVR' : 'LOC'}_${intervalStr}_${Date.now()}`
        });

        if (closeRes.retCode !== 0) {
          if (tgToken && tgChatId) sendTelegram(tgToken, tgChatId, `⚠️ TradingBot 尝试反手平仓(${currentSide})失败: \n${closeRes.retMsg}`);
          return NextResponse.json({ error: `Reversal Close Failed: ${closeRes.retMsg}` }, { status: 500 });
        }

        // ── Market 订单平仓写 position_events ──
        try {
          const actualClosePrice = parseFloat(closeRes.result?.avgPrice) || price;
          const avgEntryPrice = parseFloat(openPos.avgPrice || '0');
          const posQty = parseFloat(openPos.size || '0');
          const revPnl = actualClosePrice && avgEntryPrice && posQty
            ? (currentSide === 'LONG' ? -1 : 1) * (actualClosePrice - avgEntryPrice) * posQty
            : 0;
          const revPnlPct = avgEntryPrice > 0 ? ((actualClosePrice - avgEntryPrice) / avgEntryPrice * 100 * (currentSide === 'LONG' ? -1 : 1)) : 0;
          const dir = path.dirname(POS_EVENTS_PATH);
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
          const exitEntry = JSON.stringify({
            eventType: 'exit',
            timestamp: new Date().toISOString(),
            symbol, side: currentSide === 'LONG' ? 'LONG' : 'SHORT',
            entryPrice: avgEntryPrice, exitPrice: actualClosePrice,
            qty: posQty, pnl: revPnl, pnlPct: revPnlPct,
            exitReason: '趋势反转反手平仓',
            orderType: 'Market',
            environment: validUrl.includes('demo') ? '[DEMO]' : '[LIVE]',
          }) + '\n';
          fs.appendFileSync(POS_EVENTS_PATH, exitEntry, 'utf-8');
          console.log(`[PosEvent] Reversal exit written: ${symbol} ${posQty} @ ${actualClosePrice}`);
        } catch (peErr) {
          console.error('[PosEvent] Failed to write reversal exit:', peErr);
        }

        // 发送离场分析图片到 TG
        if (tgToken && tgChatId) {
          try {
            const actualClosePrice = parseFloat(closeRes.result?.avgPrice) || price;
            const snapInterval = intervalStr !== '未知' ? intervalStr : '4h';
            const exchange: Exchange = settings.exchange || 'bybit';
            const klines = await fetchKlines(exchange, symbol, snapInterval, { limit: 500 });
            const avgEntryPrice = parseFloat(openPos.avgPrice || '0');
            const closedPnl = parseFloat(openPos.unrealisedPnl || '0');
            const posQty = parseFloat(openPos.size || '0');
            const pnlPct = avgEntryPrice > 0 ? ((price - avgEntryPrice) / avgEntryPrice * 100 * (currentSide === 'LONG' ? 1 : -1)) : 0;

            if (klines.length > 0) {
              const closes = klines.map(k => k[4]);
              const last = closes.length - 1;
              const e20Arr = computeEMA(closes, 20);
              const e55Arr = computeEMA(closes, 55);
              const rsiArr = computeRSI(closes);
              const { dif, dea } = computeMACD(closes);

              // 尝试获取入场时的快照
              const snapshots = readSnapshots();
              const entrySnap = snapshots.find(s => s.symbol === symbol && s.side === currentSide);

              const exitCard: ExitCardData = {
                type: 'exit',
                symbol,
                interval: snapInterval,
                side: currentSide as 'LONG' | 'SHORT',
                entryPrice: avgEntryPrice,
                exitPrice: actualClosePrice,
                qty: posQty,
                pnl: closedPnl,
                pnlPct,
                exitReason: '策略条件翻转（反手）',
                environment: validUrl.includes('demo') ? '[DEMO]' : '[LIVE]',
                entryEma20: entrySnap?.ema20 || 0,
                entryEma55: entrySnap?.ema55 || 0,
                entryRsi: entrySnap?.rsi || 0,
                entryMacdDif: entrySnap?.macdDif || 0,
                entryMacdDea: entrySnap?.macdDea || 0,
                exitEma20: e20Arr[last],
                exitEma55: e55Arr[last],
                exitRsi: rsiArr[last],
                exitMacdDif: dif[last],
                exitMacdDea: dea[last],
                grade: entrySnap ? (entrySnap.deviation <= 1.5 ? 'B' : 'C') : 'N/A',
                score: 0,
                verdict: closedPnl >= 0 ? '策略性盈利' : '策略性亏损',
                verdictReason: '趋势反转触发反手平仓',
              };

              const imageBuffer = await generateTradeCardImage(exitCard);
              const caption = `🔄 趋势反转！已平掉 ${currentSide === 'LONG' ? '做多' : '做空'} 仓位\n${closedPnl >= 0 ? '✅' : '❌'} ${closedPnl >= 0 ? '+' : ''}${closedPnl.toFixed(2)} USDT (${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%)`;
              await sendTelegramPhoto(tgToken, tgChatId, imageBuffer, caption);
            } else {
              await sendTelegram(tgToken, tgChatId, `🔄 趋势反转！已平掉旧的 ${currentSide} 仓位，准备反手开 ${signal}。`);
            }
          } catch (e) {
            console.error('[TG Exit Card] Failed:', e);
            await sendTelegram(tgToken, tgChatId, `🔄 趋势反转！已平掉旧的 ${currentSide} 仓位，准备反手开 ${signal}。`);
          }
        }
        // 平仓成功后，继续向下执行开新仓逻辑
      } else {
        // 顺势持仓：执行加仓判定
        const unrealisedPnl = parseFloat(openPos.unrealisedPnl || '0');
        if (unrealisedPnl <= 0) {
          logRejectedSignal(symbol, signal, price, '持仓亏损，防扛单拦截', 'pyramid_loss');
          return NextResponse.json({ ignored: true, reason: `现有持仓处于亏损或未盈利状态，触发防扛单拦截，拒绝向下补仓` });
        }

        const avgPrice = parseFloat(openPos.avgPrice || '0');
        const distPct = Math.abs(price - avgPrice) / avgPrice;
        if (distPct < 0.005) {
          logRejectedSignal(symbol, signal, price, `距均价${(distPct*100).toFixed(2)}%<0.5%`, 'pyramid_overlap');
          return NextResponse.json({ ignored: true, reason: `距离持仓均价不足 0.5%，忽略重叠加仓` });
        }
        isPyramiding = true;
      }
    }

    // 3. Fetch Balance
    const balRes = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/account/wallet-balance', { accountType: 'UNIFIED' });
    const totalEquity = parseFloat(balRes.result?.list?.[0]?.totalEquity || '0');
    if (totalEquity <= 0) return NextResponse.json({ error: 'Insufficient balance' }, { status: 400 });

    // ── 3.5 Total Risk Cap Check ──
    const totalRiskCap = settings.totalRiskCap ?? 3;
    if (totalRiskCap > 0) {
      try {
        // Get ALL open positions (no symbol filter) to calculate total used risk
        const allPosRes = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/position/list', { category: 'linear' });
        if (allPosRes.retCode === 0) {
          const allPositions = allPosRes.result?.list || [];
          const openPositions = allPositions.filter((p: any) => parseFloat(p.size) > 0);

          let totalPositionValue = 0;
          for (const pos of openPositions) {
            const size = Math.abs(parseFloat(pos.size));
            const markPrice = parseFloat(pos.markPrice || '0');
            totalPositionValue += size * markPrice;
          }

          const usedRiskPct = totalEquity > 0 ? (totalPositionValue / totalEquity) * 100 : 0;

          console.log(`[RiskCap] totalEquity=${totalEquity.toFixed(2)}, totalPosValue=${totalPositionValue.toFixed(2)}, usedRisk=${usedRiskPct.toFixed(2)}%, cap=${totalRiskCap}%`);

          if (usedRiskPct >= totalRiskCap) {
            console.warn(`[RiskCap] 总风险已达上限 ${usedRiskPct.toFixed(2)}% >= ${totalRiskCap}%，跳过执行`);
            logRejectedSignal(symbol, signal, price, `总风险${usedRiskPct.toFixed(2)}%>=${totalRiskCap}%`, 'risk_cap');
            return NextResponse.json({ rejected: true, reason: `总风险已达上限 (${usedRiskPct.toFixed(2)}% >= ${totalRiskCap}%)` });
          }
        }
      } catch (e) {
        console.error('[RiskCap] Failed to check total risk, proceeding anyway:', e);
      }
    }

    // 4. Calculate Risk & Qty
    const riskAmount = totalEquity * (riskPct / 100);
    const isLong = signal === 'LONG';
    
    let slPrice: number;
    let slDist: number;
    let qty: number;

    if (isPyramiding && openPos) {
      // ── 加仓：预估均价 → 算真实止损距离 → 算数量 ──
      const oldAvg = parseFloat(openPos.avgPrice || '0');
      const oldQty = parseFloat(openPos.size || '0');

      // 第一轮近似：用当前价 × slPct 算出粗略数量
      const approxQty = riskAmount / (price * slPct / 100);

      // 用粗略数量预估加仓后的均价
      const estAvg = (oldAvg * oldQty + price * approxQty) / (oldQty + approxQty);

      // 用预估均价算出真实止损位和止损距离
      slPrice = isLong ? estAvg * (1 - slPct / 100) : estAvg * (1 + slPct / 100);
      slDist = Math.abs(price - slPrice);

      // 用真实止损距离算最终加仓数量
      qty = riskAmount / slDist;
    } else {
      // ── 首次建仓：直接用当前价算 ──
      slPrice = isLong ? price * (1 - slPct / 100) : price * (1 + slPct / 100);
      slDist = Math.abs(price - slPrice);
      qty = riskAmount / slDist;
    }
    
    // ── 按币种精度格式化数量 ──
    const { qtyStep, minQty } = await getLotSize(symbol);
    qty = Math.floor(qty / qtyStep) * qtyStep;
    if (qty < minQty) qty = minQty;
    
    // 5. Place Order
    // 加仓时不在下单时附带止损（后续按均价重新计算），首次建仓直接带止损
    const orderParams: any = {
      category: 'linear',
      symbol,
      side: isLong ? 'Buy' : 'Sell',
      orderType: 'Market',
      qty: qty.toString(),
      timeInForce: 'IOC',
      orderLinkId: `TB_NEW_${process.env.NODE_ENV === 'production' ? 'SVR' : 'LOC'}_${intervalStr}_${Date.now()}`
    };
    if (!isPyramiding) {
      orderParams.stopLoss = slPrice.toFixed(2); // 首次建仓：直接带止损
    }

    const orderRes = await requestBybit(validUrl, apiKey, apiSecret, 'POST', '/v5/order/create', orderParams);

    if (orderRes.retCode !== 0) {
      // ── 记录执行失败到持久日志（供 data fetcher / 每日报告读取） ──
      try {
        const failLogPath = path.join(process.cwd(), 'config', 'execution_failures.jsonl');
        const dir = path.dirname(failLogPath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        const entry = JSON.stringify({
          timestamp: new Date().toISOString(),
          symbol, signal, price, interval: intervalStr,
          error: orderRes.retMsg,
          qty: orderParams.qty,
          equity: totalEquity,
        }) + '\n';
        fs.appendFileSync(failLogPath, entry, 'utf-8');
      } catch (logErr) {
        console.error('[Execute] Failed to write failure log:', logErr);
      }
      if (tgToken && tgChatId) await sendTelegram(tgToken, tgChatId, `❌ TradingBot 自动${isPyramiding ? '加仓' : '建仓'}失败: \n${orderRes.retMsg}`);
      return NextResponse.json({ error: orderRes.retMsg }, { status: 400 });
    }

    // 从 Bybit 返回值取实际成交均价（不是 K线收盘价）
    const actualFillPrice = parseFloat(orderRes.result?.avgPrice) || price;

    // 5.1 加仓后：重新获取仓位均价，按均价设置整体止损 + 取消旧TP重挂
    if (isPyramiding) {
      try {
        const newPosRes = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/position/list', { category: 'linear', symbol });
        const newPos = (newPosRes.result?.list || []).find((p: any) => parseFloat(p.size) > 0);
        if (newPos) {
          const newAvgPrice = parseFloat(newPos.avgPrice || '0');
          const newTotalQty = parseFloat(newPos.size || '0');
          // 基于合并后的均价重新计算止损位
          slPrice = isLong ? newAvgPrice * (1 - slPct / 100) : newAvgPrice * (1 + slPct / 100);
          
          // 通过 trading-stop API 设置整体仓位止损
          const slRes = await requestBybit(validUrl, apiKey, apiSecret, 'POST', '/v5/position/trading-stop', {
            category: 'linear',
            symbol,
            stopLoss: slPrice.toFixed(2),
            positionIdx: 0
          });
          if (slRes.retCode === 0) {
            console.log(`[Pyramid SL] 加仓后按均价 $${newAvgPrice.toFixed(2)} 重设止损 → $${slPrice.toFixed(2)}`);
          } else {
            console.error(`[Pyramid SL] 设置止损失败: ${slRes.retMsg}`);
          }

          // ── 取消旧 TP 订单，按新均价重新挂 ──
          try {
            // 查询当前所有活跃的 reduceOnly 限价单（即旧的 TP 单）
            const openOrdersRes = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/order/realtime', {
              category: 'linear', symbol, openOnly: '0'
            });
            if (openOrdersRes.retCode === 0) {
              const tpOrders = (openOrdersRes.result?.list || []).filter((o: any) =>
                o.reduceOnly === true && o.orderType === 'Limit' && o.orderLinkId?.includes('TB_TP_')
              );
              // 逐一取消旧 TP 订单
              for (const tpOrder of tpOrders) {
                await requestBybit(validUrl, apiKey, apiSecret, 'POST', '/v5/order/cancel', {
                  category: 'linear', symbol, orderId: tpOrder.orderId
                });
                console.log(`[Pyramid TP] 取消旧TP订单: ${tpOrder.orderId}`);
              }
            }

            // 按新均价重新计算 TP 价格和数量
            const tpPctVal = settings.tpPct || 2;
            const tpQtyPctVal = settings.tpQtyPct || 50;
            const tsPctVal = settings.tsPct || 1;
            const newTpPrice = isLong ? newAvgPrice * (1 + tpPctVal / 100) : newAvgPrice * (1 - tpPctVal / 100);
            const newTpQty = Math.floor(newTotalQty * (tpQtyPctVal / 100) / qtyStep) * qtyStep;
            const newTsDist = newTpPrice * (tsPctVal / 100);

            // 重新挂 TP 限价单
            if (newTpQty >= minQty) {
              const tpRes = await requestBybit(validUrl, apiKey, apiSecret, 'POST', '/v5/order/create', {
                category: 'linear', symbol,
                side: isLong ? 'Sell' : 'Buy',
                orderType: 'Limit',
                price: newTpPrice.toFixed(1),
                qty: newTpQty.toString(),
                reduceOnly: true,
                timeInForce: 'GTC',
                orderLinkId: `TB_TP_${process.env.NODE_ENV === 'production' ? 'SVR' : 'LOC'}_${intervalStr}_${Date.now()}`
              });
              if (tpRes.retCode === 0) {
                console.log(`[Pyramid TP] 按新均价 $${newAvgPrice.toFixed(2)} 重挂TP → $${newTpPrice.toFixed(1)}, qty=${newTpQty}`);
              } else {
                console.error(`[Pyramid TP] 重挂TP失败: ${tpRes.retMsg}`);
              }
            }

            // 重设移动止损（基于新 TP 价格）
            const tsRes = await requestBybit(validUrl, apiKey, apiSecret, 'POST', '/v5/position/trading-stop', {
              category: 'linear', symbol,
              trailingStop: newTsDist.toFixed(1),
              activePrice: newTpPrice.toFixed(1),
              positionIdx: 0
            });
            if (tsRes.retCode === 0) {
              console.log(`[Pyramid TS] 重设移动止损: 激活价 $${newTpPrice.toFixed(1)}, 回撤 $${newTsDist.toFixed(1)}`);
            }
          } catch (tpErr) {
            console.error('[Pyramid TP/TS] 重设止盈/移动止损异常:', tpErr);
          }
        }
      } catch (e) {
        console.error('[Pyramid SL] 重设止损异常:', e);
      }
    }

    // 6. Setup Partial TP & Trailing Stop (首次建仓才执行，加仓在 5.1 中已处理)
    const tpPct = settings.tpPct || 2;
    const tpQtyPct = settings.tpQtyPct || 50;
    const tsPct = settings.tsPct || 1;

    const tpPrice = isLong ? price * (1 + tpPct / 100) : price * (1 - tpPct / 100);
    const tpQty = Math.floor(qty * (tpQtyPct / 100) * 1000) / 1000;
    const tsDist = tpPrice * (tsPct / 100);  // 基于 TP 触发价算，移动止损在到达 tpPrice 后才激活

    let tpMsg = '';

    if (!isPyramiding) {
      // Place Limit ReduceOnly Order for TP1
      if (tpQty >= 0.001) {
        const tpRes = await requestBybit(validUrl, apiKey, apiSecret, 'POST', '/v5/order/create', {
          category: 'linear',
          symbol,
          side: isLong ? 'Sell' : 'Buy',
          orderType: 'Limit',
          price: tpPrice.toFixed(1),
          qty: tpQty.toString(),
          reduceOnly: true,
          timeInForce: 'GTC',
          orderLinkId: `TB_TP_${process.env.NODE_ENV === 'production' ? 'SVR' : 'LOC'}_${intervalStr}_${Date.now()}`
        });
        if (tpRes.retCode === 0) {
          tpMsg += `\n🎯 分批止盈: ${tpQty} ${symbol} @ $${tpPrice.toFixed(1)} (${tpPct}%)`;
        }
      }

      // Configure Trailing Stop
      const tsRes = await requestBybit(validUrl, apiKey, apiSecret, 'POST', '/v5/position/trading-stop', {
        category: 'linear',
        symbol,
        trailingStop: tsDist.toFixed(1),
        activePrice: tpPrice.toFixed(1),
        positionIdx: 0
      });
      if (tsRes.retCode === 0) {
        tpMsg += `\n🛡️ 移动止损: 激活价 $${tpPrice.toFixed(1)}, 回撤 $${tsDist.toFixed(1)} (${tsPct}%)离场`;
      }
    } else {
      tpMsg = '\n🔺 加仓完成，TP/SL/TS 已按新均价重设';
    }

    // 7. Persist execution lock & Notify
    const updatedLastExec = { ...(settings.lastExecCandle || {}), [symbol]: candleTs || 0 };
    writeSettings({ ...settings, lastExecCandle: updatedLastExec });

    // 8. 获取指标数据（用于快照保存 + TG 通知图片）
    const snapInterval = intervalStr !== '未知' ? intervalStr : '4h';
    const exchange: Exchange = settings.exchange || 'bybit';
    let entryIndicators: { ema20: number; ema55: number; rsi: number; dif: number; dea: number; deviation: number } | null = null;
    let entryConditions: { label: string; met: boolean; weight: number }[] = [];
    let entryScore = 0;
    let entryGrade = 'N/A';

    try {
      const klines = await fetchKlines(exchange, symbol, snapInterval, { limit: 500 });
      if (klines.length > 0) {
        const closes: number[] = klines.map(k => k[4]);
        const last = closes.length - 1;
        const e20Arr = computeEMA(closes, 20);
        const e55Arr = computeEMA(closes, 55);
        const rsiArr = computeRSI(closes);
        const { dif, dea } = computeMACD(closes);
        const deviationPct = (Math.abs(price - e20Arr[last]) / e20Arr[last]) * 100;

        entryIndicators = { ema20: e20Arr[last], ema55: e55Arr[last], rsi: rsiArr[last], dif: dif[last], dea: dea[last], deviation: deviationPct };

        // 保存快照
        saveSnapshot({
          orderId: orderRes.result?.orderId,
          symbol,
          side: signal,
          price: actualFillPrice,
          ema20: e20Arr[last],
          ema55: e55Arr[last],
          rsi: rsiArr[last],
          macdDif: dif[last],
          macdDea: dea[last],
          deviation: deviationPct,
          signal,
          timestamp: Date.now(),
          candleTs: candleTs || 0,
          interval: snapInterval,
        });

        // 计算评分
        entryConditions = [
          { label: isLong ? `EMA20 (${e20Arr[last].toFixed(1)}) > EMA55 (${e55Arr[last].toFixed(1)})` : `EMA20 (${e20Arr[last].toFixed(1)}) < EMA55 (${e55Arr[last].toFixed(1)})`, met: isLong ? e20Arr[last] > e55Arr[last] : e20Arr[last] < e55Arr[last], weight: 30 },
          { label: isLong ? `MACD DIF (${dif[last].toFixed(4)}) > DEA (${dea[last].toFixed(4)})` : `MACD DIF (${dif[last].toFixed(4)}) < DEA (${dea[last].toFixed(4)})`, met: isLong ? dif[last] > dea[last] : dif[last] < dea[last], weight: 30 },
          { label: `Deviation ${deviationPct.toFixed(2)}% <= 1.5%`, met: deviationPct <= 1.5, weight: 20 },
          { label: isLong ? `RSI ${rsiArr[last].toFixed(1)} < 65` : `RSI ${rsiArr[last].toFixed(1)} > 35`, met: isLong ? rsiArr[last] < 65 : rsiArr[last] > 35, weight: 20 },
        ];
        entryScore = entryConditions.reduce((s, c) => s + (c.met ? c.weight : 0), 0);
        entryGrade = entryScore >= 90 ? 'A' : entryScore >= 70 ? 'B' : entryScore >= 50 ? 'C' : 'D';
      }
    } catch (e) {
      console.error('[Snapshot] Failed to capture entry indicators:', e);
    }

    // ── 写入仓位事件（开仓） ──
    try {
      const dir = path.dirname(POS_EVENTS_PATH);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const entry = JSON.stringify({
        eventType: 'entry',
        timestamp: new Date().toISOString(),
        symbol, side: signal, price: actualFillPrice, qty,
        slPrice, tpPrice: settings.tpPct ? (isLong ? actualFillPrice * (1 + (settings.tpPct || 2) / 100) : actualFillPrice * (1 - (settings.tpPct || 2) / 100)) : 0,
        leverage: 10,
        isPyramiding,
        environment: validUrl.includes('demo') ? '[DEMO]' : '[LIVE]',
        interval: snapInterval,
        orderId: orderRes.result?.orderId,
        candleTs,
        indicators: entryIndicators ? {
          ema20: entryIndicators.ema20,
          ema55: entryIndicators.ema55,
          rsi: entryIndicators.rsi,
          macdDif: entryIndicators.dif,
          macdDea: entryIndicators.dea,
          deviation: entryIndicators.deviation,
        } : null,
        grade: entryGrade,
        score: entryScore,
      }) + '\n';
      fs.appendFileSync(POS_EVENTS_PATH, entry, 'utf-8');
    } catch (peErr) {
      console.error('[PosEvent] Failed to write entry:', peErr);
    }

    const envLabel = validUrl.includes('demo') ? '[DEMO]' : '[LIVE]';
    const actionLabel = isPyramiding ? '自动金字塔顺势加仓' : '自动建仓';

    // 9. 发送 TG 通知（带入场分析图片）
    if (tgToken && tgChatId) {
      try {
        if (entryIndicators) {
          const cardData: EntryCardData = {
            type: 'entry',
            symbol,
            interval: snapInterval,
            side: signal as 'LONG' | 'SHORT',
            price: actualFillPrice,
            qty,
            slPrice,
            tpPrice,
            isPyramiding,
            totalEquity,
            environment: envLabel,
            ema20: entryIndicators.ema20,
            ema55: entryIndicators.ema55,
            rsi: entryIndicators.rsi,
            macdDif: entryIndicators.dif,
            macdDea: entryIndicators.dea,
            deviation: entryIndicators.deviation,
            grade: entryGrade,
            score: entryScore,
            conditions: entryConditions,
          };

          const imageBuffer = await generateTradeCardImage(cardData);
          const caption = `🚀 ${envLabel} TradingBot ${actionLabel}成功!\n${isLong ? '🟢 做多' : '🔴 做空'} | $${actualFillPrice} | ${qty} ${symbol}${tpMsg}`;
          await sendTelegramPhoto(tgToken, tgChatId, imageBuffer, caption);
        } else {
          const msg = `🚀 ${envLabel} TradingBot ${actionLabel}成功!\n\n🔹 交易方向: ${isLong ? '🟢 做多 (LONG)' : '🔴 做空 (SHORT)'}\n💲 入场价: $${actualFillPrice}\n📦 ${isPyramiding ? '追加' : '购买'}数量: ${qty} ${symbol}\n🛑 新硬止损线: $${slPrice.toFixed(2)}${tpMsg}\n💰 当前总资金: $${totalEquity.toFixed(2)}`;
          await sendTelegram(tgToken, tgChatId, msg);
        }
      } catch (e) {
        console.error('[TG Card] Failed to generate image, falling back to text:', e);
        const msg = `🚀 ${envLabel} TradingBot ${actionLabel}成功!\n\n🔹 交易方向: ${isLong ? '🟢 做多 (LONG)' : '🔴 做空 (SHORT)'}\n💲 入场价: $${actualFillPrice}\n📦 ${isPyramiding ? '追加' : '购买'}数量: ${qty} ${symbol}\n🛑 新硬止损线: $${slPrice.toFixed(2)}${tpMsg}\n💰 当前总资金: $${totalEquity.toFixed(2)}`;
        await sendTelegram(tgToken, tgChatId, msg);
      }
    } else {
      console.warn('[TG] Skipped: tgToken or tgChatId not configured. Token:', !!tgToken, 'ChatId:', !!tgChatId);
    }

    return NextResponse.json({ success: true, order: orderRes.result });
  } catch (err: any) {
    return NextResponse.json({ error: 'Internal order execution error' }, { status: 500 });
  }
}
