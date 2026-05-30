import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
import fs from 'fs';
import path from 'path';

const SETTINGS_PATH = path.join(process.cwd(), 'config', 'settings.json');

function readSettings(): Record<string, any> {
  try {
    if (!fs.existsSync(SETTINGS_PATH)) return {};
    return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'));
  } catch { return {}; }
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
    if (!data.ok) console.error('[TG Daily Report Error]', data.description);
    else console.log('[TG Daily Report] Sent successfully');
  } catch (e) {
    console.error('[TG Daily Report Network Error]', e);
  }
}

export async function GET(req: Request) {
  try {
    const settings = readSettings();
    const { tgToken, tgChatId, botActive, interval, exchange } = settings;
    
    if (!tgToken || !tgChatId) {
      return NextResponse.json({ error: 'Telegram configuration missing' }, { status: 400 });
    }

    const protocol = process.env.NODE_ENV === 'production' ? 'https' : 'http';
    const host = req.headers.get('host') || 'localhost:3000';

    // 1. Fetch data from internal endpoints
    let balanceData: any = {};
    let positionData: any = {};
    let reportData: any = {};

    try {
      const balRes = await fetch(`${protocol}://${host}/api/balance`, { signal: AbortSignal.timeout(6000) });
      balanceData = await balRes.json();
    } catch (e: any) {
      console.error('[Daily Monitor] Failed to fetch balance:', e.message);
    }

    try {
      const posRes = await fetch(`${protocol}://${host}/api/positions`, { signal: AbortSignal.timeout(6000) });
      positionData = await posRes.json();
    } catch (e: any) {
      console.error('[Daily Monitor] Failed to fetch positions:', e.message);
    }

    try {
      const repRes = await fetch(`${protocol}://${host}/api/report`, { signal: AbortSignal.timeout(8000) });
      reportData = await repRes.json();
    } catch (e: any) {
      console.error('[Daily Monitor] Failed to fetch report:', e.message);
    }

    const totalEquity = balanceData.totalEquity ?? 0;
    const walletBalance = balanceData.totalWalletBalance ?? 0;
    const unrealisedPnl = balanceData.totalUnrealisedPnl ?? 0;

    const activePositions = positionData.activePositions ?? [];
    const closedPositions = positionData.closedPositions ?? [];

    let positionsText = '';
    if (activePositions.length === 0) {
      positionsText = '• 暂无持仓\n';
    } else {
      activePositions.forEach((pos: any) => {
        const sideEmoji = pos.side === 'Buy' ? '🟢 LONG' : '🔴 SHORT';
        const pnlSign = pos.unrealisedPnl >= 0 ? '+' : '';
        positionsText += `• ${pos.symbol} (${sideEmoji}): \`${pos.size}\` @ $${pos.avgPrice.toFixed(2)} (标记: $${pos.markPrice.toFixed(2)}) | 浮盈: \`${pnlSign}${pos.unrealisedPnl.toFixed(2)} USDT\`\n`;
      });
    }

    const now = Date.now();
    const oneDayAgo = now - 24 * 60 * 60 * 1000;
    const past24hTrades = closedPositions.filter((p: any) => p.updatedTime >= oneDayAgo);
    const past24hPnl = past24hTrades.reduce((s: number, p: any) => s + p.closedPnl, 0);
    const past24hWins = past24hTrades.filter((p: any) => p.closedPnl > 0).length;
    const past24hWinRate = past24hTrades.length > 0 ? ((past24hWins / past24hTrades.length) * 100).toFixed(1) : '0';

    const totalPnl30d = reportData.totalPnl ?? 0;
    const totalTrades30d = reportData.totalTrades ?? 0;
    const winRate30d = reportData.winRate ?? 0;
    const grade30d = reportData.gradeBreakdown ?? { A: 0, B: 0, C: 0, D: 0 };
    const verdict30d = reportData.verdictBreakdown ?? {};

    const formattedMessage = `📢 *TradingBot Daily Report*
日期: ${new Date().toLocaleString('zh-CN', { hour12: false })}

💰 *账户资金状况:*
• 账户净资产 (Equity): \`${totalEquity.toFixed(2)} USDT\`
• 钱包余额 (Wallet): \`${walletBalance.toFixed(2)} USDT\`
• 未实现盈亏 (Floating): \`${unrealisedPnl >= 0 ? '+' : ''}${unrealisedPnl.toFixed(2)} USDT\`

📈 *当前活跃仓位:*
${positionsText}
📅 *过去 24 小时交易概要:*
• 平仓收益 (24h PnL): \`${past24hPnl >= 0 ? '+' : ''}${past24hPnl.toFixed(2)} USDT\`
• 交易笔数: \`${past24hTrades.length}\` 笔
• 24h 胜率: \`${past24hWinRate}%\`

📋 *过去 30 天表现概要:*
• 累计已实现盈亏 (PnL): \`${totalPnl30d >= 0 ? '+' : ''}${totalPnl30d.toFixed(2)} USDT\`
• 交易笔数: \`${totalTrades30d}\` 笔
• 胜率: \`${winRate30d}%\`
• 评级统计: A: \`${grade30d.A}\` | B: \`${grade30d.B}\` | C: \`${grade30d.C}\` | D: \`${grade30d.D}\`
• 交易评判:
  - 优质交易 (规范且盈利): \`${verdict30d['优质交易'] ?? 0}\`
  - 超额盈利 (违规但盈利): \`${verdict30d['超额盈利'] ?? 0}\`
  - 策略性亏损 (规范但亏损): \`${verdict30d['策略性亏损'] ?? 0}\`
  - 错误亏损 (违规且亏损): \`${verdict30d['错误亏损'] ?? 0}\`

🛡️ *系统状态:*
• 机器人开关: ${botActive ? '✅ 启用 (ACTIVE)' : '⏸ 暂停 (PAUSED)'}
• 监控周期: \`${interval}\`
• 交易所: \`${exchange ? exchange.toUpperCase() : 'UNKNOWN'}\`
`;

    // Send to Telegram
    await sendTelegram(tgToken, tgChatId, formattedMessage);

    return NextResponse.json({ success: true, message: 'Daily monitor report sent successfully' });
  } catch (err: any) {
    console.error('[Daily Monitor Cron Error]', err.message);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
