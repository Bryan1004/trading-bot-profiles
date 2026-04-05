import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const SETTINGS_PATH = path.join(process.cwd(), 'config', 'settings.json');

function readSettings(): Record<string, string> {
  try {
    if (!fs.existsSync(SETTINGS_PATH)) return {};
    return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'));
  } catch {
    return {};
  }
}

// ── Bybit V5 HMAC-SHA256 签名 ─────────────────────────────────────────────────
function bybitSign(apiKey: string, apiSecret: string, params: Record<string, string>) {
  const timestamp   = Date.now().toString();
  const recvWindow  = '5000';
  const queryString = new URLSearchParams(params).toString();
  const preHash     = `${timestamp}${apiKey}${recvWindow}${queryString}`;
  const signature   = crypto.createHmac('sha256', apiSecret).update(preHash).digest('hex');
  return { timestamp, recvWindow, signature, queryString };
}

// ── 向指定 Bybit 域请求余额 ───────────────────────────────────────────────────
async function fetchBybitBalance(baseUrl: string, apiKey: string, apiSecret: string) {
  const params = { accountType: 'UNIFIED' };
  const { timestamp, recvWindow, signature, queryString } = bybitSign(apiKey, apiSecret, params);

  const res = await fetch(
    `${baseUrl}/v5/account/wallet-balance?${queryString}`,
    {
      headers: {
        'X-BAPI-API-KEY':     apiKey,
        'X-BAPI-TIMESTAMP':   timestamp,
        'X-BAPI-RECV-WINDOW': recvWindow,
        'X-BAPI-SIGN':        signature,
      },
      // 5 秒超时
      signal: AbortSignal.timeout(5000),
    }
  );
  return res.json();
}

// Bybit 错误码：API Key 无效类
const INVALID_KEY_CODES = new Set([10003, 10004, 33004]);

export async function GET() {
  const settings  = readSettings();
  const apiKey    = settings.apiKey;
  const apiSecret = settings.apiSecret;

  if (!apiKey || !apiSecret || apiKey.includes('****') || apiSecret.includes('****')) {
    return NextResponse.json({ error: 'API Key 未配置，请前往设置页填写' }, { status: 400 });
  }

  // ── 依次尝试：正式 → Demo ─────────────────────────────────────────────────
  const endpoints: { url: string; label: string }[] = [
    { url: 'https://api.bybit.com',      label: 'LIVE'  },
    { url: 'https://api-demo.bybit.com', label: 'DEMO'  },
  ];

  let lastError = '';

  for (const { url, label } of endpoints) {
    let json: Record<string, unknown>;
    try {
      json = await fetchBybitBalance(url, apiKey, apiSecret);
    } catch {
      lastError = `连接 ${label} 环境超时`;
      continue; // 超时 → 试下一个
    }

    const retCode = json.retCode as number;

    // Key 无效 → 试下一个
    if (INVALID_KEY_CODES.has(retCode)) {
      lastError = `${label}: ${json.retMsg}`;
      continue;
    }

    // 其他 Bybit 错误（签名错误 / 权限不足 etc）→ 直接返回
    if (retCode !== 0) {
      return NextResponse.json(
        { error: `Bybit ${label}: ${json.retMsg} (code ${retCode})` },
        { status: 400 }
      );
    }

    // ── 成功，解析数据 ──────────────────────────────────────────────────────
    const result  = json.result as Record<string, unknown>;
    const account = (result?.list as Record<string, unknown>[])?.[0];

    const totalEquity        = parseFloat((account?.totalEquity        as string) ?? '0');
    const totalWalletBalance = parseFloat((account?.totalWalletBalance as string) ?? '0');
    const totalUnrealisedPnl = parseFloat((account?.totalPerpUPL       as string) ?? '0');

    const coins = ((account?.coin as Record<string, string>[]) ?? [])
      .map(c => ({
        coin:          c.coin,
        equity:        parseFloat(c.equity        ?? '0'),
        walletBalance: parseFloat(c.walletBalance ?? '0'),
        usdValue:      parseFloat(c.usdValue      ?? '0'),
      }))
      .filter(c => c.usdValue > 0.01)
      .sort((a, b) => b.usdValue - a.usdValue);

    return NextResponse.json({
      exchange: `bybit`,
      environment: label,          // 'LIVE' | 'DEMO'
      isDemo: label === 'DEMO',
      totalEquity,
      totalWalletBalance,
      totalUnrealisedPnl,
      coins,
    });
  }

  // 两个都失败
  return NextResponse.json(
    { error: lastError || 'LIVE 和 DEMO 环境均无法验证此 API Key' },
    { status: 400 }
  );
}
