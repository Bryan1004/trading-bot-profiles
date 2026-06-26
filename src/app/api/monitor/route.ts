import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fetchKlines, type Exchange } from '@/lib/klines';
import { computeSignal } from '@/lib/strategy/signals';
import { computeEMA, computeRSI, computeMACD } from '@/lib/indicators';
import { generateTradeCardImage, type ExitCardData } from '@/lib/trade-card';

const SETTINGS_PATH = path.join(process.cwd(), 'config', 'settings.json');
const LAST_POS_PATH  = path.join(process.cwd(), 'config', 'last_positions.json');
const EXIT_LOG_PATH  = path.join(process.cwd(), 'config', 'exit_notified.json');
const SNAPSHOTS_PATH = path.join(process.cwd(), 'config', 'trade-snapshots.json');
const SIGNAL_SNAP_PATH = path.join(process.cwd(), 'config', 'signal_snapshots.jsonl');
const MAX_SIZE_PATH = path.join(process.cwd(), 'config', 'position_max_sizes.json');
const POS_EVENTS_PATH = path.join(process.cwd(), 'config', 'position_events.jsonl');
const EQUITY_HISTORY_PATH = path.join(process.cwd(), 'config', 'equity_history.jsonl');

function readSettings(): Record<string, any> {
  try {
    if (!fs.existsSync(SETTINGS_PATH)) return {};
    return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'));
  } catch { return {}; }
}

// ── Bybit signing (copied from execute pattern) ─────────────────────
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
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: msg, parse_mode: 'Markdown' }),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json();
    if (!data.ok) console.error('[TG Exit Error]', data.description);
  } catch (e) {
    console.error('[TG Exit Network Error]', e);
  }
}

async function sendTelegramPhoto(token: string, chatId: string, imageBuffer: Buffer, caption?: string) {
  try {
    const formData = new FormData();
    formData.append('chat_id', chatId);
    formData.append('photo', new Blob([new Uint8Array(imageBuffer)], { type: 'image/png' }), 'exit-card.png');
    if (caption) formData.append('caption', caption);

    const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
      method: 'POST',
      body: formData,
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json();
    if (!data.ok) console.error('[TG Photo Error]', data.description);
    else console.log('[TG] Exit photo sent OK');
  } catch (e) {
    console.error('[TG Photo Network Error]', e);
  }
}

// ── Last known positions tracking ───────────────────────────────────
interface PosSnapshot {
  symbol: string;
  side: string;
  size: number;
  avgPrice: number;
  unrealisedPnl: number;
  markPrice: number;
}

function readLastPositions(): PosSnapshot[] {
  try {
    if (!fs.existsSync(LAST_POS_PATH)) return [];
    return JSON.parse(fs.readFileSync(LAST_POS_PATH, 'utf-8'));
  } catch { return []; }
}

function saveLastPositions(positions: PosSnapshot[]) {
  try {
    const dir = path.dirname(LAST_POS_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(LAST_POS_PATH, JSON.stringify(positions, null, 2));
  } catch (e) {
    console.error('[Monitor] Failed to save last positions:', e);
  }
}

function readExitNotified(): Set<string> {
  try {
    if (!fs.existsSync(EXIT_LOG_PATH)) return new Set();
    const arr: string[] = JSON.parse(fs.readFileSync(EXIT_LOG_PATH, 'utf-8'));
    return new Set(arr);
  } catch { return new Set(); }
}

function saveExitNotified(set: Set<string>) {
  try {
    const dir = path.dirname(EXIT_LOG_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(EXIT_LOG_PATH, JSON.stringify(Array.from(set)), 'utf-8');
  } catch {}
}

// ── 跨重启持久化的最大仓位大小追踪 ──
// key = "SYMBOL_Side" (e.g. "BTCUSDT_Buy")
// value = maximum observed size for that position
function readMaxSizes(): Record<string, number> {
  try {
    if (!fs.existsSync(MAX_SIZE_PATH)) return {};
    return JSON.parse(fs.readFileSync(MAX_SIZE_PATH, 'utf-8'));
  } catch { return {}; }
}
function saveMaxSizes(sizes: Record<string, number>) {
  try {
    const dir = path.dirname(MAX_SIZE_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(MAX_SIZE_PATH, JSON.stringify(sizes), 'utf-8');
  } catch {}
}

// ── Detect and notify about positions closed externally ─────────────
async function detectExits(settings: Record<string, any>, validUrl: string) {
  const { apiKey, apiSecret, tgToken, tgChatId, symbols: symList } = settings;
  if (!apiKey || !apiSecret || !tgToken || !tgChatId) return;
  if (!settings.botActive) return;

  const symbols: string[] = symList || ['BTCUSDT'];

  // Get current positions
  const posRes = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/position/list', { category: 'linear', settleCoin: 'USDT' });
  if (posRes.retCode !== 0) return;

  const currentPositions: PosSnapshot[] = (posRes.result?.list || [])
    .filter((p: any) => parseFloat(p.size) > 0)
    .map((p: any) => ({
      symbol: p.symbol,
      side: p.side,
      size: parseFloat(p.size),
      avgPrice: parseFloat(p.avgPrice),
      unrealisedPnl: parseFloat(p.unrealisedPnl),
      markPrice: parseFloat(p.markPrice),
    }));

  const lastPositions = readLastPositions();
  const notified = readExitNotified();
  const maxSizes = readMaxSizes();
  const now = Date.now();

    // Phase 1: check against persisted max sizes (survives restarts)
    for (const curr of currentPositions) {
      const maxKey = `${curr.symbol}_${curr.side}`;
      const storedMax = maxSizes[maxKey] || 0;

      // Update max if current size is larger (position grew or new position)
      if (curr.size > storedMax * 1.001) {
        maxSizes[maxKey] = curr.size;
      }

      // Detect partial close: current size < stored max
      if (storedMax > 0 && curr.size < storedMax * 0.999) {
        const closedQty = storedMax - curr.size;
        const partialKey = `${curr.symbol}_${curr.side}_PARTIAL_${closedQty.toFixed(8)}`;
        if (!notified.has(partialKey)) {
          try {
            const endTs = now;
            const startTs = now - 7 * 24 * 60 * 60 * 1000;
            const closedRes = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/position/closed-pnl', {
              category: 'linear', symbol: curr.symbol, limit: '10',
              startTime: String(startTs), endTime: String(endTs),
            });
            let exitPnl = 0;
            let exitPrice = curr.markPrice || 0;
            let exitType = '部分平仓';
            if (closedRes.retCode === 0 && closedRes.result?.list?.length) {
              const match = findMatchingClosedTrade(closedRes.result.list, curr.side, closedQty);
              if (match.avgExitPrice > 0) {
                exitPnl = match.closedPnl;
                exitPrice = match.avgExitPrice;
                exitType = match.orderType === 'Market' ? '止损/TS' : '部分止盈';
              }
            }
            const isLong = curr.side === 'Buy';
            const side = isLong ? 'LONG' : 'SHORT';
            const estPnlPct = curr.avgPrice > 0 ? ((exitPrice - curr.avgPrice) / curr.avgPrice) * 100 * (isLong ? 1 : -1) : 0;
            try {
              const dir = path.dirname(POS_EVENTS_PATH);
              if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
              const exitEntry = JSON.stringify({
                eventType: 'exit',
                timestamp: new Date().toISOString(),
                symbol: curr.symbol, side,
                entryPrice: curr.avgPrice, exitPrice,
                qty: closedQty, pnl: exitPnl, pnlPct: estPnlPct,
                exitReason: exitType,
                partial: true,
                environment: validUrl.includes('demo') ? '[DEMO]' : '[LIVE]',
              }) + '\n';
              fs.appendFileSync(POS_EVENTS_PATH, exitEntry, 'utf-8');
              console.log(`[PosEvent] Max-size partial exit: ${curr.symbol} ${closedQty} @ ${exitPrice}`);
            } catch (peErr) {
              console.error('[PosEvent] Failed to write max-size partial exit:', peErr);
            }
            notified.add(partialKey);
          } catch (e: any) {
            console.error(`[Monitor Exit] Error on max-size partial for ${curr.symbol}:`, e.message);
          }
        }
        // Update max to current after processing partial close
        maxSizes[maxKey] = curr.size;
      }
    }

    // Phase 2: detect fully closed positions (in maxSizes but not in currentPositions)
    for (const [maxKey, storedMax] of Object.entries(maxSizes)) {
      if (storedMax <= 0) continue;
      const [sym, side] = maxKey.split('_');
      const stillOpen = currentPositions.find(p => p.symbol === sym && p.side === side);
      if (stillOpen) continue; // still open, skip

      const fullKey = `${sym}_${side}_FULL_${storedMax.toFixed(8)}`;
      if (notified.has(fullKey)) continue;

      try {
        const endTs = now;
        const startTs = now - 7 * 24 * 60 * 60 * 1000;
        const closedRes = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/position/closed-pnl', {
          category: 'linear', symbol: sym, limit: '10',
          startTime: String(startTs), endTime: String(endTs),
        });
        let exitPnl = 0, exitPrice = 0;
        if (closedRes.retCode === 0 && closedRes.result?.list?.length) {
          const match = findMatchingClosedTrade(closedRes.result.list, side, storedMax);
          exitPnl = match.closedPnl;
          exitPrice = match.avgExitPrice;
        }
        try {
          const dir = path.dirname(POS_EVENTS_PATH);
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
          const exitEntry = JSON.stringify({
            eventType: 'exit',
            timestamp: new Date().toISOString(),
            symbol: sym,
            side: side === 'Buy' ? 'LONG' : 'SHORT',
            entryPrice: 0, exitPrice,
            qty: storedMax, pnl: exitPnl, pnlPct: 0,
            exitReason: '由 max-size 检测到的完整平仓',
            partial: false,
            environment: validUrl.includes('demo') ? '[DEMO]' : '[LIVE]',
          }) + '\n';
          fs.appendFileSync(POS_EVENTS_PATH, exitEntry, 'utf-8');
          console.log(`[PosEvent] Max-size full exit: ${sym} ${storedMax} @ ${exitPrice}`);
        } catch (peErr) {
          console.error('[PosEvent] Failed to write max-size full exit:', peErr);
        }
        notified.add(fullKey);
        // Remove from maxSizes since position is now closed
        delete maxSizes[maxKey];
      } catch (e: any) {
        console.error(`[Monitor Exit] Error on max-size full exit for ${sym}:`, e.message);
      }
    }

    saveMaxSizes(maxSizes);

    // Phase 3: original lastPositions-based comparison (for backwards compat)
    for (const last of lastPositions) {
      const stillOpen = currentPositions.find(p => p.symbol === last.symbol && p.size > 0);
      if (stillOpen) {
        // ── Partial closure (e.g. trailing stop Market order) ──
        if (stillOpen.size >= last.size * 0.999) continue; // size unchanged (within float tolerance)
        const closedQty = last.size - stillOpen.size;
        if (closedQty <= 0) continue;
        // Check if we already notified THIS partial chunk
        const partialKey = `${last.symbol}_${last.side}_PARTIAL_${closedQty.toFixed(8)}`;
        if (notified.has(partialKey)) continue;

        try {
          const endTs = now;
          const startTs = now - 7 * 24 * 60 * 60 * 1000;
          const closedRes = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/position/closed-pnl', {
            category: 'linear', symbol: last.symbol, limit: '10',
            startTime: String(startTs), endTime: String(endTs),
          });
          let exitPnl = 0;
          let exitPrice = stillOpen.markPrice || 0;
          let exitType = '部分平仓';
          if (closedRes.retCode === 0 && closedRes.result?.list?.length) {
            const match = findMatchingClosedTrade(closedRes.result.list, last.side, closedQty);
            if (match.avgExitPrice > 0) {
              exitPnl = match.closedPnl;
              exitPrice = match.avgExitPrice;
              exitType = match.orderType === 'Market' ? '止损/TS' : '部分止盈';
            }
          }
          const isLong = last.side === 'Buy';
          const side = isLong ? 'LONG' : 'SHORT';
          const estPnlPct = last.avgPrice > 0 ? ((exitPrice - last.avgPrice) / last.avgPrice) * 100 * (isLong ? 1 : -1) : 0;
          // ── 写入仓位事件（部分平仓） ──
          try {
            const dir = path.dirname(POS_EVENTS_PATH);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            const exitEntry = JSON.stringify({
              eventType: 'exit',
              timestamp: new Date().toISOString(),
              symbol: last.symbol, side,
              entryPrice: last.avgPrice, exitPrice,
              qty: closedQty, pnl: exitPnl, pnlPct: estPnlPct,
              exitReason: exitType,
              partial: true,
              environment: validUrl.includes('demo') ? '[DEMO]' : '[LIVE]',
            }) + '\n';
            fs.appendFileSync(POS_EVENTS_PATH, exitEntry, 'utf-8');
          } catch (peErr) {
            console.error('[PosEvent] Failed to write partial exit:', peErr);
          }
          notified.add(partialKey);
        } catch (e: any) {
          console.error(`[Monitor Exit] Error processing partial close for ${last.symbol}:`, e.message);
        }
        continue;
      }

      // Full position closure
      const notifyKey = `${last.symbol}_${last.side}_${last.size}`;
      if (notified.has(notifyKey)) continue;

      // ── 避免重复: 如果 Phase 2 (max-size) 已处理完整平仓，跳过 Phase 3 ──
      const phase2FullKey = `${last.symbol}_${last.side}_FULL_${last.size.toFixed(8)}`;
      if (notified.has(phase2FullKey)) {
        console.log(`[Monitor Exit] Skip Phase 3 duplicate: ${last.symbol} full close already logged by Phase 2`);
        continue;
      }

      // Fetch closed PnL to get real data
      try {
        const endTs = now;
        const startTs = now - 7 * 24 * 60 * 60 * 1000;
        const closedRes = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/position/closed-pnl', {
          category: 'linear', symbol: last.symbol, limit: '10',
          startTime: String(startTs), endTime: String(endTs),
        });

        let exitPnl = 0;
        let exitPrice = 0;
        let exitType = '未知';

        if (closedRes.retCode === 0 && closedRes.result?.list?.length) {
          const match = findMatchingClosedTrade(closedRes.result.list, last.side, last.size);
          exitPnl = match.closedPnl;
          exitPrice = match.avgExitPrice;
          exitType = match.orderType === 'Market' ? '止损/TS' : '部分止盈';
        }

        const isLong = last.side === 'Buy';
        const side = isLong ? 'LONG' : 'SHORT';
        const pnlPct = last.avgPrice > 0
          ? ((exitPrice - last.avgPrice) / last.avgPrice) * 100 * (isLong ? 1 : -1)
          : 0;

        // 从 trade-snapshots.json 读取入场指标
        let entryEma20 = 0, entryEma55 = 0, entryRsi = 0;
        let entryMacdDif = 0, entryMacdDea = 0;
        let snapInterval = settings.interval || '4h';
        try {
          if (fs.existsSync(SNAPSHOTS_PATH)) {
            const snapshots: any[] = JSON.parse(fs.readFileSync(SNAPSHOTS_PATH, 'utf-8'));
            // 找最近的匹配快照（同币种、同方向），按时间倒序
            const match = snapshots
              .filter(s => s.symbol === last.symbol && s.side === side)
              .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))[0];
            if (match) {
              entryEma20 = match.ema20 || 0;
              entryEma55 = match.ema55 || 0;
              entryRsi = match.rsi || 0;
              entryMacdDif = match.macdDif || 0;
              entryMacdDea = match.macdDea || 0;
              if (match.interval) snapInterval = match.interval;
            }
          }
        } catch (e) {
          console.error('[Monitor Exit] Failed to read snapshots:', e);
        }

        // Build exit card image (same format as entry cards)
        try {
          const exchange: Exchange = settings.exchange || 'bybit';
          const klines = await fetchKlines(exchange, last.symbol, snapInterval, { limit: 500 });

          if (klines.length > 0) {
            const closes = klines.map(k => k[4]);
            const lastIdx = closes.length - 1;
            const e20Arr = computeEMA(closes, 20);
            const e55Arr = computeEMA(closes, 55);
            const rsiArr = computeRSI(closes);
            const { dif, dea } = computeMACD(closes);

            const exitCard: ExitCardData = {
              type: 'exit',
              symbol: last.symbol,
              interval: snapInterval,
              side,
              entryPrice: last.avgPrice,
              exitPrice,
              qty: last.size,
              pnl: exitPnl,
              pnlPct,
              exitReason: exitType,
              environment: validUrl.includes('demo') ? '[DEMO]' : '[LIVE]',
              entryEma20, entryEma55, entryRsi,
              entryMacdDif, entryMacdDea,
              exitEma20: e20Arr[lastIdx],
              exitEma55: e55Arr[lastIdx],
              exitRsi: rsiArr[lastIdx],
              exitMacdDif: dif[lastIdx],
              exitMacdDea: dea[lastIdx],
              grade: exitPnl >= 0 ? 'A' : 'D',
              score: exitPnl >= 0 ? 85 : 20,
              verdict: exitPnl >= 0 ? '策略性盈利' : '错误亏损',
              verdictReason: `${exitType}自动平仓`,
            };

            const imageBuffer = await generateTradeCardImage(exitCard);
            const caption = `📤 自动平仓 — ${last.symbol} ${side === 'LONG' ? '🟢 做多' : '🔴 做空'}\n${exitPnl >= 0 ? '✅' : '❌'} ${exitPnl >= 0 ? '+' : ''}${exitPnl.toFixed(2)} USDT (${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%)`;
            await sendTelegramPhoto(tgToken, tgChatId, imageBuffer, caption);
          } else {
            // Fallback to text if no klines
            const pnlStr = `${exitPnl >= 0 ? '✅' : '❌'} ${exitPnl >= 0 ? '+' : ''}${exitPnl.toFixed(2)} USDT`;
            const sideLabel = side === 'SHORT' ? '🟢 做空' : '🔴 做多';
            await sendTelegram(tgToken, tgChatId,
              `📤 *自动平仓通知*\\n\\n` +
              `币种: ${last.symbol}\\n` +
              `方向: ${sideLabel}\\n` +
              `入场: $${last.avgPrice.toFixed(2)} → 出场: $${exitPrice.toFixed(2)}\\n` +
              `类型: ${exitType}\\n` +
              `盈亏: ${pnlStr}`
            );
          }
        } catch (e: any) {
          console.error(`[Monitor Exit Card] Failed for ${last.symbol}:`, e.message);
          // Fallback text
          const pnlStr = `${exitPnl >= 0 ? '✅' : '❌'} ${exitPnl >= 0 ? '+' : ''}${exitPnl.toFixed(2)} USDT`;
          await sendTelegram(tgToken, tgChatId,
            `📤 平仓 — ${last.symbol} | ${exitPnl >= 0 ? '✅' : '❌'} ${pnlStr}`
          );
        }

        console.log(`[Monitor Exit] ${last.symbol} closed: ${exitPnl >= 0 ? '+' : ''}${exitPnl.toFixed(2)} USDT`);

        // ── 写入仓位事件（平仓） ──
        try {
          const dir = path.dirname(POS_EVENTS_PATH);
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
          const exitEntry = JSON.stringify({
            eventType: 'exit',
            timestamp: new Date().toISOString(),
            symbol: last.symbol,
            side: side,
            entryPrice: last.avgPrice,
            exitPrice,
            qty: last.size,
            pnl: exitPnl,
            pnlPct,
            exitReason: exitType,
            environment: validUrl.includes('demo') ? '[DEMO]' : '[LIVE]',
          }) + '\n';
          fs.appendFileSync(POS_EVENTS_PATH, exitEntry, 'utf-8');
        } catch (peErr) {
          console.error('[PosEvent] Failed to write exit:', peErr);
        }

        notified.add(notifyKey);
      } catch (e: any) {
        console.error(`[Monitor Exit] Error fetching close for ${last.symbol}:`, e.message);
      }
    }

  // Update notified set
  saveExitNotified(notified);

  // Update last positions
  saveLastPositions(currentPositions);
}

// ── Find matching trade from closed-pnl list ──────────────────────
// Bybit closed-pnl sorts by createdTime (entry time) DESC, but we need
// the most recently CLOSED trade. Filter by direction + qty, then sort
// by updatedTime (close time) DESC to find the correct trade.
function findMatchingClosedTrade(
  list: any[],
  positionSide: string,
  expectedQty: number
): { closedPnl: number; avgExitPrice: number; orderType?: string } {
  const closingSide = positionSide === 'Buy' ? 'Sell' : 'Buy';
  const candidates = list
    .filter((t: any) => {
      if (t.side !== closingSide) return false;
      const qty = parseFloat(t.qty || '0');
      if (qty <= 0) return false;
      const ratio = qty / expectedQty;
      return ratio >= 0.8 && ratio <= 1.2;
    })
    .sort((a: any, b: any) => parseInt(b.updatedTime) - parseInt(a.updatedTime));
  if (candidates.length > 0) {
    return {
      closedPnl: parseFloat(candidates[0].closedPnl || '0'),
      avgExitPrice: parseFloat(candidates[0].avgExitPrice || '0'),
      orderType: candidates[0].orderType,
    };
  }
  return { closedPnl: 0, avgExitPrice: 0 };
}

// ── Main ────────────────────────────────────────────────────────────
export async function GET(req: Request) {
  try {
    const settings = readSettings();
    if (!settings.botActive) {
      return NextResponse.json({ status: 'paused', message: '机器人已全局禁用' });
    }

    const symbols: string[] = settings.symbols || ['BTCUSDT'];
    const interval = settings.interval || '4h';
    const exchange: Exchange = settings.exchange || 'bybit';

    const results: any[] = [];
    let overallMessage = '扫描完毕，暂无入场信号';
    let anyExecuted = false;

    // ── 信号快照去重（只在信号变化时落盘） ──
    const lastSignalSnap: Record<string, string> = {};
    try {
      if (fs.existsSync(SIGNAL_SNAP_PATH)) {
        const lines = fs.readFileSync(SIGNAL_SNAP_PATH, 'utf-8').trim().split('\n').filter(Boolean);
        for (let i = lines.length - 1; i >= 0; i--) {
          try {
            const rec = JSON.parse(lines[i]);
            if (rec.symbol && rec.signal && !lastSignalSnap[rec.symbol]) {
              lastSignalSnap[rec.symbol] = rec.signal;
            }
          } catch {}
        }
      }
    } catch {}

    for (const symbol of symbols) {
      try {
        // 1. 获取最新 K 线
        const klines = await fetchKlines(exchange, symbol, interval, { limit: 500 });
        if (klines.length < 60) {
          results.push({ symbol, status: 'error', message: 'K 线数据不足' });
          continue;
        }

        const ts: number[] = klines.map(k => Math.floor(k[0] / 1000));
        const last = ts.length - 1;

        // 2. 共享信号计算（单一真相源）
        const sig = computeSignal(klines);
        const { signal, price, ema20, ema55, rsi,
                macdDif: currentDif, macdDea: currentDea,
                deviationPct, bullTrend, bearTrend, macdGolden, macdDeath } = sig;

        console.log(`[Monitor] ${symbol} ${new Date().toISOString()} | Price: ${price} | Signal: ${signal}`);

        // ── 信号快照落盘（仅信号变化时写入） ──
        try {
          const prevSignal = lastSignalSnap[symbol];
          if (signal !== prevSignal) {
            const dir = path.dirname(SIGNAL_SNAP_PATH);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            const entry = JSON.stringify({
              timestamp: new Date().toISOString(),
              symbol, price, signal, candleTs: ts[last], interval,
              ema20: ema20.toFixed(2), ema55: ema55.toFixed(2), rsi: rsi.toFixed(1),
              macdDif: currentDif.toFixed(2), macdDea: currentDea.toFixed(2),
              deviationPct: deviationPct.toFixed(2),
              bullTrend, bearTrend, macdGolden, macdDeath,
            }) + '\n';
            fs.appendFileSync(SIGNAL_SNAP_PATH, entry, 'utf-8');
            lastSignalSnap[symbol] = signal;
            console.log(`[SignalSnap] ${symbol}: ${prevSignal || '?'} → ${signal}`);
          }
        } catch (snapErr) {
          console.error('[SignalSnap] Write error:', snapErr);
        }

        // 4. 如果有信号，调用下单接口
        if (signal !== 'NONE') {
          if (settings.lastExecCandle?.[symbol] === ts[last]) {
            results.push({
              symbol, price, signal, ema20: ema20.toFixed(2), ema55: ema55.toFixed(2),
              macd: `${currentDif.toFixed(2)}/${currentDea.toFixed(2)}`, rsi: rsi.toFixed(1),
              status: 'idle', message: '当前 K 线已执行过，跳过'
            });
            continue;
          }

          // 内部调用 execute 接口 — 直接用 127.0.0.1 避免 req.headers 读取失败
          const execRes = await fetch(`http://127.0.0.1:3000/api/execute`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ symbol, signal, price, candleTs: ts[last], interval })
          });

          const execJson = await execRes.json();

          if (execJson.rejected) {
            results.push({
              symbol, price, signal, ema20: ema20.toFixed(2), ema55: ema55.toFixed(2),
              macd: `${currentDif.toFixed(2)}/${currentDea.toFixed(2)}`, rsi: rsi.toFixed(1),
              status: 'rejected', reason: execJson.reason
            });
          } else {
            anyExecuted = true;
            results.push({
              symbol, price, signal, ema20: ema20.toFixed(2), ema55: ema55.toFixed(2),
              macd: `${currentDif.toFixed(2)}/${currentDea.toFixed(2)}`, rsi: rsi.toFixed(1),
              status: 'executed', result: execJson
            });
          }
        } else {
          results.push({
            symbol, price, signal, ema20: ema20.toFixed(2), ema55: ema55.toFixed(2),
            macd: `${currentDif.toFixed(2)}/${currentDea.toFixed(2)}`, rsi: rsi.toFixed(1),
            status: 'searching'
          });
        }
      } catch (symErr: any) {
        console.error(`[Monitor] Error for ${symbol}:`, symErr.message);
        results.push({ symbol, status: 'error', message: symErr.message });
      }
    }

    // ── 5. 平仓检测：独立于信号循环之外 ──
    try {
      const { apiKey, apiSecret } = settings;
      if (apiKey && apiSecret && !apiKey.includes('****')) {
        const endpoints = ['https://api.bybit.com', 'https://api-demo.bybit.com'];
        for (const baseUrl of endpoints) {
          const bal = await requestBybit(baseUrl, apiKey, apiSecret, 'GET', '/v5/account/wallet-balance', { accountType: 'UNIFIED' });
          if (bal.retCode === 0) {
            await detectExits(settings, baseUrl);

            // ── 权益曲线记录（每次 monitor 轮询时写入，约每30秒一次） ──
            try {
              const equity = parseFloat(bal.result?.list?.[0]?.totalEquity || '0');
              if (equity > 0) {
                const dir = path.dirname(EQUITY_HISTORY_PATH);
                if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
                const record = JSON.stringify({ t: new Date().toISOString(), equity: Math.round(equity * 100) / 100 }) + '\n';
                fs.appendFileSync(EQUITY_HISTORY_PATH, record, 'utf-8');
                // 定期清理：只保留最近 30 天（约 86400 条，每30秒一条 × 30天 ≈ 86400）
                try {
                  const stat = fs.statSync(EQUITY_HISTORY_PATH);
                  if (stat.size > 10_000_000) { // >10MB 时截断保留后半段
                    const content = fs.readFileSync(EQUITY_HISTORY_PATH, 'utf-8');
                    const lines = content.trim().split('\n');
                    fs.writeFileSync(EQUITY_HISTORY_PATH, lines.slice(-50000).join('\n') + '\n');
                  }
                } catch {}
              }
            } catch (eqErr) {
              console.error('[EquityHistory] Write failed:', eqErr);
            }

            break;
          }
        }
      }
    } catch (e: any) {
      console.error('[Monitor Exit Detection Error]', e.message);
    }

    if (anyExecuted) {
      overallMessage = '已执行信号';
    }

    return NextResponse.json({
      status: anyExecuted ? 'executed' : results.some(r => r.status === 'idle') ? 'idle' : 'searching',
      symbols: results,
      message: overallMessage
    });

  } catch (err: any) {
    console.error('[Monitor Error]', err.message);
    return NextResponse.json({ status: 'error', error: err.message }, { status: 500 });
  }
}
