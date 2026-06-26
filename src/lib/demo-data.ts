/**
 * Demo Mode Data Generator
 * 
 * Activated when: process.env.DEMO_MODE === 'true'
 * Set this in .env.local on your local machine (192.168.130.100)
 * 
 * Provides realistic mock data for all trading pages so you can
 * work on UI changes without needing Bybit API access.
 */

// ============== Config ==============
const INITIAL_CAPITAL = 10000;
const CURRENT_EQUITY = 10304.72;
const DAYS_OF_HISTORY = 30;

// ============== Symbols ==============
const SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT'];

// ============== Equity Generator ==============
function generateEquityHistory() {
  const now = Date.now();
  const points: { timestamp: number; equity: number }[] = [];
  let equity = INITIAL_CAPITAL;
  
  // Generate 1 point every 30 minutes for DAYS_OF_HISTORY days
  const interval = 30 * 60 * 1000;
  const start = now - DAYS_OF_HISTORY * 24 * 3600 * 1000;
  
  // Pre-defined "trade events" to create realistic curve
  const tradeEvents: { day: number; pnl: number }[] = [
    { day: 2, pnl: -245.17 },   // big loss
    { day: 5, pnl: +187.86 },   // recovery
    { day: 8, pnl: -369.80 },   // another big loss
    { day: 10, pnl: +203.18 },  // nice win
    { day: 13, pnl: -213.24 },  // loss
    { day: 15, pnl: +204.41 },  // win
    { day: 17, pnl: +130.16 },  // win
    { day: 20, pnl: -130.22 },  // loss
    { day: 23, pnl: +494.87 },  // big win
  ];
  
  const randomWalk = (base: number, amplitude: number) => {
    return base + (Math.random() - 0.5) * amplitude;
  };
  
  for (let t = start; t <= now; t += interval) {
    const dayOffset = (t - start) / (24 * 3600 * 1000);
    
    // Apply trade events
    for (const evt of tradeEvents) {
      if (Math.abs(dayOffset - evt.day) < 0.02) {
        equity += evt.pnl;
        break;
      }
    }
    
    // Small random walk between events
    equity = randomWalk(equity, 5);
    points.push({ timestamp: t, equity: Math.round(equity * 100) / 100 });
  }
  
  // Ensure final equity matches
  const last = points[points.length - 1];
  last.equity = CURRENT_EQUITY;
  
  return points;
}

// ============== Closed PnL Generator ==============
interface ClosedPnlRecord {
  orderId: string;
  symbol: string;
  side: 'Buy' | 'Sell';
  qty: number;
  orderPrice: number;
  orderType: string;
  closeReason: string;
  closedPnl: number;
  avgEntryPrice: number;
  avgExitPrice: number;
  createdTime: number;
  updatedTime: number;
}

function generateClosedPnl(): ClosedPnlRecord[] {
  const now = Date.now();
  const records: ClosedPnlRecord[] = [];
  
  const tradeTemplates = [
    // BTCUSDT
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.219, entry: 68183, exit: 69227, reason: '止损 / 反手(亏)', day: 28, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.684, entry: 72058, exit: 71438, reason: '止损 / 反手(亏)', day: 26, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Buy'  as const, qty: 0.065, entry: 71130, exit: 72600, reason: '止损 / 反手(亏)', day: 24, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.060, entry: 75261, exit: 73795, reason: '止损 / 反手(亏)', day: 23, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.122, entry: 73883, exit: 73717, reason: '止损 / 反手(亏)', day: 22.5, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Buy'  as const, qty: 0.061, entry: 73717, exit: 74069, reason: '止损 / 反手(亏)', day: 22.2, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.060, entry: 74069, exit: 73872, reason: '止损 / 反手(亏)', day: 22, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Buy'  as const, qty: 0.060, entry: 73872, exit: 74108, reason: '止损 / 反手(亏)', day: 21.8, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.300, entry: 74593, exit: 73439, reason: '止损 / 反手(亏)', day: 21, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.028, entry: 75344, exit: 76880, reason: '部分止盈', day: 20, type: 'Limit' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.029, entry: 75344, exit: 76200, reason: '移动止盈 / 反手(盈)', day: 19.5, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.056, entry: 76650, exit: 75162, reason: '止损 / 反手(亏)', day: 18, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.168, entry: 76241, exit: 74978, reason: '止损 / 反手(亏)', day: 16, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.027, entry: 76601, exit: 77908, reason: '部分止盈', day: 15, type: 'Limit' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.054, entry: 76601, exit: 78650, reason: '移动止盈 / 反手(盈)', day: 14.5, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.027, entry: 76601, exit: 78443, reason: '部分止盈', day: 14, type: 'Limit' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.108, entry: 78280, exit: 76934, reason: '止损 / 反手(亏)', day: 13, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.053, entry: 78263, exit: 76724, reason: '止损 / 反手(亏)', day: 12, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.050, entry: 81653, exit: 80888, reason: '止损 / 反手(亏)', day: 11, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.025, entry: 80706, exit: 82360, reason: '部分止盈', day: 10, type: 'Limit' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.026, entry: 80706, exit: 81639, reason: '移动止盈 / 反手(盈)', day: 9.5, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.153, entry: 81626, exit: 80323, reason: '止损 / 反手(亏)', day: 8, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.050, entry: 80456, exit: 78849, reason: '止损 / 反手(亏)', day: 7.5, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Sell' as const, qty: 0.050, entry: 79316, exit: 79134, reason: '止损 / 反手(亏)', day: 7, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Buy'  as const, qty: 0.077, entry: 78700, exit: 77457, reason: '移动止盈 / 反手(盈)', day: 6.5, type: 'Market' },
    { sym: 'BTCUSDT', side: 'Buy'  as const, qty: 0.025, entry: 78700, exit: 77147, reason: '部分止盈', day: 6.2, type: 'Limit' },
    { sym: 'BTCUSDT', side: 'Buy'  as const, qty: 0.025, entry: 78700, exit: 76688, reason: '部分止盈', day: 6, type: 'Limit' },
    { sym: 'BTCUSDT', side: 'Buy'  as const, qty: 0.025, entry: 78700, exit: 77544, reason: '部分止盈', day: 5.8, type: 'Limit' },
    { sym: 'BTCUSDT', side: 'Buy'  as const, qty: 0.026, entry: 76957, exit: 75327, reason: '部分止盈', day: 5, type: 'Limit' },
    { sym: 'BTCUSDT', side: 'Buy'  as const, qty: 0.026, entry: 76957, exit: 75721, reason: '部分止盈', day: 4.5, type: 'Limit' },
    { sym: 'BTCUSDT', side: 'Buy'  as const, qty: 0.026, entry: 76957, exit: 75154, reason: '部分止盈', day: 4, type: 'Limit' },
    { sym: 'BTCUSDT', side: 'Buy'  as const, qty: 0.081, entry: 76957, exit: 74988, reason: '移动止盈 / 反手(盈)', day: 3.5, type: 'Market' },
    
    // ETHUSDT
    { sym: 'ETHUSDT', side: 'Buy'  as const, qty: 1.28, entry: 1654.11, exit: 1546.86, reason: '移动止盈 / 反手(盈)', day: 2, type: 'Market' },
    { sym: 'ETHUSDT', side: 'Buy'  as const, qty: 1.28, entry: 1654.11, exit: 1621.00, reason: '部分止盈', day: 1.5, type: 'Limit' },
    { sym: 'ETHUSDT', side: 'Buy'  as const, qty: 1.05, entry: 2017.71, exit: 1995.12, reason: '移动止盈 / 反手(盈)', day: 25, type: 'Market' },
    { sym: 'ETHUSDT', side: 'Buy'  as const, qty: 1.05, entry: 2017.71, exit: 1977.90, reason: '部分止盈', day: 24.5, type: 'Limit' },
    
    // SOLUSDT
    { sym: 'SOLUSDT', side: 'Buy'  as const, qty: 30.5, entry: 69.41, exit: 68.43, reason: '移动止盈 / 反手(盈)', day: 2.2, type: 'Market' },
    { sym: 'SOLUSDT', side: 'Buy'  as const, qty: 30.5, entry: 69.41, exit: 68.00, reason: '部分止盈', day: 1.7, type: 'Limit' },
    { sym: 'SOLUSDT', side: 'Buy'  as const, qty: 25.8, entry: 82.25, exit: 81.11, reason: '移动止盈 / 反手(盈)', day: 25, type: 'Market' },
    { sym: 'SOLUSDT', side: 'Buy'  as const, qty: 25.8, entry: 82.25, exit: 80.60, reason: '部分止盈', day: 24.5, type: 'Limit' },
    
    // XRPUSDT
    { sym: 'XRPUSDT', side: 'Sell' as const, qty: 1779.7, entry: 1.2113, exit: 1.19, reason: '止损 / 反手(亏)', day: 20, type: 'Market' },
    { sym: 'XRPUSDT', side: 'Sell' as const, qty: 1779.7, entry: 1.2113, exit: 1.20, reason: '部分止盈', day: 19, type: 'Limit' },
  ];
  
  let id = 0;
  for (const t of tradeTemplates) {
    const pnl = t.side === 'Buy'
      ? (t.exit - t.entry) * t.qty  // closing short (Buy = close short): exit > entry = loss
      : (t.entry - t.exit) * t.qty; // closing long (Sell = close long): entry < exit = loss
    
    const createdTime = now - Math.floor(t.day * 24 * 3600 * 1000);
    const updatedTime = createdTime + Math.floor(Math.random() * 6 * 3600 * 1000);
    
    id++;
    records.push({
      orderId: `demo-${String(id).padStart(4, '0')}-${t.sym}`,
      symbol: t.sym,
      side: t.side,
      qty: t.qty,
      orderPrice: t.exit,
      orderType: t.type,
      closeReason: t.reason,
      closedPnl: Math.round(pnl * 10000) / 10000,
      avgEntryPrice: t.entry,
      avgExitPrice: t.exit,
      createdTime,
      updatedTime,
    });
  }
  
  // Sort by createdTime desc (newest first)
  records.sort((a, b) => b.createdTime - a.createdTime);
  
  return records;
}

// ============== Active Positions ==============
function generateActivePositions() {
  const now = Date.now();
  return [
    {
      symbol: 'BTCUSDT',
      side: 'Sell',
      size: 0.063,
      avgPrice: 61509.46,
      markPrice: 59855.90,
      unrealisedPnl: 104.17,
      leverage: 10,
      createdTime: now - 2 * 24 * 3600 * 1000,
    },
  ];
}

// ============== Trade Executions ==============
function generateExecutions(symbol?: string) {
  const closedPnl = generateClosedPnl();
  const executions: any[] = [];
  
  for (const cp of closedPnl) {
    if (symbol && cp.symbol !== symbol) continue;
    
    // Entry execution
    executions.push({
      execId: `entry-${cp.orderId}`,
      symbol: cp.symbol,
      side: cp.side === 'Buy' ? 'Sell' : 'Buy', // entry is opposite of close
      orderId: cp.orderId,
      execPrice: cp.avgEntryPrice.toString(),
      execQty: cp.qty.toString(),
      execTime: cp.createdTime.toString(),
      execType: 'Trade',
    });
    
    // Exit execution
    executions.push({
      execId: `exit-${cp.orderId}`,
      symbol: cp.symbol,
      side: cp.side,
      orderId: cp.orderId,
      execPrice: cp.avgExitPrice.toString(),
      execQty: cp.qty.toString(),
      execTime: cp.updatedTime.toString(),
      execType: 'Trade',
    });
  }
  
  return executions.sort((a, b) => parseInt(b.execTime) - parseInt(a.execTime));
}

// ============== Signal Overview ==============
function generateSignalOverview() {
  const now = Date.now();
  const signals: any[] = [];
  
  const symbolConfigs = [
    { sym: 'BTCUSDT', price: 59855.90, ema20: 61246.79, ema55: 62636.97, rsi: 34.43, macdHist: -135.59, adx: 28 },
    { sym: 'ETHUSDT', price: 1554.74, ema20: 1623.42, ema55: 1673.18, rsi: 31.73, macdHist: -12.45, adx: 25 },
    { sym: 'SOLUSDT', price: 68.50,   ema20: 71.20,   ema55: 73.50,   rsi: 38.12, macdHist: -1.23,  adx: 22 },
    { sym: 'XRPUSDT', price: 1.15,    ema20: 1.18,    ema55: 1.22,    rsi: 42.56, macdHist: -0.02,  adx: 19 },
  ];
  
  for (const c of symbolConfigs) {
    const deviation = Math.round((c.price - c.ema20) / c.ema20 * 10000) / 100;
    const signal = deviation < -1.5 ? 'oversold' : deviation > 1.5 ? 'overbought' : 'neutral';
    const blocked = Math.abs(deviation) > 2.15;
    
    signals.push({
      symbol: c.sym,
      price: c.price,
      ema20: c.ema20,
      ema55: c.ema55,
      rsi14: c.rsi,
      macdHistogram: c.macdHist,
      adx: c.adx,
      deviation,
      signal,
      blocked,
      emaAlignment: c.ema20 < c.ema55 ? 'bearish' : 'bullish',
      lastCandleTime: now - 4 * 3600 * 1000,
      status: blocked ? 'blocked' : signal !== 'neutral' ? 'signal' : 'searching',
    });
  }
  
  return signals;
}

// ============== Settings ==============
function generateDemoSettings() {
  return {
    exchange: 'bybit',
    interval: '4h',
    riskPct: 1,
    slPct: 2,
    tpPct: 2,
    tpQtyPct: 50,
    tsPct: 1,
    cooldownBars: 3,
    symbols: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT'],
    totalRiskCap: 3,
    drawdownBufferPct: 14.5,
    botActive: true,
    peakEquity: 9036.67,
    demoMode: true,
  };
}

// ============== Position Events (JSONL format) ==============
function generatePositionEvents() {
  const events: any[] = [];
  const closedPnl = generateClosedPnl();
  const now = Date.now();
  
  // Entry events (grouped by symbol + time proximity)
  const entryGroups = new Map<string, any[]>();
  for (const cp of closedPnl) {
    const key = `${cp.symbol}-${Math.floor(cp.createdTime / (3600 * 1000))}`;
    if (!entryGroups.has(key)) {
      entryGroups.set(key, []);
    }
    entryGroups.get(key)!.push(cp);
  }
  
  let entryId = 0;
  for (const [key, trades] of Array.from(entryGroups.entries())) {
    entryId++;
    const first = trades[0];
    const totalQty = trades.reduce((s, t) => s + t.qty, 0);
    
    events.push({
      eventType: 'entry',
      symbol: first.symbol,
      side: first.side === 'Buy' ? 'SHORT' : 'LONG',
      price: first.avgEntryPrice,
      qty: totalQty,
      leverage: 10,
      interval: '4h',
      orderId: `entry-demo-${String(entryId).padStart(4, '0')}`,
      timestamp: new Date(first.createdTime).toISOString(),
      isPyramiding: false,
      score: 85 + Math.floor(Math.random() * 15),
      grade: 'A',
      environment: '[DEMO]',
      candleTs: first.createdTime,
      slPrice: first.side === 'Buy' ? first.avgEntryPrice * 1.02 : first.avgEntryPrice * 0.98,
      tpPrice: first.side === 'Buy' ? first.avgEntryPrice * 0.98 : first.avgEntryPrice * 1.02,
      indicators: {
        ema20: first.avgEntryPrice * 0.99,
        ema55: first.avgEntryPrice * 0.97,
        rsi: 45,
        macdDif: first.avgEntryPrice * 0.01,
        macdDea: first.avgEntryPrice * 0.005,
        deviation: 1.5,
      },
    });
  }
  
  // Exit events
  for (const cp of closedPnl) {
    const jsonlSide = cp.side === 'Buy' ? 'SHORT' : 'LONG';
    const exitPct = jsonlSide === 'LONG'
      ? (cp.avgExitPrice - cp.avgEntryPrice) / cp.avgEntryPrice * 100
      : (cp.avgEntryPrice - cp.avgExitPrice) / cp.avgEntryPrice * 100;
    
    events.push({
      eventType: 'exit',
      symbol: cp.symbol,
      side: jsonlSide,
      pnl: cp.closedPnl,
      pnlPct: Math.round(exitPct * 100) / 100,
      qty: cp.qty,
      entryPrice: cp.avgEntryPrice,
      exitPrice: cp.avgExitPrice,
      exitReason: cp.closeReason,
      environment: '[DEMO]',
      orderId: cp.orderId,
      createdTime: cp.createdTime,
      timestamp: new Date(cp.updatedTime).toISOString(),
    });
  }
  
  // Sort by timestamp
  events.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  
  return events;
}

// ============== K-Line Data ==============
function generateKlines(symbol: string, interval: string, limit: number) {
  const now = Date.now();
  const intervalMs = interval === '4h' ? 4 * 3600 * 1000
    : interval === '1h' ? 3600 * 1000
    : interval === '15m' ? 15 * 60 * 1000
    : 4 * 3600 * 1000;
  
  const basePrices: Record<string, number> = {
    BTCUSDT: 59855.90,
    ETHUSDT: 1554.74,
    SOLUSDT: 68.50,
    XRPUSDT: 1.15,
  };
  
  let price = basePrices[symbol] || 100;
  const candles: number[][] = [];
  
  for (let i = limit; i >= 0; i--) {
    const open = price + (Math.random() - 0.5) * price * 0.02;
    const close = open + (Math.random() - 0.45) * price * 0.02; // slight bearish bias
    const high = Math.max(open, close) * (1 + Math.random() * 0.01);
    const low = Math.min(open, close) * (1 - Math.random() * 0.01);
    const volume = Math.random() * 100 + 50;
    
    candles.push([
      now - (limit - i) * intervalMs, // timestamp
      Math.round(open * 100) / 100,
      Math.round(high * 100) / 100,
      Math.round(low * 100) / 100,
      Math.round(close * 100) / 100,
      Math.round(volume * 100) / 100,
    ]);
    
    price = close;
  }
  
  return candles;
}

// ============== Circuit Breaker Status ==============
function generateCircuitBreaker() {
  return {
    drawdownBuffer: 14.5,
    hardBreaker: 15,
    currentDrawdown: 4.17,
    peakEquity: 9036.67,
    currentEquity: CURRENT_EQUITY,
    status: 'normal',
    rules: [
      { name: 'Drawdown Buffer (<14.5%)', value: 4.17, limit: 14.5, status: 'pass' },
      { name: 'Maximum Position Count', value: 1, limit: 4, status: 'pass' },
      { name: 'Total Risk Cap (<3%)', value: 1.0, limit: 3, status: 'pass' },
      { name: 'Consecutive No-Trade Days', value: 1, limit: 10, status: 'pass' },
      { name: 'Daily Loss Limit', value: 0, limit: 500, status: 'pass' },
    ],
  };
}

// ============== Export ==============
export const demoData = {
  equityHistory: generateEquityHistory(),
  closedPnl: generateClosedPnl(),
  activePositions: generateActivePositions(),
  executions: (symbol?: string) => generateExecutions(symbol),
  signalOverview: generateSignalOverview(),
  settings: generateDemoSettings(),
  positionEvents: generatePositionEvents(),
  klines: (symbol: string, interval: string, limit: number) => generateKlines(symbol, interval, limit),
  circuitBreaker: generateCircuitBreaker(),
};

/** Check if demo mode is enabled */
export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === 'true';
}
