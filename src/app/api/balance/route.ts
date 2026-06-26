import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { isLocalDevReq, mockBalance } from '@/lib/local-mock';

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
async function fetchBybitBalance(baseUrl: string, apiKey: string, apiSecret: string, accountType: string) {
  const params = { accountType };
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
      signal: AbortSignal.timeout(5000),
    }
  );
  return res.json();
}

// Bybit 错误码：API Key 无效类
const INVALID_KEY_CODES = new Set([10003, 10004, 33004]);

export async function GET(request: Request) {
  // ── Local Dev Mock ──
  if (isLocalDevReq(request)) {
    return NextResponse.json(mockBalance);
  }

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
    let json: any = null;
    let usedType = '';
    
    // 依次尝试 UNIFIED 和 CONTRACT 账户类型
    for (const type of ['UNIFIED', 'CONTRACT']) {
      try {
        const attempt = await fetchBybitBalance(url, apiKey, apiSecret, type);
        if (attempt.retCode === 0) {
          json = attempt;
          usedType = type;
          break; 
        }
        // 如果是 API Key 错误，直接跳过此环境
        if (INVALID_KEY_CODES.has(attempt.retCode)) {
          lastError = `${label}: ${attempt.retMsg}`;
          break;
        }
      } catch {
        lastError = `连接 ${label} 环境超时`;
      }
    }

    if (!json) continue;

    // ── 成功，解析数据 ──────────────────────────────────────────────────────
    const result  = json.result as Record<string, unknown>;
    const account = (result?.list as Record<string, unknown>[])?.[0];

    const totalEquity        = parseFloat((account?.totalEquity        as string) ?? '0');
    const totalWalletBalance = parseFloat((account?.totalWalletBalance as string) ?? '0');
    const totalUnrealisedPnl = parseFloat(
      (account?.totalUnrealisedPnl as string) || 
      (account?.totalPerpUPL as string) || 
      '0'
    );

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
