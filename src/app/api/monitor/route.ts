import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fetchKlines, type Exchange } from '@/lib/klines';
import { computeEMA, computeRSI, computeMACD } from '@/lib/indicators';
import { generateTradeCardImage, type ExitCardData } from '@/lib/trade-card';

const SETTINGS_PATH = path.join(process.cwd(), 'config', 'settings.json');
const LAST_POS_PATH  = path.join(process.cwd(), 'config', 'last_positions.json');
const EXIT_LOG_PATH  = path.join(process.cwd(), 'config', 'exit_notified.json');
const SNAPSHOTS_PATH = path.join(process.cwd(), 'config', 'trade-snapshots.json'); // track notified exits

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
  const now = Date.now();

    // Compare: find closed positions
    for (const last of lastPositions) {
      const stillOpen = currentPositions.find(p => p.symbol === last.symbol && p.size > 0);
      if (stillOpen) continue; // still holding

      // Position was closed — check if we already notified
      const notifyKey = `${last.symbol}_${last.side}_${last.size}`;
      if (notified.has(notifyKey)) continue;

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
          const recent = closedRes.result.list[0]; // most recent
          exitPnl = parseFloat(recent.closedPnl || '0');
          exitPrice = parseFloat(recent.avgExitPrice || '0');
          exitType = recent.orderType === 'Market' ? '止损/TS' : '部分止盈';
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
          const klines = await fetchKlines(exchange, last.symbol, snapInterval, { limit: 200 });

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

    for (const symbol of symbols) {
      try {
        // 1. 获取最新 K 线
        const klines = await fetchKlines(exchange, symbol, interval, { limit: 500 });
        if (klines.length < 60) {
          results.push({ symbol, status: 'error', message: 'K 线数据不足' });
          continue;
        }

        const ts: number[]     = klines.map(k => Math.floor(k[0] / 1000));
        const closes: number[] = klines.map(k => k[4]);
        const last = closes.length - 1;

        // 2. 计算指标
        const e20Arr = computeEMA(closes, 20);
        const e55Arr = computeEMA(closes, 55);
        const rsiArr = computeRSI(closes);
        const { dif, dea } = computeMACD(closes);

        const price    = closes[last];
        const ema20    = e20Arr[last];
        const ema55    = e55Arr[last];
        const rsi      = rsiArr[last];
        const currentDif = dif[last];
        const currentDea = dea[last];

        // 3. 信号判定
        const bullTrend  = ema20 > ema55;
        const bearTrend  = ema20 < ema55;
        const macdGolden = currentDif > currentDea;
        const macdDeath  = currentDif < currentDea;

        const deviationPct = (Math.abs(price - ema20) / ema20) * 100;
        const safeDeviation = deviationPct <= 1.5;
        const rsiSafeForLong = rsi < 65;
        const rsiSafeForShort = rsi > 35;

        let signal: 'LONG' | 'SHORT' | 'NONE' = 'NONE';
        if (bullTrend && macdGolden && safeDeviation && rsiSafeForLong) signal = 'LONG';
        else if (bearTrend && macdDeath && safeDeviation && rsiSafeForShort) signal = 'SHORT';

        console.log(`[Monitor] ${symbol} ${new Date().toISOString()} | Price: ${price} | Signal: ${signal}`);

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

          const protocol = process.env.NODE_ENV === 'production' ? 'https' : 'http';
          const host = req.headers.get('host') || 'localhost:3000';

          const execRes = await fetch(`${protocol}://${host}/api/execute`, {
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
