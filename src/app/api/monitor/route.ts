import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { fetchKlines, type Exchange } from '@/lib/klines';
import { computeEMA, computeRSI, computeMACD } from '@/lib/indicators';

const SETTINGS_PATH = path.join(process.cwd(), 'config', 'settings.json');

function readSettings(): Record<string, any> {
  try {
    if (!fs.existsSync(SETTINGS_PATH)) return {};
    return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'));
  } catch { return {}; }
}

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const settings = readSettings();
    if (!settings.botActive) {
      return NextResponse.json({ status: 'paused', message: '机器人已全局禁用' });
    }

    const symbol = 'BTCUSDT';
    const interval = settings.interval || '4h';
    const exchange: Exchange = settings.exchange || 'bybit';

    // 1. 获取最新 K 线（根据用户设置的交易所）
    const klines = await fetchKlines(exchange, symbol, interval, { limit: 200 });
    if (klines.length < 60) throw new Error('K 线数据不足');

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

    console.log(`[Monitor] ${new Date().toISOString()} | Price: ${price} | Signal: ${signal}`);

    // 4. 如果有信号，调用下单接口
    if (signal !== 'NONE') {
      // 检查本周期的幂等性
      if (settings.lastExecCandle === ts[last]) {
        return NextResponse.json({ status: 'idle', message: '当前 K 线已执行过，跳过' });
      }

      // 内部回环调用统一走本地 HTTP，避免生产环境被错误切到 https://localhost 导致下单调用失败
      const internalBase = process.env.INTERNAL_API_BASE || 'http://127.0.0.1:3000';

      const execRes = await fetch(`${internalBase}/api/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          signal,
          price,
          candleTs: ts[last],
          interval
        })
      });

      const execJson = await execRes.json();
      return NextResponse.json({ status: 'executed', signal, result: execJson });
    }

    return NextResponse.json({ 
        status: 'searching', 
        price, 
        ema20: ema20.toFixed(2), 
        ema55: ema55.toFixed(2),
        macd: `${currentDif.toFixed(2)}/${currentDea.toFixed(2)}`,
        message: '扫描完毕，暂无入场信号' 
    });

  } catch (err: any) {
    console.error('[Monitor Error]', err.message);
    return NextResponse.json({ status: 'error', error: err.message }, { status: 500 });
  }
}
