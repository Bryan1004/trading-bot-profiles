/**
 * 测试脚本：生成入场/离场分析卡片并发送到 TG 群组
 * 运行方式：npx tsx scripts/test-tg-card.ts
 */
import { generateTradeCardImage, type EntryCardData, type ExitCardData } from '../src/lib/trade-card';
import fs from 'fs';
import path from 'path';

const SETTINGS_PATH = path.join(process.cwd(), 'config', 'settings.json');
const settings = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'));
const { tgToken, tgChatId } = settings;

async function sendPhoto(imageBuffer: Buffer, caption: string) {
  const formData = new FormData();
  formData.append('chat_id', tgChatId);
  formData.append('photo', new Blob([new Uint8Array(imageBuffer)], { type: 'image/png' }), 'trade-card.png');
  formData.append('caption', caption);

  const res = await fetch(`https://api.telegram.org/bot${tgToken}/sendPhoto`, {
    method: 'POST',
    body: formData,
  });
  const data = await res.json();
  if (!data.ok) {
    console.error('❌ TG Error:', data.description);
  } else {
    console.log('✅ Photo sent successfully!');
  }
  return data;
}

async function testEntryCard() {
  console.log('📸 Generating entry card...');
  
  const entryData: EntryCardData = {
    type: 'entry',
    symbol: 'BTCUSDT',
    interval: '4h',
    side: 'LONG',
    price: 81297.93,
    qty: 0.051,
    slPrice: 79671.97,
    tpPrice: 82923.9,
    isPyramiding: false,
    totalEquity: 8328.44,
    environment: '[DEMO]',
    ema20: 80795.0,
    ema55: 80014.0,
    rsi: 58.3,
    macdDif: 333.5153,
    macdDea: 192.5359,
    deviation: 0.62,
    grade: 'A',
    score: 100,
    conditions: [
      { label: 'EMA20 (80795.0) > EMA55 (80014.0)', met: true, weight: 30 },
      { label: 'MACD DIF (333.5153) > DEA (192.5359)', met: true, weight: 30 },
      { label: 'Deviation 0.62% <= 1.5%', met: true, weight: 20 },
      { label: 'RSI 58.3 < 65', met: true, weight: 20 },
    ],
  };

  const imageBuffer = await generateTradeCardImage(entryData);
  
  // 保存本地预览
  fs.writeFileSync('/tmp/entry-card.png', imageBuffer);
  console.log('💾 Saved to /tmp/entry-card.png');

  // 发送到 TG
  await sendPhoto(imageBuffer, '🚀 [DEMO] TradingBot 自动建仓成功!\n🟢 做多 | $81,297.93 | 0.051 BTCUSDT\n🎯 分批止盈: 0.025 @ $82,923.9 (2%)\n🛡️ 移动止损: 激活价 $82,923.9, 回撤 $813.0 (1%)');
}

async function testExitCard() {
  console.log('📸 Generating exit card...');
  
  const exitData: ExitCardData = {
    type: 'exit',
    symbol: 'BTCUSDT',
    interval: '4h',
    side: 'LONG',
    entryPrice: 81297.93,
    exitPrice: 80322.7,
    qty: 0.153,
    pnl: -213.24,
    pnlPct: -1.59,
    exitReason: '策略条件翻转（反手）',
    environment: '[DEMO]',
    entryEma20: 80795.0,
    entryEma55: 80014.0,
    entryRsi: 58.3,
    entryMacdDif: 333.5153,
    entryMacdDea: 192.5359,
    exitEma20: 80990.8,
    exitEma55: 80567.1,
    exitRsi: 50.8,
    exitMacdDif: 187.1630,
    exitMacdDea: 247.6387,
    grade: 'A',
    score: 100,
    verdict: '策略性亏损',
    verdictReason: '入场规范但市场不配合，属于策略的正常风险，无需过度纠结。',
  };

  const imageBuffer = await generateTradeCardImage(exitData);
  
  // 保存本地预览
  fs.writeFileSync('/tmp/exit-card.png', imageBuffer);
  console.log('💾 Saved to /tmp/exit-card.png');

  // 发送到 TG
  await sendPhoto(imageBuffer, '🔄 趋势反转！已平掉做多仓位\n❌ -213.24 USDT (-1.59%)');
}

async function main() {
  if (!tgToken || !tgChatId) {
    console.error('❌ tgToken or tgChatId not configured in settings.json');
    process.exit(1);
  }

  console.log(`📤 Sending to TG chat: ${tgChatId}\n`);

  await testEntryCard();
  console.log('');
  await testExitCard();
  
  console.log('\n✅ Done!');
}

main().catch(console.error);
