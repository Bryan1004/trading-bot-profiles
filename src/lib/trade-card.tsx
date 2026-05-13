/**
 * 交易分析卡片 - 用于生成 TG 通知图片
 * 使用 Next.js ImageResponse (Satori) 渲染为 PNG
 */
import React from 'react';
import { ImageResponse } from 'next/og';

export interface EntryCardData {
  type: 'entry';
  symbol: string;
  interval: string;
  side: 'LONG' | 'SHORT';
  price: number;
  qty: number;
  slPrice: number;
  tpPrice?: number;
  isPyramiding: boolean;
  totalEquity: number;
  environment: string;
  // 指标
  ema20: number;
  ema55: number;
  rsi: number;
  macdDif: number;
  macdDea: number;
  deviation: number;
  // 评分
  grade: string;
  score: number;
  conditions: { label: string; met: boolean; weight: number }[];
}

export interface ExitCardData {
  type: 'exit';
  symbol: string;
  interval: string;
  side: 'LONG' | 'SHORT';
  entryPrice: number;
  exitPrice: number;
  qty: number;
  pnl: number;
  pnlPct: number;
  exitReason: string;
  environment: string;
  // 入场指标
  entryEma20: number;
  entryEma55: number;
  entryRsi: number;
  entryMacdDif: number;
  entryMacdDea: number;
  // 离场指标
  exitEma20: number;
  exitEma55: number;
  exitRsi: number;
  exitMacdDif: number;
  exitMacdDea: number;
  // 评分
  grade: string;
  score: number;
  verdict?: string;
  verdictReason?: string;
}

type CardData = EntryCardData | ExitCardData;

function GradeTag({ grade, score }: { grade: string; score: number }) {
  const colors: Record<string, string> = { A: '#22c55e', B: '#3b82f6', C: '#f59e0b', D: '#ef4444' };
  const color = colors[grade] || '#888';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{ background: color, color: '#fff', padding: '4px 12px', borderRadius: 6, fontSize: 18, fontWeight: 700 }}>{grade}</div>
      <span style={{ color: '#aaa', fontSize: 14 }}>得分：{score}/100</span>
    </div>
  );
}

function IndicatorRow({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, padding: '8px 12px', background: '#1a1f2e', borderRadius: 6 }}>
      <span style={{ color: '#888', fontSize: 11 }}>{label}</span>
      <span style={{ color: '#e2e8f0', fontSize: 15, fontWeight: 600 }}>{value}</span>
    </div>
  );
}

function ConditionItem({ label, met, weight }: { label: string; met: boolean; weight: number }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#ccc' }}>
      <span style={{ color: met ? '#22c55e' : '#ef4444', fontSize: 14, fontWeight: 700 }}>{met ? 'V' : 'X'}</span>
      <span style={{ flex: 1 }}>{label}</span>
      <span style={{ color: '#888', fontSize: 11 }}>({weight})</span>
    </div>
  );
}

function renderEntryCard(data: EntryCardData) {
  const isLong = data.side === 'LONG';
  const sideColor = isLong ? '#22c55e' : '#ef4444';
  const sideText = isLong ? 'LONG' : 'SHORT';
  const actionText = data.isPyramiding ? 'Pyramid' : 'New Position';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: 600, padding: 24, background: '#0f1219', color: '#e2e8f0', fontFamily: 'sans-serif' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ color: sideColor, fontSize: 20, fontWeight: 700 }}>{sideText}</span>
          <span style={{ color: '#aaa', fontSize: 14 }}>{data.symbol} · {data.interval}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ background: '#1e293b', color: '#94a3b8', padding: '2px 8px', borderRadius: 4, fontSize: 11 }}>{data.environment}</span>
          <span style={{ color: '#94a3b8', fontSize: 12 }}>{actionText}</span>
        </div>
      </div>

      {/* Trade Info */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
        <IndicatorRow label="入场价" value={`$${data.price.toLocaleString()}`} />
        <IndicatorRow label="数量" value={`${data.qty} BTC`} />
        <IndicatorRow label="止损" value={`$${data.slPrice.toLocaleString()}`} />
        {data.tpPrice && <IndicatorRow label="止盈" value={`$${data.tpPrice.toLocaleString()}`} />}
      </div>

      {/* Grade */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, padding: '10px 14px', background: '#1a1f2e', borderRadius: 8 }}>
        <span style={{ color: '#94a3b8', fontSize: 13 }}>入场分析</span>
        <GradeTag grade={data.grade} score={data.score} />
      </div>

      {/* Indicators */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <IndicatorRow label="EMA20" value={data.ema20.toFixed(1)} />
        <IndicatorRow label="EMA55" value={data.ema55.toFixed(1)} />
        <IndicatorRow label="RSI" value={data.rsi.toFixed(1)} />
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <IndicatorRow label="MACD DIF" value={data.macdDif.toFixed(4)} />
        <IndicatorRow label="MACD DEA" value={data.macdDea.toFixed(4)} />
        <IndicatorRow label="偏离度" value={`${data.deviation.toFixed(2)}%`} />
      </div>

      {/* Conditions */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '12px 14px', background: '#1a1f2e', borderRadius: 8, marginBottom: 12 }}>
        {data.conditions.map((c, i) => (
          <ConditionItem key={i} label={c.label} met={c.met} weight={c.weight} />
        ))}
      </div>

      {/* Footer */}
      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b', fontSize: 11 }}>
        <span>💰 总资金: ${data.totalEquity.toFixed(2)}</span>
        <span>{new Date().toLocaleString('zh-CN', { hour12: false })}</span>
      </div>
    </div>
  );
}

function renderExitCard(data: ExitCardData) {
  const isLong = data.side === 'LONG';
  const sideColor = isLong ? '#22c55e' : '#ef4444';
  const sideText = isLong ? 'LONG' : 'SHORT';
  const pnlColor = data.pnl >= 0 ? '#22c55e' : '#ef4444';
  const pnlSign = data.pnl >= 0 ? '+' : '';

  const verdictColors: Record<string, string> = {
    '优质交易': '#22c55e', '策略性亏损': '#6366f1', '超额盈利': '#f59e0b', '错误亏损': '#ef4444'
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: 600, padding: 24, background: '#0f1219', color: '#e2e8f0', fontFamily: 'sans-serif' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ color: sideColor, fontSize: 18, fontWeight: 700 }}>{sideText}</span>
          <span style={{ color: '#aaa', fontSize: 14 }}>{data.symbol} · {data.interval}</span>
          <span style={{ background: '#1e293b', color: '#94a3b8', padding: '2px 8px', borderRadius: 4, fontSize: 11 }}>{data.environment}</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
          <span style={{ color: pnlColor, fontSize: 18, fontWeight: 700 }}>{pnlSign}{data.pnl.toFixed(2)} U</span>
          <span style={{ color: pnlColor, fontSize: 12 }}>{pnlSign}{data.pnlPct.toFixed(2)}%</span>
        </div>
      </div>

      {/* Price Info */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
        <IndicatorRow label="入场价" value={`$${data.entryPrice.toLocaleString()}`} />
        <IndicatorRow label="出场价" value={`$${data.exitPrice.toLocaleString()}`} />
        <IndicatorRow label="数量" value={`${data.qty} BTC`} />
      </div>

      {/* Exit Reason */}
      <div style={{ display: 'flex', padding: '8px 14px', background: '#1a1f2e', borderRadius: 8, marginBottom: 16 }}>
        <span style={{ color: '#94a3b8', fontSize: 13 }}>平仓原因：</span>
        <span style={{ color: '#e2e8f0', fontSize: 13, marginLeft: 8 }}>{data.exitReason}</span>
      </div>

      {/* Two-column indicators */}
      <div style={{ display: 'flex', gap: 16, marginBottom: 16 }}>
        {/* Entry indicators */}
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, gap: 6 }}>
          <span style={{ color: '#94a3b8', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>入场分析</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <IndicatorRow label="EMA20" value={data.entryEma20.toFixed(1)} />
            <IndicatorRow label="EMA55" value={data.entryEma55.toFixed(1)} />
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <IndicatorRow label="RSI" value={data.entryRsi.toFixed(1)} />
            <IndicatorRow label="DIF" value={data.entryMacdDif.toFixed(2)} />
          </div>
        </div>
        {/* Exit indicators */}
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, gap: 6 }}>
          <span style={{ color: '#94a3b8', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>离场分析</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <IndicatorRow label="EMA20" value={data.exitEma20.toFixed(1)} />
            <IndicatorRow label="EMA55" value={data.exitEma55.toFixed(1)} />
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <IndicatorRow label="RSI" value={data.exitRsi.toFixed(1)} />
            <IndicatorRow label="DIF" value={data.exitMacdDif.toFixed(2)} />
          </div>
        </div>
      </div>

      {/* Grade + Verdict */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', background: '#1a1f2e', borderRadius: 8, marginBottom: 8 }}>
        <GradeTag grade={data.grade} score={data.score} />
        {data.verdict && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ color: verdictColors[data.verdict] || '#888', fontSize: 14, fontWeight: 700 }}>{data.verdict}</span>
          </div>
        )}
      </div>

      {data.verdictReason && (
        <div style={{ color: '#94a3b8', fontSize: 11, padding: '6px 14px' }}>{data.verdictReason}</div>
      )}

      {/* Footer */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', color: '#64748b', fontSize: 11, marginTop: 8 }}>
        <span>{new Date().toLocaleString('zh-CN', { hour12: false })}</span>
      </div>
    </div>
  );
}

/**
 * 生成交易分析卡片图片 (PNG Buffer)
 */
export async function generateTradeCardImage(data: CardData): Promise<Buffer> {
  const innerElement = data.type === 'entry' ? renderEntryCard(data) : renderExitCard(data);

  // 用一个全尺寸的背景容器包裹，确保没有白边
  const element = (
    <div style={{ display: 'flex', width: '100%', height: '100%', background: '#0f1219' }}>
      {innerElement}
    </div>
  );

  const response = new ImageResponse(element, {
    width: 600,
    height: data.type === 'entry' ? 580 : 520,
  });

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}
