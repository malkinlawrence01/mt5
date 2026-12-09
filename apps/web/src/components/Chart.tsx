import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createChart, ColorType, CrosshairMode, LineStyle,
  type IChartApi, type ISeriesApi, type UTCTimestamp, type MouseEventParams,
} from 'lightweight-charts';
import { market, type Candle } from '@/lib/api';
import { onMessage, subscribe, unsubscribe } from '@/lib/ws';

type Timeframe = 'M1' | 'M5' | 'M15' | 'M30' | 'H1' | 'H4' | 'D1' | 'W1' | 'MN1';
type Tool = 'cursor' | 'horizontal' | 'trendline' | 'fibonacci';

const TIMEFRAMES: Timeframe[] = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1'];
const SECONDS: Record<Timeframe, number> = { M1: 60, M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 14400, D1: 86400, W1: 604800, MN1: 2592000 };

interface Props { symbol: string; }

function normalizeTime(value: number): number {
  return value > 10_000_000_000 ? Math.floor(value / 1000) : Math.floor(value);
}

function aggregateCandles(source: Candle[], timeframe: Timeframe) {
  const seconds = SECONDS[timeframe];
  const rows = new Map<number, { time: UTCTimestamp; open: number; high: number; low: number; close: number; volume: number }>();
  source.forEach((candle) => {
    const timestamp = normalizeTime(candle.time);
    const bucket = Math.floor(timestamp / seconds) * seconds;
    const row = rows.get(bucket);
    if (row) {
      row.high = Math.max(row.high, candle.high);
      row.low = Math.min(row.low, candle.low);
      row.close = candle.close;
      row.volume += candle.volume || 0;
    } else {
      rows.set(bucket, { time: bucket as UTCTimestamp, open: candle.open, high: candle.high, low: candle.low, close: candle.close, volume: candle.volume || 0 });
    }
  });
  return Array.from(rows.values()).sort((a, b) => Number(a.time) - Number(b.time));
}

function movingAverage(data: ReturnType<typeof aggregateCandles>, period: number, exponential = false) {
  if (data.length < period) return [];
  const result: { time: UTCTimestamp; value: number }[] = [];
  const multiplier = 2 / (period + 1);
  let average = data.slice(0, period).reduce((sum, item) => sum + item.close, 0) / period;
  data.forEach((item, index) => {
    if (index === period - 1) result.push({ time: item.time, value: average });
    if (index >= period) {
      average = exponential ? item.close * multiplier + average * (1 - multiplier) : average + (item.close - data[index - period].close) / period;
      result.push({ time: item.time, value: average });
    }
  });
  return result;
}

export default function Chart({ symbol }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const lineRef = useRef<ISeriesApi<'Line'> | null>(null);
  const smaRef = useRef<ISeriesApi<'Line'> | null>(null);
  const emaRef = useRef<ISeriesApi<'Line'> | null>(null);
  const dataRef = useRef<ReturnType<typeof aggregateCandles>>([]);
  const clickPointsRef = useRef<{ time: UTCTimestamp; price: number }[]>([]);
  const [timeframe, setTimeframe] = useState<Timeframe>('M15');
  const [chartType, setChartType] = useState<'candles' | 'line'>('candles');
  const [tool, setTool] = useState<Tool>('cursor');
  const [sma, setSma] = useState(false);
  const [ema, setEma] = useState(false);
  const [loading, setLoading] = useState(true);
  const [chartMenu, setChartMenu] = useState(false);
  const [lastTick, setLastTick] = useState<{ bid: number; ask: number } | null>(null);
  const [message, setMessage] = useState('');

  const priceDigits = useMemo(() => symbol.includes('JPY') ? 3 : symbol.includes('XAU') || symbol.includes('BTC') ? 2 : 5, [symbol]);

  useEffect(() => {
    const handleCommand = (event: Event) => {
      const command = (event as CustomEvent<string>).detail;
      if (command === 'SMA') setSma((value) => !value);
      else if (command === 'EMA') setEma((value) => !value);
      else if (command === 'Trendline') { clickPointsRef.current = []; setTool('trendline'); setMessage('Click two chart points to draw a trend line.'); }
      else if (command === 'Horizontal Line') { setTool('horizontal'); setMessage('Click the chart to place a horizontal line.'); }
      else if (command === 'Fibonacci Retracement') { clickPointsRef.current = []; setTool('fibonacci'); setMessage('Click two chart points to add Fibonacci levels.'); }
      else if (command === 'Candlesticks') setChartType('candles');
      else if (command === 'Line Chart') setChartType('line');
      else if (command === 'Auto Scroll') chartRef.current?.timeScale().scrollToRealTime();
      else if (command === 'Zoom In' || command === 'Zoom Out') {
        const scale = chartRef.current?.timeScale();
        const range = scale?.getVisibleLogicalRange();
        if (scale && range) {
          const offset = command === 'Zoom In' ? 2 : -2;
          const from = range.from - offset;
          const to = range.to + offset;
          if (to > from) scale.setVisibleLogicalRange({ from, to });
        }
      }
    };
    window.addEventListener('mt5-chart-command', handleCommand);
    return () => window.removeEventListener('mt5-chart-command', handleCommand);
  }, []);

  useEffect(() => {
    if (!containerRef.current) return;
    const chart = createChart(containerRef.current, {
      width: containerRef.current.clientWidth || 640,
      height: containerRef.current.clientHeight || 420,
      layout: { background: { type: ColorType.Solid, color: '#101214' }, textColor: '#b9c0c8', fontFamily: 'Arial, sans-serif', fontSize: 11 },
      grid: { vertLines: { color: '#202428' }, horzLines: { color: '#202428' } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: '#737b84', style: LineStyle.Dashed, labelBackgroundColor: '#30363b' }, horzLine: { color: '#737b84', style: LineStyle.Dashed, labelBackgroundColor: '#30363b' } },
      rightPriceScale: { borderColor: '#31373c', scaleMargins: { top: 0.08, bottom: 0.12 } },
      timeScale: { borderColor: '#31373c', timeVisible: true, secondsVisible: false, rightOffset: 8, barSpacing: 8 },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
    });
    const candles = chart.addCandlestickSeries({
      upColor: '#26a69a', downColor: '#ef5350', borderUpColor: '#26a69a', borderDownColor: '#ef5350',
      wickUpColor: '#26a69a', wickDownColor: '#ef5350', priceLineVisible: true, lastValueVisible: true,
    });
    const line = chart.addLineSeries({ color: '#4da3ff', lineWidth: 2, crosshairMarkerRadius: 3, priceLineVisible: true });
    line.applyOptions({ visible: false });
    candleRef.current = candles;
    lineRef.current = line;
    chartRef.current = chart;
    const resize = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box && box.width > 0 && box.height > 0) chart.applyOptions({ width: Math.floor(box.width), height: Math.floor(box.height) });
    });
    resize.observe(containerRef.current);
    return () => {
      resize.disconnect();
      chart.remove();
      chartRef.current = null;
      candleRef.current = null;
      lineRef.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setMessage('');
    market.candles(symbol, 'M1', Date.now() - 45 * 24 * 60 * 60 * 1000, Date.now(), 12000)
      .then(({ candles }) => {
        if (cancelled) return;
        const data = aggregateCandles(candles || [], timeframe);
        dataRef.current = data;
        candleRef.current?.setData(data);
        lineRef.current?.setData(data.map((item) => ({ time: item.time, value: item.close })));
        candleRef.current?.applyOptions({ visible: chartType === 'candles' });
        lineRef.current?.applyOptions({ visible: chartType === 'line' });
        if (sma) {
          if (!smaRef.current && chartRef.current) smaRef.current = chartRef.current.addLineSeries({ color: '#e3b341', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
          smaRef.current?.setData(movingAverage(data, 20));
        } else if (smaRef.current) { chartRef.current?.removeSeries(smaRef.current); smaRef.current = null; }
        if (ema) {
          if (!emaRef.current && chartRef.current) emaRef.current = chartRef.current.addLineSeries({ color: '#a78bfa', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
          emaRef.current?.setData(movingAverage(data, 50, true));
        } else if (emaRef.current) { chartRef.current?.removeSeries(emaRef.current); emaRef.current = null; }
        chartRef.current?.timeScale().fitContent();
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) { setLoading(false); setMessage('Historical candles are unavailable. Waiting for live prices.'); }
      });
    return () => { cancelled = true; };
  }, [symbol, timeframe, chartType, sma, ema]);

  useEffect(() => {
    if (!symbol) return;
    subscribe([symbol]);
    const unsub = onMessage((message: any) => {
      if (message.type !== 'tick' || message.symbol !== symbol) return;
      const bid = Number(message.bid);
      const ask = Number(message.ask ?? message.bid);
      setLastTick({ bid, ask });
      const time = Math.floor(Number(message.timestamp) / 1000);
      const bucket = Math.floor(time / SECONDS[timeframe]) * SECONDS[timeframe];
      const data = dataRef.current;
      const last = data[data.length - 1];
      const current = { time: bucket as UTCTimestamp, open: last && Number(last.time) === bucket ? last.open : bid, high: Math.max(last && Number(last.time) === bucket ? last.high : bid, bid), low: Math.min(last && Number(last.time) === bucket ? last.low : bid, bid), close: bid, volume: 1 };
      if (last && Number(last.time) === bucket) data[data.length - 1] = current;
      else data.push(current);
      candleRef.current?.update(current);
      lineRef.current?.update({ time: current.time, value: current.close });
      if (sma) smaRef.current?.setData(movingAverage(data, 20));
      if (ema) emaRef.current?.setData(movingAverage(data, 50, true));
    });
    return () => { unsubscribe([symbol]); unsub(); };
  }, [symbol, timeframe, sma, ema]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !candleRef.current) return;
    const handler = (param: MouseEventParams) => {
      if (tool === 'cursor' || !param.point || !param.time) return;
      const price = candleRef.current?.coordinateToPrice(param.point.y);
      if (price == null) return;
      const point = { time: param.time as UTCTimestamp, price: Number(price) };
      if (tool === 'horizontal') {
        candleRef.current?.createPriceLine({ price: point.price, color: '#e3b341', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'H-Line' });
        setMessage('Horizontal price line added.');
      } else {
        clickPointsRef.current = [...clickPointsRef.current, point].slice(-2);
        if (clickPointsRef.current.length === 2) {
          const points = clickPointsRef.current;
          if (tool === 'trendline') {
            const drawing = chart.addLineSeries({ color: '#e3b341', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: true });
            drawing.setData(points.slice().sort((a, b) => Number(a.time) - Number(b.time)));
            setMessage('Trend line added.');
          } else {
            const low = Math.min(points[0].price, points[1].price);
            const high = Math.max(points[0].price, points[1].price);
            [0, 0.382, 0.5, 0.618, 1].forEach((level) => {
              candleRef.current?.createPriceLine({ price: low + (high - low) * level, color: '#8b9aaa', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: 'Fib ' + Math.round(level * 1000) / 10 + '%' });
            });
            setMessage('Fibonacci retracement levels added.');
          }
          clickPointsRef.current = [];
          setTool('cursor');
        } else setMessage('Select a second chart point to finish the drawing.');
      }
    };
    chart.subscribeClick(handler);
    return () => chart.unsubscribeClick(handler);
  }, [tool]);

  return (
    <section className="flex min-h-0 flex-1 flex-col bg-[#101214]">
      <div className="flex min-h-9 flex-wrap items-center gap-1 border-b border-[#30363b] bg-[#1b1f22] px-2 py-1 text-[11px]">
        <div className="mr-2 flex items-center gap-2 border-r border-[#363d42] pr-3">
          <span className="font-semibold text-[#e6e9ec]">{symbol}</span>
          <span className="text-[10px] text-[#8a9299]">Chart</span>
        </div>
        {TIMEFRAMES.map((tf) => (
          <button key={tf} onClick={() => setTimeframe(tf)} className={['rounded px-1.5 py-1 font-semibold', timeframe === tf ? 'bg-[#d18b24] text-[#15191c]' : 'text-[#b4bcc4] hover:bg-[#30363b]'].join(' ')}>{tf}</button>
        ))}
        <span className="mx-1 h-4 border-l border-[#3b4248]" />
        <button onClick={() => setChartType('candles')} title="Candlesticks" className={chartType === 'candles' ? 'toolbar-active' : 'toolbar-button'}>▥</button>
        <button onClick={() => setChartType('line')} title="Line chart" className={chartType === 'line' ? 'toolbar-active' : 'toolbar-button'}>⌁</button>
        <button onClick={() => setSma((v) => !v)} className={sma ? 'toolbar-active' : 'toolbar-button'} title="Simple moving average">SMA</button>
        <button onClick={() => setEma((v) => !v)} className={ema ? 'toolbar-active' : 'toolbar-button'} title="Exponential moving average">EMA</button>
        <span className="mx-1 h-4 border-l border-[#3b4248]" />
        <button onClick={() => setTool('cursor')} className={tool === 'cursor' ? 'toolbar-active' : 'toolbar-button'} title="Cursor">↖</button>
        <button onClick={() => { setTool('horizontal'); setMessage('Click the chart to place a horizontal line.'); }} className={tool === 'horizontal' ? 'toolbar-active' : 'toolbar-button'} title="Horizontal line">━</button>
        <button onClick={() => { setTool('trendline'); clickPointsRef.current = []; setMessage('Click two chart points to draw a trend line.'); }} className={tool === 'trendline' ? 'toolbar-active' : 'toolbar-button'} title="Trend line">／</button>
        <button onClick={() => { setTool('fibonacci'); clickPointsRef.current = []; setMessage('Click two chart points to add Fibonacci levels.'); }} className={tool === 'fibonacci' ? 'toolbar-active' : 'toolbar-button'} title="Fibonacci retracement">F</button>
        <div className="relative">
          <button onClick={() => setChartMenu((v) => !v)} className="toolbar-button" title="Chart options">⋯</button>
          {chartMenu && <div className="absolute right-0 top-7 z-20 min-w-40 border border-[#40474d] bg-[#22282d] p-1 shadow-xl">
            <button onClick={() => { chartRef.current?.timeScale().fitContent(); setChartMenu(false); }} className="dropdown-item">Fit chart to screen</button>
            <button onClick={() => { chartRef.current?.timeScale().scrollToRealTime(); setChartMenu(false); }} className="dropdown-item">Scroll to latest price</button>
            <button onClick={() => { setSma(false); setEma(false); setChartMenu(false); }} className="dropdown-item">Remove indicators</button>
            <button onClick={() => { setTimeframe('M15'); setChartType('candles'); setChartMenu(false); }} className="dropdown-item">Reset chart view</button>
          </div>}
        </div>
        <div className="ml-auto flex items-center gap-3 font-mono text-[10px]">
          {lastTick && <><span className="text-[#26a69a]">B {lastTick.bid.toFixed(priceDigits)}</span><span className="text-[#ef5350]">A {lastTick.ask.toFixed(priceDigits)}</span></>}
          <span className="text-[#7f8991]">{loading ? 'Loading…' : timeframe}</span>
        </div>
      </div>
      {message && <div className="border-b border-[#30363b] bg-[#242a2f] px-3 py-1 text-[10px] text-[#d5b56c]">{message}</div>}
      <div className="relative min-h-[250px] flex-1">
        <div ref={containerRef} className="absolute inset-0" />
        {!loading && dataRef.current.length === 0 && <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-[#69737b]">Waiting for market data…</div>}
        <div className="pointer-events-none absolute left-3 top-3 z-10 font-mono text-[10px] text-[#9ca7af]">{symbol} · {timeframe} · {chartType === 'candles' ? 'Candlesticks' : 'Line'}</div>
      </div>
      <div className="flex h-6 items-center justify-between border-t border-[#30363b] bg-[#1a1f22] px-2 text-[9px] text-[#7f8991]">
        <span>Drag to scroll · Wheel to zoom · Click chart to place active drawing</span>
        <span>{lastTick ? 'Market feed active' : 'Waiting for tick'} · DEMO</span>
      </div>
    </section>
  );
}