import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fetchHistoricalKlines, type Exchange } from '@/lib/klines';

const SETTINGS_PATH = path.join(process.cwd(), 'config', 'settings.json');
const SNAPSHOTS_PATH = path.join(process.cwd(), 'config', 'trade-snapshots.json');

function readSettings(): Record<string, any> {
  try {
    if (!fs.existsSync(SETTINGS_PATH)) return {};
    return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'));
  } catch { return {}; }
}

// ── 入场指标快照读取 ──────────────────────────────────────────────────────────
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

/**
 * 根据入场时间和交易对匹配快照
 * 允许 ±30 秒的时间容差
 */
function findSnapshot(symbol: string, entryTs: number, side: 'Buy' | 'Sell'): TradeSnapshot | null {
  const snapshots = readSnapshots();
  const expectedSide = side === 'Buy' ? 'LONG' : 'SHORT';
  const tolerance = 30_000; // 30 秒容差

  // 按时间最接近的匹配
  let best: TradeSnapshot | null = null;
  let bestDiff = Infinity;

  for (const snap of snapshots) {
    if (snap.symbol !== symbol) continue;
    if (snap.side !== expectedSide) continue;
    const diff = Math.abs(snap.timestamp - entryTs);
    if (diff < bestDiff && diff <= tolerance) {
      bestDiff = diff;
      best = snap;
    }
  }

  return best;
}

function bybitSign(apiKey: string, apiSecret: string, params: Record<string, string>) {
  const timestamp   = Date.now().toString();
  const recvWindow  = '5000';
  const qs          = new URLSearchParams(params).toString();
  const preHash     = `${timestamp}${apiKey}${recvWindow}${qs}`;
  const signature   = crypto.createHmac('sha256', apiSecret).update(preHash).digest('hex');
  return { timestamp, recvWindow, signature, qs };
}

async function fetchBybit(baseUrl: string, apiKey: string, apiSecret: string, endpoint: string, params: Record<string, string>) {
  const { timestamp, recvWindow, signature, qs } = bybitSign(apiKey, apiSecret, params);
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

// ── Indicator helpers ──────────────────────────────────────────────────────────
function calcEMA(data: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out = [data[0]];
  for (let i = 1; i < data.length; i++) out.push(data[i] * k + out[i - 1] * (1 - k));
  return out;
}
function calcRSI(data: number[], p = 14): number[] {
  const out: number[] = Array(p).fill(50);
  for (let i = p; i < data.length; i++) {
    let g = 0, l = 0;
    for (let j = i - p + 1; j <= i; j++) { const d = data[j] - data[j - 1]; d > 0 ? (g += d) : (l -= d); }
    out.push(100 - 100 / (1 + (l === 0 ? 999 : g / l)));
  }
  return out;
}
function calcMACD(data: number[]) {
  const dif = calcEMA(data, 12).map((v, i) => v - calcEMA(data, 26)[i]);
  const dea = calcEMA(dif, 9);
  return { dif, dea, hist: dif.map((v, i) => v - dea[i]) };
}

// ── Grade a trade ──────────────────────────────────────────────────────────────
interface TradeContext {
  ema20: number; ema55: number;
  rsi: number;
  macdDif: number; macdDea: number;
  price: number;
  side: 'Buy' | 'Sell';  // position side when opened
}

function gradeEntry(ctx: TradeContext): {
  grade: 'A' | 'B' | 'C' | 'D';
  score: number;
  conditions: { label: string; met: boolean; weight: number }[];
  summary: string;
} {
  const isLong = ctx.side === 'Buy';
  const deviation = Math.abs((ctx.price - ctx.ema20) / ctx.ema20) * 100;

  const conditions = [
    {
      label:  isLong ? `EMA20 (${ctx.ema20.toFixed(1)}) > EMA55 (${ctx.ema55.toFixed(1)}) — 多头排列` : `EMA20 (${ctx.ema20.toFixed(1)}) < EMA55 (${ctx.ema55.toFixed(1)}) — 空头排列`,
      met:    isLong ? ctx.ema20 > ctx.ema55 : ctx.ema20 < ctx.ema55,
      weight: 30,
    },
    {
      label:  isLong ? `MACD 多头：DIF (${ctx.macdDif.toFixed(4)}) > DEA (${ctx.macdDea.toFixed(4)})` : `MACD 空头：DIF (${ctx.macdDif.toFixed(4)}) < DEA (${ctx.macdDea.toFixed(4)})`,
      met:    isLong ? ctx.macdDif > ctx.macdDea : ctx.macdDif < ctx.macdDea,
      weight: 30,
    },
    {
      label:  `价格偏离度 ${deviation.toFixed(2)}% ≤ 1.5%（防追高/追跌）`,
      met:    deviation <= 1.5,
      weight: 20,
    },
    {
      label:  isLong
        ? `RSI ${ctx.rsi.toFixed(1)} < 65（无超买风险）`
        : `RSI ${ctx.rsi.toFixed(1)} > 35（无超卖风险）`,
      met:    isLong ? ctx.rsi < 65 : ctx.rsi > 35,
      weight: 20,
    },
  ];

  const score = conditions.reduce((s, c) => s + (c.met ? c.weight : 0), 0);
  const grade = score >= 90 ? 'A' : score >= 70 ? 'B' : score >= 50 ? 'C' : 'D';

  const metCount = conditions.filter(c => c.met).length;
  const summary = grade === 'A'
    ? '完美入场：所有策略条件全部满足，是一次高质量的规则信号交易。'
    : grade === 'B'
    ? `良好入场：${metCount}/4 个条件满足，基本符合策略规则，存在轻微风险点。`
    : grade === 'C'
    ? `谨慎入场：仅 ${metCount}/4 个条件满足，入场较为激进，需复盘是否有更好时机。`
    : `问题入场：仅 ${metCount}/4 个条件满足，此次入场偏离策略规则，建议深度复盘。`;

  return { grade, score, conditions, summary };
}

function evaluateExit(closedPnl: number, entryContext: ReturnType<typeof gradeEntry>): {
  verdict: '优质交易' | '策略性亏损' | '错误亏损' | '超额盈利';
  color: string;
  reason: string;
} {
  const goodEntry = entryContext.score >= 70;
  if (closedPnl > 0 && goodEntry)  return { verdict: '优质交易',   color: '#22c55e', reason: '入场规范且盈利，是策略有效执行的体现。' };
  if (closedPnl > 0 && !goodEntry) return { verdict: '超额盈利',   color: '#f59e0b', reason: '入场规则不理想但最终盈利，需警惕运气成分，避免形成坏习惯。' };
  if (closedPnl < 0 && goodEntry)  return { verdict: '策略性亏损', color: '#6366f1', reason: '入场规范但市场不配合，属于策略的正常风险，无需过度纠结。' };
  return                                   { verdict: '错误亏损',   color: '#ef4444', reason: '入场规则有缺陷且亏损，是最需要复盘的类型，务必避免重复。' };
}

const INVALID_KEY_CODES = new Set([10003, 10004, 33004]);

export async function GET(req: Request) {
  const settings  = readSettings();
  const apiKey    = settings.apiKey;
  const apiSecret = settings.apiSecret;

  if (!apiKey || !apiSecret || apiKey.includes('****')) {
    return NextResponse.json({ error: 'API Key 未配置' }, { status: 400 });
  }

  const reqUrl    = new URL(req.url);
  const symbol    = reqUrl.searchParams.get('symbol')    ?? 'BTCUSDT';
  const interval  = reqUrl.searchParams.get('interval')  ?? '4h';
  const exchange: Exchange = (settings.exchange as Exchange) || 'bybit';
  const customStart = reqUrl.searchParams.get('startTime');
  const customEnd   = reqUrl.searchParams.get('endTime');
  const envParam    = reqUrl.searchParams.get('env')       ?? 'AUTO';
  const windowMs    = 7 * 24 * 60 * 60 * 1000;

  let bybitEndpoints = [
    { url: 'https://api.bybit.com',      label: 'LIVE' },
    { url: 'https://api-demo.bybit.com', label: 'DEMO' },
  ];

  // 如果手动指定了环境，则只查那一个
  if (envParam === 'LIVE') {
    bybitEndpoints = [{ url: 'https://api.bybit.com', label: 'LIVE' }];
  } else if (envParam === 'DEMO') {
    bybitEndpoints = [{ url: 'https://api-demo.bybit.com', label: 'DEMO' }];
  }


  let closedList: any[] = [];
  let environment = 'DEMO';
  let lastError = '';

  for (const { url: baseUrl, label } of bybitEndpoints) {
    try {
      const allClosed: any[] = [];

      if (customStart && customEnd) {
        let endTs   = parseInt(customEnd);
        const startTs = parseInt(customStart);
        // Bybit 限制单次查询跨度 7 天，循环分段抓取
        while (endTs > startTs) {
          const segStart = Math.max(startTs, endTs - windowMs + 60_000);
          const p: Record<string, string> = { category: 'linear', limit: '50', startTime: segStart.toString(), endTime: endTs.toString() };
          if (symbol) p.symbol = symbol;
          const j = await fetchBybit(baseUrl, apiKey, apiSecret, '/v5/position/closed-pnl', p);
          
          if (INVALID_KEY_CODES.has(j.retCode)) {
             throw new Error(`API Key 无效 (${j.retCode})`);
          }

          if (j.retCode === 0 && j.result?.list) allClosed.push(...j.result.list);
          endTs = segStart - 60_000;
        }
      } else {
        let endTime = Date.now();
        for (let w = 0; w < 4; w++) {
          const startTime = endTime - windowMs + 60_000;
          const p: Record<string, string> = { category: 'linear', limit: '50', startTime: startTime.toString(), endTime: endTime.toString() };
          if (symbol) p.symbol = symbol;
          const j = await fetchBybit(baseUrl, apiKey, apiSecret, '/v5/position/closed-pnl', p);
          
          if (INVALID_KEY_CODES.has(j.retCode)) {
             throw new Error(`API Key 无效 (${j.retCode})`);
          }

          if (j.retCode === 0 && j.result?.list) allClosed.push(...j.result.list);
          endTime = startTime - 60_000;
        }
      }

      // 如果在这个环境下找到了记录，才锁定环境并退出循环
      if (allClosed.length > 0) {
        closedList = allClosed;
        environment = label;
        break;
      } else {
        lastError = `${label}: 未找到平仓记录`;
        // 继续循环尝试下一个环境
      }

    } catch (err: any) {
      lastError = `${label} 连接或验证失败: ${err.message}`;
      continue;
    }
  }


  // ── 读取配置中的止损/止盈参数 ──────────────────────────────────────────────
  const slPct = parseFloat(settings.slPct) || 2;
  const tpPct = parseFloat(settings.tpPct) || 2;

  // ── 对每笔交易重建指标并评分 ────────────────────────────────────────────────
  const reports = await Promise.all(
    closedList
      .sort((a, b) => parseInt(b.updatedTime) - parseInt(a.updatedTime))
      .slice(0, 50) // 最多分析最近 50 笔
      .map(async (trade: any) => {
        const entryTs     = parseInt(trade.createdTime);
        const exitTs      = parseInt(trade.updatedTime);
        const avgEntry    = parseFloat(trade.avgEntryPrice);
        const avgExit     = parseFloat(trade.avgExitPrice);
        const closedPnl   = parseFloat(trade.closedPnl);
        const tradeSym    = trade.symbol || symbol;
        // ⚠️ Bybit closed-pnl 的 side 是"平仓订单方向"，需要反转才是"持仓方向"
        // side="Sell" 表示平仓时卖出 → 原始持仓是做多(Buy)
        // side="Buy"  表示平仓时买入 → 原始持仓是做空(Sell)
        const closingSide = trade.side as 'Buy' | 'Sell';
        const side: 'Buy' | 'Sell' = closingSide === 'Buy' ? 'Sell' : 'Buy';

        // 优先使用入场时保存的指标快照
        const snapshot = findSnapshot(tradeSym, entryTs, side);

        let entryAnalysis: ReturnType<typeof gradeEntry> | null = null;
        let exitConditions: string[] = [];
        let entryIndicators = { ema20: 0, ema55: 0, rsi: 0, macdDif: 0, macdDea: 0, macdHist: 0, price: 0 };
        let exitIndicators  = { ema20: 0, ema55: 0, rsi: 0, macdDif: 0, macdDea: 0, price: 0 };
        let snapshotUsed = false;

        try {
          // ── 入场时刻指标（优先使用快照）──────────────────────────────────────
          if (snapshot) {
            // 使用下单时保存的真实指标快照
            entryIndicators = {
              ema20:    snapshot.ema20,
              ema55:    snapshot.ema55,
              rsi:      snapshot.rsi,
              macdDif:  snapshot.macdDif,
              macdDea:  snapshot.macdDea,
              macdHist: 0,
              price:    snapshot.price,
            };

            entryAnalysis = gradeEntry({
              ema20:   snapshot.ema20,
              ema55:   snapshot.ema55,
              rsi:     snapshot.rsi,
              macdDif: snapshot.macdDif,
              macdDea: snapshot.macdDea,
              price:   snapshot.price,
              side,
            });
            snapshotUsed = true;
          } else {
            // 回退：从交易所重建指标（已修复 K 线对齐）
            const entryKlines = await fetchHistoricalKlines(exchange, tradeSym, interval, entryTs, 120);
            if (entryKlines.length >= 30) {
              const closes = entryKlines.map(k => k[4]);
              const ema20s = calcEMA(closes, 20);
              const ema55s = calcEMA(closes, 55);
              const rsiVs  = calcRSI(closes);
              const { dif, dea, hist } = calcMACD(closes);
              const last = closes.length - 1;

              entryIndicators = {
                ema20:    ema20s[last],
                ema55:    ema55s[last],
                rsi:      rsiVs[last],
                macdDif:  dif[last],
                macdDea:  dea[last],
                macdHist: hist[last],
                price:    closes[last],
              };

              entryAnalysis = gradeEntry({
                ema20:   ema20s[last],
                ema55:   ema55s[last],
                rsi:     rsiVs[last],
                macdDif: dif[last],
                macdDea: dea[last],
                price:   closes[last],
                side,
              });
            }
          }

          // ── 离场时刻指标 ──────────────────────────────────────────────────────
          const exitKlines = await fetchHistoricalKlines(exchange, tradeSym, interval, exitTs, 120);
          if (exitKlines.length >= 30) {
            const closes = exitKlines.map(k => k[4]);
            const ema20s = calcEMA(closes, 20);
            const ema55s = calcEMA(closes, 55);
            const rsiVs  = calcRSI(closes);
            const { dif, dea } = calcMACD(closes);
            const last = closes.length - 1;
            const prev = last - 1;

            exitIndicators = {
              ema20:   ema20s[last],
              ema55:   ema55s[last],
              rsi:     rsiVs[last],
              macdDif: dif[last],
              macdDea: dea[last],
              price:   closes[last],
            };

            const isLong = side === 'Buy';

            // 推断平仓原因（使用配置中的止损/止盈百分比）
            if (isLong) {
              if (dif[last] < dea[last] && dif[prev] >= dea[prev]) exitConditions.push('MACD 出现死叉');
              if (ema20s[last] < ema55s[last]) exitConditions.push('EMA 转为空头排列');
              if (avgExit < avgEntry * (1 - slPct / 100)) exitConditions.push('触发硬止损（SL）');
              if (avgExit > avgEntry * (1 + tpPct / 100)) exitConditions.push('触发止盈（TP）');
            } else {
              if (dif[last] > dea[last] && dif[prev] <= dea[prev]) exitConditions.push('MACD 出现金叉');
              if (ema20s[last] > ema55s[last]) exitConditions.push('EMA 转为多头排列');
              if (avgExit > avgEntry * (1 + slPct / 100)) exitConditions.push('触发硬止损（SL）');
              if (avgExit < avgEntry * (1 - tpPct / 100)) exitConditions.push('触发止盈（TP）');
            }
            if (exitConditions.length === 0) exitConditions.push('策略条件翻转 / 移动止损触发');
          }
        } catch {
          // 指标重建失败时跳过，仍输出基本信息
        }

        const pnlPct = avgEntry > 0 ? ((avgExit - avgEntry) / avgEntry * 100 * (side === 'Buy' ? 1 : -1)) : 0;
        const verdict = entryAnalysis ? evaluateExit(closedPnl, entryAnalysis) : null;

        return {
          orderId:       trade.orderId,
          symbol:        tradeSym,
          side,
          qty:           parseFloat(trade.qty),
          avgEntryPrice: avgEntry,
          avgExitPrice:  avgExit,
          closedPnl,
          pnlPct:        parseFloat(pnlPct.toFixed(3)),
          entryTime:     new Date(entryTs).toLocaleString('zh-CN', { hour12: false }),
          exitTime:      new Date(exitTs).toLocaleString('zh-CN',  { hour12: false }),
          entryTs,
          exitTs,
          interval,
          // 入场评分
          entryGrade:       entryAnalysis?.grade ?? 'N/A',
          entryScore:       entryAnalysis?.score ?? 0,
          entrySummary:     entryAnalysis?.summary ?? '指标数据不足，无法评分',
          entryConditions:  entryAnalysis?.conditions ?? [],
          entryIndicators,
          snapshotUsed,     // 标记是否使用了真实快照
          // 离场分析
          exitConditions,
          exitIndicators,
          // 综合评判
          verdict:    verdict?.verdict ?? '数据不足',
          verdictColor: verdict?.color ?? 'var(--text-muted)',
          verdictReason: verdict?.reason ?? '',
        };
      })
  );

  return NextResponse.json({
    environment,
    symbol,
    interval,
    totalTrades:  reports.length,
    totalPnl:     parseFloat(reports.reduce((s, r) => s + r.closedPnl, 0).toFixed(2)),
    winRate:      reports.length > 0 ? parseFloat(((reports.filter(r => r.closedPnl > 0).length / reports.length) * 100).toFixed(1)) : 0,
    gradeBreakdown: {
      A: reports.filter(r => r.entryGrade === 'A').length,
      B: reports.filter(r => r.entryGrade === 'B').length,
      C: reports.filter(r => r.entryGrade === 'C').length,
      D: reports.filter(r => r.entryGrade === 'D').length,
    },
    verdictBreakdown: {
      '优质交易':   reports.filter(r => r.verdict === '优质交易').length,
      '策略性亏损': reports.filter(r => r.verdict === '策略性亏损').length,
      '超额盈利':   reports.filter(r => r.verdict === '超额盈利').length,
      '错误亏损':   reports.filter(r => r.verdict === '错误亏损').length,
    },
    trades: reports,
    lastError,
  });
}
