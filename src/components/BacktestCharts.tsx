'use client';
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

  const seriesRef = useRef<any>({});
  const initFit = useRef(false);

  useEffect(() => {
    if (!candleRef.current || !macdRef.current || !rsiRef.current) return;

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

      const e20 = cChart.addLineSeries({ color: '#f59e0b', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: 'EMA20' });
      const e55 = cChart.addLineSeries({ color: '#8b5cf6', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: 'EMA55' });

      // ── MACD ─────────────────────────────────────────
      const mChart = createChart(macdRef.current, {
        ...base, width: w, height: 140,
        timeScale: { ...base.timeScale, visible: false },
      });
      const mHist = mChart.addHistogramSeries({ base: 0 });
      const mDif = mChart.addLineSeries({ color: '#3b82f6', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: 'DIF' });
      const mDea = mChart.addLineSeries({ color: '#f97316', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: 'DEA' });

      // ── RSI ───────────────────────────────────────────
      const rChart = createChart(rsiRef.current, { ...base, width: w, height: 120 });
      const rSeries = rChart.addLineSeries({ color: '#3b82f6', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: 'RSI' });

      const level = (val: number, color: string) => {
        rSeries.createPriceLine({ price: val, color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false });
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
            tgt.setCrosshairPosition(0, param.time, syncSeries[ti] as any);
          });
        });
      });

      seriesRef.current = { cChart, cSeries, e20, e55, mHist, mDif, mDea, rSeries };

      // ── Resize ────────────────────────────────────────
      const container = candleRef.current.parentElement;
      const resizeObserver = new ResizeObserver(entries => {
        if (!entries.length) return;
        const nw = entries[0].contentRect.width;
        if (nw > 0) charts.forEach(c => c.applyOptions({ width: nw }));
      });
      if (container) resizeObserver.observe(container);

      cleanup = () => {
        resizeObserver.disconnect();
        charts.forEach(c => c.remove());
      };
    });

    return () => { mounted = false; cleanup?.(); };
  }, []);

  // 2. Data update effect (runs every 10 seconds)
  useEffect(() => {
    const s = seriesRef.current;
    if (!s.cSeries || candles.length === 0) return;

    s.cSeries.setData(candles as A);
    s.e20.setData(ema20 as A);
    s.e55.setData(ema55 as A);
    
    // Markers might be empty, but must be set
    const sorted = [...markers].sort((a, b) => a.time - b.time);
    s.cSeries.setMarkers(sorted as A);

    s.mHist.setData(macdHist as A);
    s.mDif.setData(macdDif as A);
    s.mDea.setData(macdDea as A);
    s.rSeries.setData(rsi as A);

    if (!initFit.current) {
      s.cChart.timeScale().fitContent();
      initFit.current = true;
    }
  }, [candles, ema20, ema55, rsi, macdHist, macdDif, macdDea, markers]);

  return (
    <div className="card section" style={{ width: '100%', overflow: 'hidden' }}>
      <div className="card-header" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
        <span>K线图</span>
        <span style={{ fontSize: 11, color: '#f59e0b', fontWeight: 400 }}>■ EMA20</span>
        <span style={{ fontSize: 11, color: '#8b5cf6', fontWeight: 400 }}>■ EMA55</span>
        <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>|</span>
        <span style={{ fontSize: 11, color: '#22c55e', fontWeight: 400 }}>▲ 多入</span>
        <span style={{ fontSize: 11, color: '#ef4444', fontWeight: 400 }}>▼ 空入</span>
        <span style={{ fontSize: 11, color: '#3b82f6', fontWeight: 400 }}>◆ 盈出</span>
        <span style={{ fontSize: 11, color: '#9ca3af', fontWeight: 400 }}>◆ 亏出</span>
      </div>
      <div ref={candleRef} style={{ width: '100%', position: 'relative' }} />
      <div style={{ fontSize: 10, color: 'var(--text-muted)', padding: '3px 0 1px', borderTop: '1px solid var(--border)', marginTop: 2 }}>
        MACD &nbsp;<span style={{ color: '#3b82f6' }}>■ DIF</span> &nbsp;<span style={{ color: '#f97316' }}>■ DEA</span>
      </div>
      <div ref={macdRef} style={{ width: '100%', position: 'relative' }} />
      <div style={{ fontSize: 10, color: 'var(--text-muted)', padding: '3px 0 1px', borderTop: '1px solid var(--border)', marginTop: 2 }}>
        RSI(14) &nbsp;
        <span style={{ color: 'rgba(34,197,94,0.8)' }}>— 70</span> &nbsp;
        <span style={{ color: 'rgba(245,158,11,0.8)' }}>— 55/45</span> &nbsp;
        <span style={{ color: 'rgba(239,68,68,0.8)' }}>— 30</span>
      </div>
      <div ref={rsiRef} style={{ width: '100%', position: 'relative' }} />
    </div>
  );
}
