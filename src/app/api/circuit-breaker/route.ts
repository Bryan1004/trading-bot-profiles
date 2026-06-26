import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { isDemoMode, demoData } from '@/lib/demo-data';
import { isLocalDevReq, mockCircuitBreaker } from '@/lib/local-mock';

const SETTINGS_PATH = path.join(process.cwd(), 'config', 'settings.json');
const EVENTS_PATH = path.join(process.cwd(), 'config', 'position_events.jsonl');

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

function bybitSign(apiKey: string, apiSecret: string, params: Record<string, any> | string, isPost = false) {
  const timestamp = Date.now().toString();
  const recvWindow = '5000';
  const payloadStr = isPost ? (typeof params === 'string' ? params : JSON.stringify(params)) : new URLSearchParams(params as Record<string, string>).toString();
  const preHash = `${timestamp}${apiKey}${recvWindow}${payloadStr}`;
  const signature = crypto.createHmac('sha256', apiSecret).update(preHash).digest('hex');
  return { timestamp, recvWindow, signature, payloadStr };
}

async function requestBybit(baseUrl: string, apiKey: string, apiSecret: string, method: 'GET' | 'POST', endpoint: string, params: any) {
  const isPost = method === 'POST';
  const { timestamp, recvWindow, signature, payloadStr } = bybitSign(apiKey, apiSecret, params, isPost);
  const url = isPost ? `${baseUrl}${endpoint}` : `${baseUrl}${endpoint}?${payloadStr}`;
  const res = await fetch(url, {
    method,
    headers: {
      'X-BAPI-API-KEY': apiKey,
      'X-BAPI-TIMESTAMP': timestamp,
      'X-BAPI-RECV-WINDOW': recvWindow,
      'X-BAPI-SIGN': signature,
      ...(isPost ? { 'Content-Type': 'application/json' } : {}),
    },
    body: isPost ? payloadStr : undefined,
    signal: AbortSignal.timeout(5000),
  });
  return res.json();
}

// ── Thresholds ───────────────────────────────────────────────────────────────
const MAX_DRAWDOWN_PCT = 15;
const MAX_CONSECUTIVE_LOSS_DAYS = 3;
const MAX_DAILY_LOSS_PCT = 5;
const MAX_LEVERAGE = 3;
const MAX_MONTH_LOSS_PCT = 5;
const DEFAULT_BUFFER_PCT = 14.5;

export async function GET(request: Request) {
  // ── Local Dev Mock ──
  if (isLocalDevReq(request)) {
    return NextResponse.json(mockCircuitBreaker);
  }

  // ── Demo Mode ──
  if (isDemoMode()) {
    return NextResponse.json(demoData.circuitBreaker);
  }

  try {
    const settings = readSettings();
    const { apiKey, apiSecret } = settings;
    if (!apiKey || !apiSecret) {
      return NextResponse.json({ error: 'No API credentials' }, { status: 400 });
    }

    // Find valid endpoint: LIVE → DEMO
    const endpoints = ['https://api.bybit.com', 'https://api-demo.bybit.com'];
    let validUrl = '';
    for (const url of endpoints) {
      try {
        const bal = await requestBybit(url, apiKey, apiSecret, 'GET', '/v5/account/wallet-balance', { accountType: 'UNIFIED' });
        if (bal.retCode === 0) { validUrl = url; break; }
      } catch { /* try next */ }
    }
    if (!validUrl) {
      return NextResponse.json({ error: 'Cannot connect to Bybit' }, { status: 502 });
    }

    // 1. Wallet balance
    const balRes = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/account/wallet-balance', { accountType: 'UNIFIED' });
    const currentEquity = parseFloat(balRes.result?.list?.[0]?.totalEquity || '0');

    // 2. All positions (for leverage calc)
    const posRes = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/position/list', { category: 'linear' });
    const openPositions = (posRes.result?.list || []).filter((p: any) => parseFloat(p.size) > 0);
    let totalPositionValue = 0;
    for (const pos of openPositions) {
      totalPositionValue += Math.abs(parseFloat(pos.size)) * parseFloat(pos.markPrice || '0');
    }

    // 3. Closed PnL — 分 4 个 7 天窗口拉取（同 positions 页面的做法，DEMO 需要窗口才能返回数据）
    const windowMs = 7 * 24 * 60 * 60 * 1000;
    const allClosedTrades: any[] = [];
    let currentEnd = Date.now();
    for (let w = 0; w < 12; w++) {
      const segStart = currentEnd - windowMs + 60_000;
      const pnlRes = await requestBybit(validUrl, apiKey, apiSecret, 'GET', '/v5/position/closed-pnl', {
        category: 'linear', limit: '50',
        startTime: segStart.toString(), endTime: currentEnd.toString(),
      });
      if (pnlRes.retCode === 0 && pnlRes.result?.list) {
        allClosedTrades.push(...pnlRes.result.list);
      }
      currentEnd = segStart - 60_000;
    }
    // 去重（按 orderId）
    const seen = new Set<string>();
    const closedTrades = allClosedTrades.filter((t: any) => {
      if (seen.has(t.orderId)) return false;
      seen.add(t.orderId);
      return true;
    });

    // ── Peak equity tracking ──
    let peakEquity = settings.peakEquity as number || currentEquity;
    let needsSave = false;
    if (!settings.peakEquity) {
      peakEquity = currentEquity;
      needsSave = true;
    } else if (currentEquity > peakEquity) {
      peakEquity = currentEquity;
      needsSave = true;
    }
    if (needsSave) {
      settings.peakEquity = peakEquity;
      writeSettings(settings);
    }

    // ── Drawdown ──
    const drawdownPct = peakEquity > 0 ? ((peakEquity - currentEquity) / peakEquity) * 100 : 0;
    const drawdownTriggered = drawdownPct >= MAX_DRAWDOWN_PCT;

    // ── Drawdown Buffer (soft threshold for new-open blocking) ──
    const bufferThreshold = settings.drawdownBufferPct ?? DEFAULT_BUFFER_PCT;
    const bufferTriggered = drawdownPct >= bufferThreshold;
    const bufferRemaining = Math.max(0, Math.round((bufferThreshold - drawdownPct) * 100) / 100);

    // ── Has active positions? ──
    const hasPositions = openPositions.length > 0;

    // ── Consecutive loss days ──
    const todayStartMs = new Date();
    todayStartMs.setUTCHours(0, 0, 0, 0);
    const dailyPnlMap = new Map<string, number>();
    for (const t of closedTrades) {
      const ts = parseInt(t.createdTime || '0');
      if (ts <= 0) continue;
      const d = new Date(ts);
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
      const pnl = parseFloat(t.closedPnl ?? t.realisedPnl ?? '0');
      dailyPnlMap.set(key, (dailyPnlMap.get(key) || 0) + pnl);
    }
    const sortedDays = Array.from(dailyPnlMap.entries()).sort((a, b) => b[0].localeCompare(a[0]));
    let consecutiveLossDays = 0;
    for (const [, pnl] of sortedDays) {
      if (pnl < 0) consecutiveLossDays++;
      else break;
    }
    const consecutiveLossTriggered = consecutiveLossDays >= MAX_CONSECUTIVE_LOSS_DAYS;

    // ── Daily PnL (today UTC) ──
    let todayPnL = 0;
    for (const t of closedTrades) {
      const ts = parseInt(t.createdTime || '0');
      if (ts >= todayStartMs.getTime()) {
        todayPnL += parseFloat(t.closedPnl ?? t.realisedPnl ?? '0');
      }
    }
    const dailyLossPct = currentEquity > 0 ? (Math.abs(todayPnL) / currentEquity) * 100 : 0;
    const dailyLossTriggered = todayPnL < 0 && dailyLossPct >= MAX_DAILY_LOSS_PCT;

    // ── Current leverage ──
    const currentLeverage = currentEquity > 0 ? totalPositionValue / currentEquity : 0;
    const leverageTriggered = currentLeverage >= MAX_LEVERAGE;

    // ── 30-day cumulative PnL ──
    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
    let monthPnL = 0;

    // 先尝试 Bybit API（LIVE 环境走这个）
    for (const t of closedTrades) {
      const ts = parseInt(t.createdTime || '0');
      if (ts >= thirtyDaysAgo) {
        monthPnL += parseFloat(t.closedPnl ?? t.realisedPnl ?? '0');
      }
    }

    // 如果 API 没返回数据（DEMO 环境 closed-pnl 为空），fallback 到本地文件
    if (monthPnL === 0 && closedTrades.length === 0) {
      try {
        if (fs.existsSync(EVENTS_PATH)) {
          const raw = fs.readFileSync(EVENTS_PATH, 'utf-8').trim();
          if (raw) {
            for (const line of raw.split('\n')) {
              try {
                const ev = JSON.parse(line);
                if (ev.eventType === 'exit' && ev.pnl != null) {
                  const ts = new Date(ev.timestamp).getTime();
                  if (!isNaN(ts) && ts >= thirtyDaysAgo) {
                    monthPnL += parseFloat(ev.pnl);
                  }
                }
              } catch {}
            }
          }
        }
      } catch {}
    }

    const monthLossPct = currentEquity > 0 ? (Math.abs(monthPnL) / currentEquity) * 100 : 0;
    const monthLossTriggered = monthPnL < 0 && monthLossPct >= MAX_MONTH_LOSS_PCT;

    // ── Status determination ──
    const reasons: string[] = [];
    if (drawdownTriggered) reasons.push(`回撤 ${drawdownPct.toFixed(2)}% 超过 ${MAX_DRAWDOWN_PCT}%`);
    if (consecutiveLossTriggered) reasons.push(`连续 ${consecutiveLossDays} 天亏损`);
    if (dailyLossTriggered) reasons.push(`今日亏损 ${dailyLossPct.toFixed(2)}% 超过 ${MAX_DAILY_LOSS_PCT}%`);
    if (leverageTriggered) reasons.push(`杠杆 ${currentLeverage.toFixed(2)}x 超过 ${MAX_LEVERAGE}x`);
    if (monthLossTriggered) reasons.push(`30天亏损 ${monthLossPct.toFixed(2)}% 超过 ${MAX_MONTH_LOSS_PCT}%`);

    return NextResponse.json({
      enabled: true,
      status: reasons.length > 0 ? 'triggered' : 'normal',
      triggeredReason: reasons.join('; '),
      peakEquity: Math.round(peakEquity * 100) / 100,
      currentEquity: Math.round(currentEquity * 100) / 100,
      drawdownPct: Math.round(drawdownPct * 100) / 100,
      drawdownTriggered,
      maxDrawdownPct: MAX_DRAWDOWN_PCT,
      // ── Buffer fields ──
      drawdownBufferPct: bufferThreshold,
      drawdownBufferTriggered: bufferTriggered,
      drawdownBufferRemaining: bufferRemaining,
      hasPositions,
      // ── ──
      consecutiveLossDays,
      consecutiveLossTriggered,
      maxConsecutiveLossDays: MAX_CONSECUTIVE_LOSS_DAYS,
      todayPnL: Math.round(todayPnL * 100) / 100,
      dailyLossPct: Math.round(dailyLossPct * 100) / 100,
      dailyLossTriggered,
      maxDailyLossPct: MAX_DAILY_LOSS_PCT,
      currentLeverage: Math.round(currentLeverage * 100) / 100,
      leverageTriggered,
      maxLeverage: MAX_LEVERAGE,
      monthPnL: Math.round(monthPnL * 100) / 100,
      monthLossTriggered,
      maxMonthLossPct: MAX_MONTH_LOSS_PCT,
    });
  } catch (err: any) {
    console.error('[CircuitBreaker] Error:', err);
    return NextResponse.json({ error: 'Circuit breaker check failed', detail: err.message }, { status: 500 });
  }
}
