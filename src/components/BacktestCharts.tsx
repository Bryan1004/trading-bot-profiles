'use client';
type A = any;
import { useEffect, useRef } from 'react';
import { globalCache } from '@/lib/cache';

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
  syncId?: string;
}

function buildDataKey(candles: CandlePoint[]) {
  if (candles.length === 0) return 'empty';
  const first = candles[0];
  const last = candles[candles.length - 1];
  return `${candles.length}:${first.time}:${last.time}`;
}

function getSafeLogicalRange(range: { from: number; to: number } | undefined, dataLength: number) {
  if (!range || dataLength <= 0) return null;

  const from = Number(range.from);
  const to = Number(range.to);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return null;
  if (to - from < 5) return null;

  // Only clamp the right edge — don't restrict leftward panning into history
  // Allow up to 20 bars of right-side padding at most
  const maxRight = dataLength - 0.5 + 20;
  if (from > maxRight) return null;

  const clampedTo = Math.min(to, maxRight);
  if (clampedTo <= from) return null;

  return { from, to: clampedTo };
}

export default function BacktestCharts({ candles, ema20, ema55, rsi, macdHist, macdDif, macdDea, markers, syncId }: Props) {
  const candleRef = useRef<HTMLDivElement>(null);
  const macdRef = useRef<HTMLDivElement>(null);
  const rsiRef = useRef<HTMLDivElement>(null);

  const apiRef = useRef<any>(null);
  const dataLengthRef = useRef(0);
  const syncingRangeRef = useRef(false);
  const latestPropsRef = useRef<Props>({ candles, ema20, ema55, rsi, macdHist, macdDif, macdDea, markers, syncId });
  const applyDataRef = useRef<() => void>(() => {});

  latestPropsRef.current = { candles, ema20, ema55, rsi, macdHist, macdDif, macdDea, markers, syncId };

  applyDataRef.current = () => {
    const api = apiRef.current;
    const current = latestPropsRef.current;
    if (!api || current.candles.length === 0) return;

    dataLengthRef.current = current.candles.length;

    const { cChart, cSeries, e20, e55, mHist, mDif, mDea, rSeries, applyRangeToCharts } = api;

    cSeries.setData(current.candles as A);
    e20.setData(current.ema20 as A);
    e55.setData(current.ema55 as A);
    mHist.setData(current.macdHist as A);
    mDif.setData(current.macdDif as A);
    mDea.setData(current.macdDea as A);
    rSeries.setData(current.rsi as A);

    const grouped = new Map<number, TradeMarker>();
    current.markers.forEach(marker => {
      if (grouped.has(marker.time)) {
        grouped.get(marker.time)!.text += ` | ${marker.text}`;
      } else {
        grouped.set(marker.time, { ...marker });
      }
    });
    const sortedMarkers = Array.from(grouped.values()).sort((a, b) => a.time - b.time);
    cSeries.setMarkers(sortedMarkers as A);

    const dataKey = buildDataKey(current.candles);
    const isNewDataset = api.dataKey !== dataKey;
    if (!api.hasFitted || isNewDataset) {
      const cachedRange = current.syncId ? getSafeLogicalRange(globalCache[current.syncId], current.candles.length) : null;
      if (cachedRange) {
        applyRangeToCharts(cachedRange);
      } else {
        // Show the latest ~100 candles by default so the chart isn't over-compressed
        // and historical data remains accessible by panning left
        const n = current.candles.length;
        const visibleBars = Math.min(100, n);
        const initialRange = { from: n - visibleBars - 0.5, to: n - 0.5 };
        applyRangeToCharts(initialRange);
      }
      api.hasFitted = true;
      api.dataKey = dataKey;
    }
  };

  useEffect(() => {
    if (!candleRef.current || !macdRef.current || !rsiRef.current) return;

    let mounted = true;
    let cleanup: (() => void) | undefined;

    import('lightweight-charts').then((lc) => {
      if (!mounted || !candleRef.current || !macdRef.current || !rsiRef.current) return;
      const { createChart, CrosshairMode, LineStyle, ColorType } = lc;

      candleRef.current.innerHTML = '';
      macdRef.current.innerHTML = '';
      rsiRef.current.innerHTML = '';

      const width = candleRef.current.clientWidth || 800;
      const base = {
        layout: { background: { type: ColorType.Solid, color: '#12151c' }, textColor: '#7a8499', fontSize: 11 },
        grid: { vertLines: { color: '#1e2537' }, horzLines: { color: '#1e2537' } },
        crosshair: { mode: CrosshairMode.Normal },
        handleScroll: {
          mouseWheel: true,
          pressedMouseMove: true,
          horzTouchDrag: true,
          vertTouchDrag: true,
        },
        handleScale: {
          mouseWheel: true,
          pinch: true,
          axisPressedMouseMove: true,
          axisDoubleClickReset: true,
        },
        kineticScroll: {
          mouse: true,
          touch: true,
        },
        rightPriceScale: { borderColor: '#1e2537' },
        timeScale: {
          borderColor: '#1e2537',
          timeVisible: true,
          secondsVisible: false,
        },
      };
      const slaveChartOptions = {
        handleScroll: {
          mouseWheel: false,
          pressedMouseMove: false,
          horzTouchDrag: false,
          vertTouchDrag: false,
        },
        handleScale: {
          mouseWheel: false,
          pinch: false,
          axisPressedMouseMove: false,
          axisDoubleClickReset: false,
        },
      };

      const cChart = createChart(candleRef.current, { ...base, width, height: 340 });
      const cSeries = cChart.addCandlestickSeries({
        upColor: '#22c55e',
        downColor: '#ef4444',
        borderUpColor: '#22c55e',
        borderDownColor: '#ef4444',
        wickUpColor: '#22c55e',
        wickDownColor: '#ef4444',
      });
      const e20 = cChart.addLineSeries({ color: '#f59e0b', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: 'EMA20' });
      const e55 = cChart.addLineSeries({ color: '#8b5cf6', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: 'EMA55' });

      const mChart = createChart(macdRef.current, { ...base, ...slaveChartOptions, width, height: 140 });
      const mHist = mChart.addHistogramSeries({ base: 0 });
      const mDif = mChart.addLineSeries({ color: '#3b82f6', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: 'DIF' });
      const mDea = mChart.addLineSeries({ color: '#f97316', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: 'DEA' });

      const rChart = createChart(rsiRef.current, { ...base, ...slaveChartOptions, width, height: 120 });
      const rSeries = rChart.addLineSeries({ color: '#3b82f6', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: 'RSI' });
      const level = (value: number, color: string) => {
        rSeries.createPriceLine({ price: value, color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false });
      };
      level(70, 'rgba(34,197,94,0.5)');
      level(55, 'rgba(245,158,11,0.4)');
      level(50, 'rgba(120,130,160,0.4)');
      level(45, 'rgba(245,158,11,0.4)');
      level(30, 'rgba(239,68,68,0.5)');

      const charts = [cChart, mChart, rChart];
      const applyRangeToCharts = (range: { from: number; to: number }, sourceIndex?: number) => {
        syncingRangeRef.current = true;
        charts.forEach((chart, index) => {
          if (sourceIndex === undefined || index !== sourceIndex) {
            chart.timeScale().setVisibleLogicalRange(range as A);
          }
        });
        queueMicrotask(() => {
          syncingRangeRef.current = false;
        });
      };

      cChart.timeScale().subscribeVisibleLogicalRangeChange(range => {
        if (!range || syncingRangeRef.current) return;
        const r = range as { from: number; to: number };
        const from = Number(r.from);
        const to = Number(r.to);
        if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return;

        // Allow free panning through all historical data — only prevent extreme right overshoot
        const maxRight = dataLengthRef.current - 0.5 + 20;
        if (from > maxRight) return;
        const safeRange = { from, to: Math.min(to, maxRight) };

        applyRangeToCharts(safeRange, 0);

        const currentSyncId = latestPropsRef.current.syncId;
        if (currentSyncId) {
          globalCache[currentSyncId] = safeRange;
        }
      });

      apiRef.current = { cChart, mChart, rChart, cSeries, e20, e55, mHist, mDif, mDea, rSeries, applyRangeToCharts };
      applyDataRef.current();

      const resizeObserver = new ResizeObserver(entries => {
        if (!entries.length) return;
        const nextWidth = entries[0].contentRect.width;
        if (nextWidth > 0) {
          charts.forEach(chart => chart.applyOptions({ width: nextWidth }));
        }
      });
      resizeObserver.observe(candleRef.current);

      cleanup = () => {
        resizeObserver.disconnect();
        charts.forEach(chart => chart.remove());
      };
    });

    return () => {
      mounted = false;
      apiRef.current = null;
      cleanup?.();
    };
  }, [syncId]);

  useEffect(() => {
    applyDataRef.current();
  }, [candles, ema20, ema55, rsi, macdHist, macdDif, macdDea, markers, syncId]);

  return (
    <div className="card section" style={{ width: '100%', overflow: 'hidden' }}>
      <div className="card-header" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
        <span>K线图</span>
        <span style={{ fontSize: 11, color: '#f59e0b', fontWeight: 400 }}>■ EMA20</span>
        <span style={{ fontSize: 11, color: '#8b5cf6', fontWeight: 400 }}>■ EMA55</span>
        <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>|</span>
        <span style={{ fontSize: 11, color: '#22c55e', fontWeight: 400 }}>▲ 多入</span>
        <span style={{ fontSize: 11, color: '#ef4444', fontWeight: 400 }}>▼ 空入</span>
        <span style={{ fontSize: 11, color: '#3b82f6', fontWeight: 400 }}>◆ 分批止盈</span>
        <span style={{ fontSize: 11, color: '#9ca3af', fontWeight: 400 }}>◆ 全仓平出</span>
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
