import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
import { fetchKlines, type Exchange } from '@/lib/klines';
import { DEFAULT_PARAMS, type BacktestParams } from '@/lib/strategy/backtest';
import { runOptimization, type OptimizeConfig } from '@/lib/strategy/optimizer';

// ── 全局中断控制 ──────────────────────────────────────────────────────────────
// 前端调用 POST /api/optimize/stop 设置此标志，优化循环检测到后中断
let abortFlag = false;

async function waitForAbortOrDelay(ms = 0) {
  if (ms > 0) await new Promise(r => setTimeout(r, ms));
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      exchange = 'bybit',
      symbol = 'BTCUSDT',
      interval = '4h',
      limit = 500,
      baseParams,
      optimizeConfig,
      params: frontendParams,
      target: frontendTarget,
    } = body;

    // ── 适配前端格式 ──
    let resolvedConfig: OptimizeConfig;

    if (optimizeConfig) {
      resolvedConfig = optimizeConfig;
    } else if (frontendParams && frontendTarget) {
      const paramLabels: Record<string, string> = {
        ema1: 'EMA 快线周期', ema2: 'EMA 慢线周期',
        slPct: '止损 %', tpPct: '止盈 %', tsPct: '移动回撤 %',
        adxPeriod: 'ADX 周期', adxMin: 'ADX 阈值',
        rsiP: 'RSI 周期', riskPct: '风险 %', tpQtyPct: '止盈比例 %', cooldown: '冷却期',
      };
      resolvedConfig = {
        params: Object.entries(frontendParams as Record<string, {min: number; max: number; step: number}>).map(([key, range]) => ({
          key: key as keyof BacktestParams,
          label: paramLabels[key] || key,
          min: range.min,
          max: range.max,
          step: range.step,
        })),
        target: frontendTarget as OptimizeConfig['target'],
        minTrades: 3,
        sortAsc: false,
        topN: 30,
        maxCombos: 2000, // 硬上限，防止 OOM
      };
    } else {
      return NextResponse.json({ error: '缺少 optimizeConfig 或 params/target' }, { status: 400 });
    }

    // 获取 K 线数据
    const klines = await fetchKlines(exchange as Exchange, symbol, interval, { limit });
    if (klines.length < 100) {
      return NextResponse.json({ error: 'K线数据不足，需要至少 100 根' }, { status: 400 });
    }

    // 合并基准参数
    const mergedBase: BacktestParams = {
      ...DEFAULT_PARAMS,
      ...baseParams,
      symbol,
      interval,
      limit,
    };

    // ── 重置中断标志 ──
    abortFlag = false;

    // ── 边运行边检查中断 ──
    // 通过每 50 个组合检查一次 abortFlag 来模拟 AbortSignal
    const controller = new AbortController();
    const checkInterval = setInterval(() => {
      if (abortFlag) {
        controller.abort();
        clearInterval(checkInterval);
      }
    }, 100); // 每 100ms 检查

    const summary = runOptimization(klines, mergedBase, resolvedConfig, controller.signal);
    clearInterval(checkInterval);

    // ── 转换为前端格式 ──
    type FrontendResult = {
      params: Record<string, number>;
      totalReturn: number;
      winRate: number;
      sharpe: number;
      calmar: number;
      profitFactor: number;
      trades: number;
    };

    const results: FrontendResult[] = summary.results.map(r => ({
      params: r.params as Record<string, number>,
      totalReturn: r.result.totalReturn,
      winRate: r.result.winRate,
      sharpe: r.result.sharpe,
      calmar: r.result.calmar,
      profitFactor: r.result.profitFactor,
      trades: r.result.trades.length,
    }));

    return NextResponse.json({
      results,
      totalCombinations: summary.totalCombinations,
      completedCombinations: summary.completedCombinations,
      elapsedMs: summary.elapsedMs,
      aborted: summary.aborted,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// ── 停止优化 ──────────────────────────────────────────────────────────────────
export async function PUT() {
  abortFlag = true;
  return NextResponse.json({ ok: true, message: '优化已终止' });
}
