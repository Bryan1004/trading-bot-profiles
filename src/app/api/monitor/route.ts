import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';

const SETTINGS_PATH = path.join(process.cwd(), 'config', 'settings.json');

function readSettings(): Record<string, any> {
  try {
    if (!fs.existsSync(SETTINGS_PATH)) return {};
    return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'));
  } catch { return {}; }
}

// ── 核心计算函数 (从前端搬迁至此) ──────────────────────────────────────────
function computeEMA(data: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out = [data[0]];
  for (let i = 1; i < data.length; i++) out.push(data[i] * k + out[i - 1] * (1 - k));
  return out;
}

function computeRSI(data: number[], period = 14): number[] {
  const out: number[] = Array(period).fill(50);
  for (let i = period; i < data.length; i++) {
    let g = 0, l = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = data[j] - data[j - 1];
      d > 0 ? (g += d) : (l -= d);
    }
    out.push(100 - 100 / (1 + (l === 0 ? 999 : g / l)));
  }
  return out;
}

function computeMACD(data: number[]) {
  const dif = computeEMA(data, 12).map((v, i) => v - computeEMA(data, 26)[i]);
  const dea = computeEMA(dif, 9);
  return { dif, dea, hist: dif.map((v, i) => v - dea[i]) };
}

export async function GET(req: Request) {
  try {
    const settings = readSettings();
    if (!settings.botActive) {
      return NextResponse.json({ status: 'paused', message: '机器人已全局禁用' });
    }

    const symbol = 'BTCUSDT';
    const interval = settings.interval || '1h';

    // 1. 获取最新 K 线
    const binanceRes = await fetch(
      `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=200`,
      { next: { revalidate: 0 } } // 禁用缓存
    );
    if (!binanceRes.ok) throw new Error('无法连接 Binance API');
    const klines = await binanceRes.json();

    const ts: number[]     = klines.map((k: any[]) => Math.floor(k[0] / 1000));
    const closes: number[] = klines.map((k: any[]) => parseFloat(k[4]));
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

      // 这里的绝对路径确保内部调用成功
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
