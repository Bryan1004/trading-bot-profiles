/**
 * Local Development Mock Data
 * ============================
 * Activated when request comes from 192.168.130.100 (local dev machine).
 * Returns static mock data so you can work on UI without real API data.
 * Completely independent from DEMO_MODE / LIVE / DEMO.
 */

const LOCAL_DEV_IP = '192.168.130.100';

export function isLocalDevReq(req: Request): boolean {
  const forwarded = req.headers.get('x-forwarded-for') || '';
  if (forwarded.includes(LOCAL_DEV_IP)) return true;
  const realIp = req.headers.get('x-real-ip') || '';
  if (realIp === LOCAL_DEV_IP) return true;
  return false;
}

// ========================================================================
// Static Mock Data
// ========================================================================

const NOW = Date.now();
const DAY = 86400000;

// ── Balance ──────────────────────────────────────────────────────────
export const mockBalance = {
  exchange: 'bybit',
  environment: 'LIVE',
  isDemo: false,
  totalEquity: 8978.57,
  totalWalletBalance: 9978.57,
  totalUnrealisedPnl: -10.00,
  coins: [
    { coin: 'USDT', equity: 8978.57, walletBalance: 9978.57, usdValue: 8978.57 },
  ],
};

// ── Active Positions ─────────────────────────────────────────────────
export const mockActivePositions = [
  {
    symbol: 'BTCUSDT',
    side: 'Sell',
    size: 0.063,
    avgPrice: 61509.46,
    markPrice: 59855.90,
    unrealisedPnl: 104.17,
    leverage: 10,
    createdTime: NOW - 2 * DAY,
  },
  {
    symbol: 'ETHUSDT',
    side: 'Sell',
    size: 1.50,
    avgPrice: 1654.11,
    markPrice: 1554.74,
    unrealisedPnl: 149.06,
    leverage: 10,
    createdTime: NOW - 3 * DAY,
  },
];

// ── Closed PnL ───────────────────────────────────────────────────────
export const mockClosedPositions = [
  { orderId: 'mock-0001', symbol: 'BTCUSDT', side: 'Sell', qty: 0.219, orderPrice: 69227, orderType: 'Market', closeReason: '止损 / 反手(亏)', closedPnl: -245.17, avgEntryPrice: 68183, avgExitPrice: 69227, createdTime: NOW - 28 * DAY },
  { orderId: 'mock-0002', symbol: 'BTCUSDT', side: 'Sell', qty: 0.684, orderPrice: 71438, orderType: 'Market', closeReason: '止损 / 反手(亏)', closedPnl: -369.80, avgEntryPrice: 72058, avgExitPrice: 71438, createdTime: NOW - 26 * DAY },
  { orderId: 'mock-0003', symbol: 'BTCUSDT', side: 'Buy',  qty: 0.065, orderPrice: 72600, orderType: 'Market', closeReason: '止损 / 反手(亏)', closedPnl: -187.86, avgEntryPrice: 71130, avgExitPrice: 72600, createdTime: NOW - 24 * DAY },
  { orderId: 'mock-0004', symbol: 'BTCUSDT', side: 'Sell', qty: 0.300, orderPrice: 73439, orderType: 'Market', closeReason: '止损 / 反手(亏)', closedPnl: -213.24, avgEntryPrice: 74593, avgExitPrice: 73439, createdTime: NOW - 21 * DAY },
  { orderId: 'mock-0005', symbol: 'BTCUSDT', side: 'Sell', qty: 0.028, orderPrice: 76880, orderType: 'Limit',  closeReason: '部分止盈',      closedPnl: 203.18, avgEntryPrice: 75344, avgExitPrice: 76880, createdTime: NOW - 20 * DAY },
  { orderId: 'mock-0006', symbol: 'BTCUSDT', side: 'Sell', qty: 0.029, orderPrice: 76200, orderType: 'Market', closeReason: '移动止损 / 反手(盈)', closedPnl: 130.16, avgEntryPrice: 75344, avgExitPrice: 76200, createdTime: NOW - 19 * DAY },
  { orderId: 'mock-0007', symbol: 'BTCUSDT', side: 'Sell', qty: 0.168, orderPrice: 74978, orderType: 'Market', closeReason: '止损 / 反手(亏)', closedPnl: -130.22, avgEntryPrice: 76241, avgExitPrice: 74978, createdTime: NOW - 16 * DAY },
  { orderId: 'mock-0008', symbol: 'BTCUSDT', side: 'Sell', qty: 0.027, orderPrice: 77908, orderType: 'Limit',  closeReason: '部分止盈',      closedPnl: 204.41, avgEntryPrice: 76601, avgExitPrice: 77908, createdTime: NOW - 15 * DAY },
  { orderId: 'mock-0009', symbol: 'BTCUSDT', side: 'Sell', qty: 0.054, orderPrice: 78650, orderType: 'Market', closeReason: '移动止损 / 反手(盈)', closedPnl: 130.16, avgEntryPrice: 76601, avgExitPrice: 78650, createdTime: NOW - 14 * DAY },
  { orderId: 'mock-0010', symbol: 'BTCUSDT', side: 'Sell', qty: 0.108, orderPrice: 76934, orderType: 'Market', closeReason: '止损 / 反手(亏)', closedPnl: -130.22, avgEntryPrice: 78280, avgExitPrice: 76934, createdTime: NOW - 13 * DAY },
  { orderId: 'mock-0011', symbol: 'BTCUSDT', side: 'Buy',  qty: 0.077, orderPrice: 77457, orderType: 'Market', closeReason: '移动止损 / 反手(盈)', closedPnl: 494.87, avgEntryPrice: 78700, avgExitPrice: 77457, createdTime: NOW - 6 * DAY },
  { orderId: 'mock-0012', symbol: 'ETHUSDT', side: 'Buy',  qty: 1.28,  orderPrice: 1546.86, orderType: 'Market', closeReason: '移动止损 / 反手(盈)', closedPnl: 137.28, avgEntryPrice: 1654.11, avgExitPrice: 1546.86, createdTime: NOW - 2 * DAY },
  { orderId: 'mock-0013', symbol: 'ETHUSDT', side: 'Buy',  qty: 1.28,  orderPrice: 1621.00, orderType: 'Limit',  closeReason: '部分止盈',      closedPnl: 204.41, avgEntryPrice: 1654.11, avgExitPrice: 1621.00, createdTime: NOW - 1.5 * DAY },
  { orderId: 'mock-0014', symbol: 'SOLUSDT', side: 'Buy',  qty: 30.5,  orderPrice: 68.43,   orderType: 'Market', closeReason: '移动止损 / 反手(盈)', closedPnl: 29.89,  avgEntryPrice: 69.41,  avgExitPrice: 68.43,   createdTime: NOW - 2 * DAY },
  { orderId: 'mock-0015', symbol: 'XRPUSDT', side: 'Sell', qty: 1779.7, orderPrice: 1.19,    orderType: 'Market', closeReason: '止损 / 反手(亏)', closedPnl: -40.37,  avgEntryPrice: 1.2113, avgExitPrice: 1.19,    createdTime: NOW - 20 * DAY },
].sort((a, b) => b.createdTime - a.createdTime);

// ── Position Events (JSONL format) ──────────────────────────────────
export const mockPositionEvents = [
  { eventType: 'entry', symbol: 'ETHUSDT', side: 'LONG',  price: 1654.11, qty: 1.28,  leverage: 10, interval: '4h', environment: '[MOCK]', orderId: 'entry-mock-001', timestamp: new Date(NOW - 3 * DAY).toISOString(), score: 88, grade: 'B', slPrice: 1621.03, tpPrice: 1687.19 },
  { eventType: 'entry', symbol: 'BTCUSDT', side: 'LONG',  price: 78700,   qty: 0.252, leverage: 10, interval: '4h', environment: '[MOCK]', orderId: 'entry-mock-002', timestamp: new Date(NOW - 6 * DAY).toISOString(), score: 92, grade: 'A', slPrice: 77126,  tpPrice: 80274 },
  { eventType: 'exit',  symbol: 'ETHUSDT', side: 'LONG',  pnl: 137.28,  pnlPct: 6.48,  qty: 1.28,  entryPrice: 1654.11, exitPrice: 1546.86, exitReason: '移动止盈 / 反手', environment: '[MOCK]', orderId: 'mock-0012', createdTime: NOW - 2 * DAY, timestamp: new Date(NOW - 2 * DAY).toISOString() },
  { eventType: 'exit',  symbol: 'ETHUSDT', side: 'LONG',  pnl: 42.33,   pnlPct: 2.00,  qty: 0.64,  entryPrice: 1654.11, exitPrice: 1621.00, exitReason: '部分止盈', environment: '[MOCK]', orderId: 'mock-0013', createdTime: NOW - 1.5 * DAY, timestamp: new Date(NOW - 1.5 * DAY).toISOString() },
  { eventType: 'exit',  symbol: 'BTCUSDT', side: 'LONG',  pnl: 494.87,  pnlPct: 2.50,  qty: 0.077, entryPrice: 78700,   exitPrice: 77457,   exitReason: '移动止盈 / 反手', environment: '[MOCK]', orderId: 'mock-0011', createdTime: NOW - 6 * DAY, timestamp: new Date(NOW - 6 * DAY).toISOString() },
  { eventType: 'exit',  symbol: 'BTCUSDT', side: 'LONG',  pnl: -245.17, pnlPct: -1.53, qty: 0.219, entryPrice: 68183,  exitPrice: 69227,   exitReason: '止损 / 反手(亏)', environment: '[MOCK]', orderId: 'mock-0001', createdTime: NOW - 28 * DAY, timestamp: new Date(NOW - 28 * DAY).toISOString() },
];

// ── Signal Overview ─────────────────────────────────────────────────
export const mockSignalOverview = {
  symbols: [
    { symbol: 'BTCUSDT', price: 59855.90, ema20: 61246.79, ema55: 62636.97, rsi: 34.43, adx: 28, deviationPct: -2.27, signal: 'SHORT', signalReason: '价格低于EMA20 2.27%', bullTrend: false, bearTrend: true, macdGolden: false, macdDeath: true, safeDeviation: false, rsiSafe: false, lastUpdated: new Date().toISOString() },
    { symbol: 'ETHUSDT', price: 1554.74, ema20: 1623.42, ema55: 1673.18, rsi: 31.73, adx: 25, deviationPct: -4.23, signal: 'SHORT', signalReason: '价格低于EMA20 4.23%', bullTrend: false, bearTrend: true, macdGolden: false, macdDeath: true, safeDeviation: false, rsiSafe: false, lastUpdated: new Date().toISOString() },
    { symbol: 'SOLUSDT', price: 68.50,   ema20: 71.20,   ema55: 73.50,   rsi: 38.12, adx: 22, deviationPct: -3.79, signal: 'SHORT', signalReason: '价格低于EMA20 3.79%', bullTrend: false, bearTrend: true, macdGolden: false, macdDeath: true, safeDeviation: false, rsiSafe: true,  lastUpdated: new Date().toISOString() },
    { symbol: 'XRPUSDT', price: 1.15,    ema20: 1.18,    ema55: 1.22,    rsi: 42.56, adx: 19, deviationPct: -2.54, signal: 'NONE',  signalReason: 'ADX < 20，趋势不明确', bullTrend: false, bearTrend: false, macdGolden: false, macdDeath: false, safeDeviation: false, rsiSafe: true,  lastUpdated: new Date().toISOString() },
  ],
  interval: '4h',
  exchange: 'bybit',
};

// ── Circuit Breaker ─────────────────────────────────────────────────
export const mockCircuitBreaker = {
  enabled: true,
  status: 'normal',
  triggeredReason: '',
  peakEquity: 9036.67,
  currentEquity: 8978.57,
  drawdownPct: 0.64,
  drawdownTriggered: false,
  maxDrawdownPct: 15,
  drawdownBufferPct: 14.5,
  drawdownBufferTriggered: false,
  drawdownBufferRemaining: 14.21,
  hasPositions: true,
  consecutiveLossDays: 1,
  consecutiveLossTriggered: false,
  maxConsecutiveLossDays: 3,
  todayPnL: 0,
  dailyLossPct: 0,
  dailyLossTriggered: false,
  maxDailyLossPct: 5,
  currentLeverage: 0.42,
  leverageTriggered: false,
  maxLeverage: 3,
  monthPnL: -155.34,
  monthLossTriggered: false,
  maxMonthLossPct: 5,
};

// ── Trade Executions ────────────────────────────────────────────────
export const mockExecutions = [
  { execId: 'exec-entry-001', symbol: 'ETHUSDT', side: 'Sell', orderId: 'entry-mock-001', execPrice: '1654.11', execQty: '1.28', execTime: String(NOW - 3 * DAY), execType: 'Trade' },
  { execId: 'exec-exit-0012',  symbol: 'ETHUSDT', side: 'Buy',  orderId: 'mock-0012',     execPrice: '1546.86', execQty: '1.28', execTime: String(NOW - 2 * DAY), execType: 'Trade' },
  { execId: 'exec-entry-002', symbol: 'BTCUSDT', side: 'Sell', orderId: 'entry-mock-002', execPrice: '78700',   execQty: '0.252', execTime: String(NOW - 6 * DAY), execType: 'Trade' },
  { execId: 'exec-exit-0011',  symbol: 'BTCUSDT', side: 'Buy',  orderId: 'mock-0011',     execPrice: '77457',   execQty: '0.077', execTime: String(NOW - 6 * DAY), execType: 'Trade' },
].sort((a, b) => parseInt(b.execTime) - parseInt(a.execTime));

// ── K-Lines (static representative set for 4h BTC) ──────────────────
export function getMockKlines(symbol: string, interval: string, limit: number) {
  const basePrices: Record<string, number> = {
    BTCUSDT: 59855.90,
    ETHUSDT: 1554.74,
    SOLUSDT: 68.50,
    XRPUSDT: 1.15,
  };
  const intervalMs = interval === '4h' ? 4 * 3600 * 1000
    : interval === '1h' ? 3600 * 1000
    : interval === '15m' ? 15 * 60 * 1000
    : 4 * 3600 * 1000;
  const base = basePrices[symbol] || 100;
  const candles: number[][] = [];
  for (let i = limit; i >= 0; i--) {
    const t = NOW - (limit - i) * intervalMs;
    const o = base + Math.sin(i * 0.3) * base * 0.03;
    const c = o + Math.sin(i * 0.3 + 0.5) * base * 0.02;
    const h = Math.max(o, c) * 1.005;
    const l = Math.min(o, c) * 0.995;
    candles.push([t, Math.round(o * 100) / 100, Math.round(h * 100) / 100, Math.round(l * 100) / 100, Math.round(c * 100) / 100, Math.random() * 100 + 50]);
  }
  return candles;
}

// ── Settings ────────────────────────────────────────────────────────
export const mockSettings = {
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
  mockMode: true,
};
