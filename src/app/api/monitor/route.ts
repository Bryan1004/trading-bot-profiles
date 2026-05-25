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
          // 检查本周期的幂等性（按币种）
          if (settings.lastExecCandle?.[symbol] === ts[last]) {
            results.push({
              symbol, price, signal, ema20: ema20.toFixed(2), ema55: ema55.toFixed(2),
              macd: `${currentDif.toFixed(2)}/${currentDea.toFixed(2)}`, rsi: rsi.toFixed(1),
              status: 'idle', message: '当前 K 线已执行过，跳过'
            });
            continue;
          }

          // 内部调用下单接口
          const protocol = process.env.NODE_ENV === 'production' ? 'https' : 'http';
          const host = req.headers.get('host') || 'localhost:3000';

          const execRes = await fetch(`${protocol}://${host}/api/execute`, {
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
