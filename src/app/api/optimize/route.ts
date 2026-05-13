import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
import { fetchKlines, type Exchange } from '@/lib/klines';
import { DEFAULT_PARAMS, type BacktestParams } from '@/lib/strategy/backtest';
import { runOptimization, type OptimizeConfig, type OptimizeSummary } from '@/lib/strategy/optimizer';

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
    } = body;

    if (!optimizeConfig) {
      return NextResponse.json({ error: '缺少 optimizeConfig' }, { status: 400 });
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

    // 执行优化
    const summary = runOptimization(klines, mergedBase, optimizeConfig);

    // 精简结果 payload：仅保留最后 5 笔交易，丢弃 chartData
    const trimmed: OptimizeSummary = {
      ...summary,
      results: summary.results.map((r) => ({
        ...r,
        result: {
          ...r.result,
          trades: r.result.trades.slice(-5),
          chartData: undefined as any,
        },
      })),
    };

    return NextResponse.json(trimmed);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
