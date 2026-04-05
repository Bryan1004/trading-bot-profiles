'use client';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;
import { useEffect, useRef } from 'react';

export interface CandlePoint { time: number; open: number; high: number; low: number; close: number; }
export interface LinePoint { time: number; value: number; }
export interface HistPoint { time: number; value: number; color: string; }
export interface TradeMarker {
  time: number;
  position: 'aboveBar' | 'belowBar';
  shape: 'arrowUp' | 'arrowDown';
  color: string;
  text: string;
  size: number;
}

interface Props {
  candles: CandlePoint[];
  ema20: LinePoint[];
  ema55: LinePoint[];
  rsi: LinePoint[];
  macdHist: HistPoint[];
  macdDif: LinePoint[];
  macdDea: LinePoint[];
  markers: TradeMarker[];
}

export default function BacktestCharts({ candles, ema20, ema55, rsi, macdHist, macdDif, macdDea, markers }: Props) {
  const candleRef = useRef<HTMLDivElement>(null);
  const macdRef   = useRef<HTMLDivElement>(null);
  const rsiRef    = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!candleRef.current || !macdRef.current || !rsiRef.current) return;
    if (candles.length === 0) return;

    let cleanup: (() => void) | undefined;
    let mounted = true;

    import('lightweight-charts').then((lc) => {
      if (!mounted || !candleRef.current || !macdRef.current || !rsiRef.current) return;
      const { createChart, CrosshairMode, LineStyle, ColorType } = lc;

      const w = candleRef.current.clientWidth;
      const base = {
        layout: { background: { type: ColorType.Solid, color: '#12151c' }, textColor: '#7a8499', fontSize: 11 },
        grid: { vertLines: { color: '#1e2537' }, horzLines: { color: '#1e2537' } },
        crosshair: { mode: CrosshairMode.Normal },
        rightPriceScale: { borderColor: '#1e2537' },
        timeScale: { borderColor: '#1e2537', timeVisible: true, secondsVisible: false },
      };

      // ── Candlestick ──────────────────────────────────
      const cChart = createChart(candleRef.current, {
        ...base, width: w, height: 340,
        timeScale: { ...base.timeScale, visible: false },
      });
      const cSeries = cChart.addCandlestickSeries({
        upColor: '#22c55e', downColor: '#ef4444',
        borderUpColor: '#22c55e', borderDownColor: '#ef4444',
        wickUpColor: '#22c55e', wickDownColor: '#ef4444',
      });
      cSeries.setData(candles as A);

      const e20 = cChart.addLineSeries({ color: '#f59e0b', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: 'EMA20' });
      e20.setData(ema20 as A);
      const e55 = cChart.addLineSeries({ color: '#8b5cf6', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: 'EMA55' });
      e55.setData(ema55 as A);

      const sorted = [...markers].sort((a, b) => a.time - b.time);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (sorted.length) cSeries.setMarkers(sorted as any);

      // ── MACD ─────────────────────────────────────────
      const mChart = createChart(macdRef.current, {
        ...base, width: w, height: 140,
        timeScale: { ...base.timeScale, visible: false },
      });
      const mHist = mChart.addHistogramSeries({ base: 0 });
      mHist.setData(macdHist as A);
      const mDif = mChart.addLineSeries({ color: '#3b82f6', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: 'DIF' });
      mDif.setData(macdDif as A);
      const mDea = mChart.addLineSeries({ color: '#f97316', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: 'DEA' });
      mDea.setData(macdDea as A);

      // ── RSI ───────────────────────────────────────────
      const rChart = createChart(rsiRef.current, { ...base, width: w, height: 120 });
      const rSeries = rChart.addLineSeries({ color: '#3b82f6', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: 'RSI' });
      rSeries.setData(rsi as A);

      const level = (val: number, color: string) => {
        const s = rChart.addLineSeries({ color, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false });
        s.setData(rsi.map(d => ({ time: d.time, value: val })) as A);
      };
      level(70, 'rgba(34,197,94,0.5)');
      level(55, 'rgba(245,158,11,0.4)');
      level(50, 'rgba(120,130,160,0.4)');
      level(45, 'rgba(245,158,11,0.4)');
      level(30, 'rgba(239,68,68,0.5)');

      // ── Sync scroll / zoom ────────────────────────────
      const charts = [cChart, mChart, rChart];
      const syncSeries = [cSeries, mHist, rSeries];

      charts.forEach((src, si) => {
        src.timeScale().subscribeVisibleLogicalRangeChange(range => {
          if (!range) return;
          charts.forEach((c, ci) => { if (ci !== si) c.timeScale().setVisibleLogicalRange(range); });
        });
        src.subscribeCrosshairMove(param => {
          charts.forEach((tgt, ti) => {
            if (ti === si) return;
            if (!param.time) { tgt.clearCrosshairPosition(); return; }
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            tgt.setCrosshairPosition(0, param.time, syncSeries[ti] as any);
          });
        });
      });

      cChart.timeScale().fitContent();

      // ── Resize ────────────────────────────────────────
      const onResize = () => {
        if (!candleRef.current) return;
        const nw = candleRef.current.clientWidth;
        charts.forEach(c => c.applyOptions({ width: nw }));
      };
      window.addEventListener('resize', onResize);

      cleanup = () => {
        window.removeEventListener('resize', onResize);
        charts.forEach(c => c.remove());
      };
    });

    return () => { mounted = false; cleanup?.(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candles, ema20, ema55, rsi, macdHist, macdDif, macdDea, markers]);

  return (
    <div className="card section">
      <div className="card-header" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
        <span>K线图</span>
        <span style={{ fontSize: 11, color: '#f59e0b', fontWeight: 400 }}>■ EMA20</span>
        <span style={{ fontSize: 11, color: '#8b5cf6', fontWeight: 400 }}>■ EMA55</span>
        <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>|</span>
        <span style={{ fontSize: 11, color: '#22c55e', fontWeight: 400 }}>▲ 多入</span>
        <span style={{ fontSize: 11, color: '#ef4444', fontWeight: 400 }}>▼ 空入</span>
        <span style={{ fontSize: 11, color: '#3b82f6', fontWeight: 400 }}>◆ 盈出</span>
        <span style={{ fontSize: 11, color: '#9ca3af', fontWeight: 400 }}>◆ 亏出</span>
      </div>
      <div ref={candleRef} />
      <div style={{ fontSize: 10, color: 'var(--text-muted)', padding: '3px 0 1px', borderTop: '1px solid var(--border)', marginTop: 2 }}>
        MACD &nbsp;<span style={{ color: '#3b82f6' }}>■ DIF</span> &nbsp;<span style={{ color: '#f97316' }}>■ DEA</span>
      </div>
      <div ref={macdRef} />
      <div style={{ fontSize: 10, color: 'var(--text-muted)', padding: '3px 0 1px', borderTop: '1px solid var(--border)', marginTop: 2 }}>
        RSI(14) &nbsp;
        <span style={{ color: 'rgba(34,197,94,0.8)' }}>— 70</span> &nbsp;
        <span style={{ color: 'rgba(245,158,11,0.8)' }}>— 55/45</span> &nbsp;
        <span style={{ color: 'rgba(239,68,68,0.8)' }}>— 30</span>
      </div>
      <div ref={rsiRef} />
    </div>
  );
}
