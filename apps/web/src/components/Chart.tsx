/**
 * Chart: lightweight-charts wrapper showing a candlestick series for a symbol.
 * Subscribes to live ticks and updates the last bar.
 */

import { useEffect, useRef } from 'react';
import { createChart, ColorType, type IChartApi, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts';
import { onMessage, subscribe, unsubscribe } from '@/lib/ws';

interface Props { symbol: string }

export default function Chart({ symbol }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const chart = createChart(containerRef.current, {
      layout: { background: { type: ColorType.Solid, color: '#0a0a0b' }, textColor: '#e6e6e6' },
      grid: { vertLines: { color: '#171718' }, horzLines: { color: '#171718' } },
      width: containerRef.current.clientWidth || 600,
      height: containerRef.current.clientHeight || 360,
      rightPriceScale: { scaleMargins: { top: 0.1, bottom: 0.1 } },
      timeScale: { timeVisible: false, secondsVisible: false },
    });
    const series = chart.addCandlestickSeries();
    chartRef.current = chart;
    seriesRef.current = series;

    series.update({
      time: (Date.now() / 1000) as unknown as UTCTimestamp,
      open: 1.1, high: 1.101, low: 1.099, close: 1.1,
    });
    return () => {
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!symbol) return;
    subscribe([symbol]);
    const unsub = onMessage((message: any) => {
      if (message.type === 'tick' && message.symbol === symbol) {
        const bar = {
          time: (Math.floor(message.timestamp / 1000) as unknown as UTCTimestamp),
          open: message.bid,
          high: message.bid + (message.spread / 2),
          low: message.bid - (message.spread / 2),
          close: message.bid,
        };
        seriesRef.current?.update(bar);
      }
    });
    return () => {
      unsubscribe([symbol]);
      unsub();
    };
  }, [symbol]);

  return (
    <div ref={containerRef} className="w-full h-full bg-[#0a0a0b] border-b border-[#3a3a3c]" />
  );
}
