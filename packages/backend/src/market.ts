/**
 * Market data engine.
 *
 * Two price sources:
 *   A) SimulatedFeed — independent server-side price generator (working without
 *      any external credentials). Deterministic when a seed is provided.
 *   B) RealFeedAdapter — interface for authorized external data providers.
 *      No credentials are present in this environment, so the real adapter
 *      reports "not_configured" and must be wired with real credentials before
 *      it can produce live prices.
 *
 * Administrators configure the source per instrument (real / simulated /
 * disabled). Synthetic indices are simulated unless an authorized provider
 * supplies the actual feed.
 */

import type {
  Instrument,
  Tick,
  Candle,
  Timeframe,
  PriceSource,
  INSTRUMENT_CATEGORY,
  PRICE_SOURCE,
} from '@mt5/shared';
import { PRICE_PRECISION, SIMULATION, TIMEFRAME_SECONDS } from '@mt5/shared';
import type { Database } from '@mt5/db';

type Category = Instrument['category'];
type Source = Instrument['priceSource'];

/** A connected price feed for a single instrument. */
interface PriceFeed {
  instrumentId: string;
  symbol: string;
  source: Source;
  start(): void;
  stop(): void;
  getStatus(): 'connected' | 'disconnected' | 'error' | 'not_configured';
}

// ============================================================================
// Simulated price generator
// ============================================================================

/**
 * Configuration for the simulated generator per asset category.
 */
interface SimConfig {
  volatility: number;   // per-tick relative volatility
  drift: number;        // expected per-tick drift (0 = random walk)
  meanReversion: number;// 0..1 strength of mean reversion toward base price
  basePrice: number;
  spreadPoints: number; // spread in price units (already scaled)
  precision: number;
}

const CATEGORY_DEFAULTS: Record<Category, SimConfig> = {
  forex: { volatility: 0.0004, drift: 0, meanReversion: 0.05, basePrice: 1.1000, spreadPoints: 0.00014, precision: 5 },
  gold:  { volatility: 0.001, drift: 0, meanReversion: 0.03, basePrice: 2000, spreadPoints: 0.08, precision: 2 },
  indices: { volatility: 0.0008, drift: 0, meanReversion: 0.04, basePrice: 4500, spreadPoints: 0.6, precision: 2 },
  crypto: { volatility: 0.003, drift: 0, meanReversion: 0.02, basePrice: 60000, spreadPoints: 1.5, precision: 2 },
  synthetic: { volatility: 0.0015, drift: 0, meanReversion: 0.1, basePrice: 1000, spreadPoints: 0.4, precision: 2 },
};

/**
 * Simple seeded PRNG for deterministic simulation.
 */
class SeededRandom {
  private seed: number;
  constructor(seed: number) {
    this.seed = seed >>> 0;
  }
  next(): number {
    // xorshift32
    this.seed ^= this.seed << 13;
    this.seed ^= this.seed >>> 17;
    this.seed ^= this.seed << 5;
    return (this.seed >>> 0) / 0xffffffff;
  }
  nextRange(min: number, max: number): number {
    return min + this.next() * (max - min);
  }
}

interface SimState {
  price: number;          // mid price
  basePrice: number;
  rng: SeededRandom;
  config: SimConfig;
  lastTick: number;
  lastBid: number;
  lastAsk: number;
}

export class SimulatedFeed implements PriceFeed {
  public instrumentId: string;
  public symbol: string;
  public source: Source = 'simulated';
  private state: SimState;
  private timer: NodeJS.Timeout | null = null;
  private readonly onTick: (tick: Tick) => void;
  private readonly intervalMs: number;
  private running = false;

  constructor({
    instrumentId,
    symbol,
    category,
    basePrice,
    volatility,
    drift,
    meanReversion,
    spreadPoints,
    precision,
    seed,
    intervalMs = SIMULATION.TICK_INTERVAL_MS,
    onTick,
  }: {
    instrumentId: string;
    symbol: string;
    category: Category;
    basePrice?: number;
    volatility?: number;
    drift?: number;
    meanReversion?: number;
    spreadPoints?: number;
    precision?: number;
    seed?: number;
    intervalMs?: number;
    onTick: (tick: Tick) => void;
  }) {
    const catDefaults = CATEGORY_DEFAULTS[category];
    this.instrumentId = instrumentId;
    this.symbol = symbol;
    this.onTick = onTick;
    this.intervalMs = intervalMs;
    const cfg: SimConfig = {
      volatility: volatility ?? catDefaults.volatility,
      drift: drift ?? catDefaults.drift,
      meanReversion: meanReversion ?? catDefaults.meanReversion,
      basePrice: basePrice ?? catDefaults.basePrice,
      spreadPoints: spreadPoints ?? catDefaults.spreadPoints,
      precision: precision ?? catDefaults.precision,
    };
    this.state = {
      price: basePrice ?? catDefaults.basePrice,
      basePrice: basePrice ?? catDefaults.basePrice,
      rng: new SeededRandom(seed ?? hashCode(symbol)),
      config: cfg,
      lastTick: Date.now(),
      lastBid: 0,
      lastAsk: 0,
    };
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.tick();
    this.timer = setInterval(() => this.tick(), this.intervalMs);
  }

  public stop(): void {
    this.running = false;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  public getStatus(): 'connected' | 'disconnected' | 'error' | 'not_configured' {
    return 'connected';
  }

  private tick(): void {
    if (!this.running) return;
    const now = Date.now();
    const s = this.state;
    const st = s.config;

    // geometric random walk with drift and mean reversion
    const shock = (s.rng.next() - 0.5) * 2 * s.config.volatility;
    const meanRev = (s.basePrice - s.price) * s.config.meanReversion;
    const newMid = s.price * (1 + s.config.drift + shock + meanRev);
    const mid = Math.max(newMid, 0.0001);

    const spread = s.config.spreadPoints;
    const half = spread / 2;
    const bid = roundToPrice(mid - half, s.config.precision);
    const ask = roundToPrice(mid + half, s.config.precision);

    s.price = mid;
    s.lastBid = bid;
    s.lastAsk = ask;
    s.lastTick = now;

    this.onTick({
      symbol: this.symbol,
      bid,
      ask,
      spread: ask - bid,
      timestamp: now,
      source: 'simulated',
    });
  }
}

function roundToPrice(value: number, precision: number): number {
  const f = Math.pow(10, precision);
  return Math.round(value * f) / f;
}

function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  return hash;
}

// ============================================================================
// Real feed adapter interface
// ============================================================================

/**
 * Interface for authorized external data provider adapters.
 * Implement connect/subscribe/unsubscribe/disconnect and historical fetch.
 */
export interface RealFeedAdapter {
  name: string;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  subscribe(symbols: string[]): Promise<void>;
  unsubscribe(symbols: string[]): Promise<void>;
  getStatus(): 'connected' | 'disconnected' | 'error' | 'not_configured';
  getHistoricalCandles(symbol: string, timeframe: string, from: number, to: number): Promise<Candle[]>;
  onTick?: (tick: Tick) => void;
}

/**
 * Placeholder adapter used when no real provider credentials are configured.
 * It never fabricates prices; it reports not_configured.
 */
export class NotConfiguredAdapter implements RealFeedAdapter {
  public name = 'not_configured';
  public onTick?: (tick: Tick) => void;
  async connect(): Promise<void> { /* no-op */ }
  async disconnect(): Promise<void> { /* no-op */ }
  async subscribe(): Promise<void> { /* no-op */ }
  async unsubscribe(): Promise<void> { /* no-op */ }
  getStatus(): 'not_configured' { return 'not_configured'; }
  async getHistoricalCandles(): Promise<Candle[]> { return []; }
}

// ============================================================================
// Market engine: manages feeds per instrument and broadcasts ticks
// ============================================================================

export type TickHandler = (tick: Tick) => void;
export type CandleHandler = (candle: Candle) => void;

export interface MarketEngineOptions {
  db: Database;
  onTick: TickHandler;
  onCandle: CandleHandler;
}

export class MarketEngine {
  private db: Database;
  private onTick: TickHandler;
  private onCandle: CandleHandler;
  private feeds = new Map<string, PriceFeed>();
  private realAdapters = new Map<string, RealFeedAdapter>();
  private candleTimers = new Map<string, NodeJS.Timeout>();
  private running = false;

  constructor(opts: MarketEngineOptions) {
    this.db = opts.db;
    this.onTick = opts.onTick;
    this.onCandle = opts.onCandle;
  }

  public isRunning(): boolean {
    return this.running;
  }

  /**
   * Configure a feed for an instrument based on its price_source.
   */
  public async configureInstrument(instrument: Instrument): Promise<void> {
    this.stopFeed(instrument.symbol);

    if (instrument.priceSource === 'disabled' || !instrument.isTradeable) {
      return;
    }

    if (instrument.priceSource === 'simulated') {
      const feed = new SimulatedFeed({
        instrumentId: instrument.id,
        symbol: instrument.symbol,
        category: instrument.category,
        basePrice: instrument.lastBid ?? this.defaultBasePrice(instrument),
        spreadPoints: instrument.spread > 0 ? instrument.spread * Math.pow(10, -instrument.digits) : undefined,
        precision: instrument.pricePrecision,
        seed: hashCode(instrument.symbol),
        intervalMs: SIMULATION.TICK_INTERVAL_MS,
        onTick: (tick) => {
          this.onTick(tick);
          this.db.upsertTick(tick).catch(() => {});
          this.maybeBuildCandle(tick);
        },
      });
      this.feeds.set(instrument.symbol, feed);
      feed.start();
    } else if (instrument.priceSource === 'real') {
      const adapter = this.realAdapters.get(instrument.providerId ?? 'default') ?? new NotConfiguredAdapter();
      this.realAdapters.set(instrument.providerId ?? 'default', adapter);
      try {
        await adapter.connect();
        await adapter.subscribe([instrument.symbol]);
        // bridge adapter ticks into engine
        const self = this;
        const orig = adapter.onTick;
        adapter.onTick = (tick) => {
          self.onTick(tick);
          self.db.upsertTick(tick).catch(() => {});
          self.maybeBuildCandle(tick);
          orig?.(tick);
        };
      } catch {
        // adapter failed; fall back to not_configured status only
      }
    }
  }

  public stopFeed(symbol: string): void {
    const feed = this.feeds.get(symbol);
    if (feed) { feed.stop(); this.feeds.delete(symbol); }
    const timer = this.candleTimers.get(symbol);
    if (timer) { clearInterval(timer); this.candleTimers.delete(symbol); }
  }

  public async startAll(instruments: Instrument[]): Promise<void> {
    this.running = true;
    for (const inst of instruments) {
      await this.configureInstrument(inst);
    }
  }

  public async stopAll(): Promise<void> {
    this.running = false;
    for (const [symbol] of this.feeds) { this.stopFeed(symbol); }
    for (const adapter of this.realAdapters.values()) { await adapter.disconnect().catch(() => {}); }
    this.realAdapters.clear();
  }

  public getFeedStatus(symbol: string): 'connected' | 'disconnected' | 'error' | 'not_configured' {
    const feed = this.feeds.get(symbol);
    if (feed) return feed.getStatus();
    return 'disconnected';
  }

  /**
   * Reconfigure a single instrument's feed at runtime (admin action).
   */
  public async reconfigure(instrument: Instrument): Promise<void> {
    await this.configureInstrument(instrument);
  }

  // ---- internal candle building ----
  private candleState = new Map<string, { open: number; high: number; low: number; close: number; volume: number; time: number }>();

  private defaultBasePrice(instrument: Instrument): number {
    return CATEGORY_DEFAULTS[instrument.category].basePrice;
  }

  private maybeBuildCandle(tick: Tick): void {
    const tf = 'M1';
    const tfSec = TIMEFRAME_SECONDS[tf];
    const bucketSec = Math.floor(tick.timestamp / 1000 / tfSec) * tfSec;
    const key = `${tick.symbol}:${tf}`;
    const state = this.candleState.get(key);

    if (state && state.time === bucketSec * 1000) {
      // same candle: update high/low/close
      state.high = Math.max(state.high, tick.bid);
      state.low = Math.min(state.low, tick.bid);
      state.close = tick.bid;
      state.volume += 1;
      return;
    }

    // bucket changed: emit the closed previous candle
    if (state) {
      const closed: Candle = {
        symbol: tick.symbol,
        timeframe: tf as Timeframe,
        open: state.open,
        high: state.high,
        low: state.low,
        close: state.close,
        volume: state.volume,
        time: state.time,
      };
      this.onCandle(closed);
      this.db.upsertCandle(closed).catch(() => {});
    }

    // start new candle
    this.candleState.set(key, {
      open: tick.bid,
      high: tick.bid,
      low: tick.bid,
      close: tick.bid,
      volume: 1,
      time: bucketSec * 1000,
    });
  }
}
