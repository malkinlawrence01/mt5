/**
 * Backend entry point.
 *
 * 1. Creates the database (SQLite by default; DB_DRIVER=sqlite).
 * 2. Runs migrations and seeds default instruments + admin/demo users.
 * 3. Starts the market data engine (simulated feed by default).
 * 4. Starts the Express HTTP API and WebSocket server.
 */

import { createDatabase } from '@mt5/db';
import { createApp } from './app.js';
import { createWebSocketServer } from './ws.js';
import { MarketEngine, NotConfiguredAdapter } from './market.js';
import { seed } from './seeder.js';
import { calculateAccount, floatingPL } from './calc.js';
import { TradingEngine } from './trading.js';
import type { Database as IDatabase } from '@mt5/db';
import type { Tick, Instrument, Candle } from '@mt5/shared';

const PORT = Number(process.env.PORT || 4000);
// HTTP and WebSocket share the same HTTP server and PORT.

async function main() {
  const db: IDatabase = createDatabase();
  await db.connect();
  await db.runMigrations();
  await seed(db);

  const instruments = await db.listInstruments();
  const instrumentMap = new Map<string, Instrument>();
  for (const inst of instruments) instrumentMap.set(inst.symbol, inst);

  // latest tick snapshot in memory (price source for trading engine)
  const tickSnapshot = new Map<string, Tick>();

  // Coalesce high-frequency market ticks: keep only the newest pending tick
  // per symbol while one serialized account/trade update is being processed.
  // This prevents a backlog of stale prices and bounds database concurrency.
  let marketWork: Promise<void> = Promise.resolve();
  let processingTicks = false;
  let shuttingDown = false;
  const pendingTicks = new Map<string, Tick>();
  let accountCache: Awaited<ReturnType<typeof db.listAllAccounts>>['data'] = [];
  let accountCacheLoadedAt = 0;

  const processMarketTick = async (tick: Tick) => {
    if (Date.now() - accountCacheLoadedAt > 30_000) {
      const result = await db.listAllAccounts({ page: 1, pageSize: 500 });
      accountCache = result.data.filter((account) => account.status === 'active');
      accountCacheLoadedAt = Date.now();
    }

    for (const listedAccount of accountCache) {
      if (shuttingDown) return;
      const openPositions = await db.getPositionsByAccount(listedAccount.id, { status: 'open', symbol: tick.symbol });
      const pendingOrders = await db.getOrdersByAccount(listedAccount.id, { status: 'pending', symbol: tick.symbol });
      if (!openPositions.length && !pendingOrders.length) continue;

      const engine = new TradingEngine({ db, price: priceProvider, account: listedAccount, instruments: instrumentMap });
      await engine.checkPendingActivations(tick);
      await engine.checkStopLevels(tick);

      const remainingPositions = await db.getPositionsByAccount(listedAccount.id, { status: 'open', symbol: tick.symbol });
      const instrument = instrumentMap.get(tick.symbol);
      if (instrument) {
        for (const position of remainingPositions) {
          const currentPrice = position.direction === 'buy' ? tick.bid : tick.ask;
          const profit = floatingPL(position, currentPrice, instrument);
          await db.updatePosition(position.id, { currentPrice, profit, updatedAt: Date.now() } as any);
        }
      }

      const freshAccount = await db.getAccount(listedAccount.id);
      if (!freshAccount) continue;
      const allOpenPositions = await db.getPositionsByAccount(listedAccount.id, { status: 'open' });
      const snapshot = calculateAccount(freshAccount, allOpenPositions, instrumentMap, 1);
      await db.upsertAccountSnapshot({ id: freshAccount.id, ...snapshot, updatedAt: Date.now() } as any);
      wsServer.publishAccount(freshAccount.userId, { id: freshAccount.id, ...snapshot, balance: freshAccount.balance, credit: freshAccount.credit });
    }
  };

  const drainMarketTicks = async () => {
    if (processingTicks || shuttingDown) return;
    processingTicks = true;
    marketWork = (async () => {
      try {
        while (pendingTicks.size > 0 && !shuttingDown) {
          const next = pendingTicks.entries().next().value as [string, Tick] | undefined;
          if (!next) break;
          pendingTicks.delete(next[0]);
          try {
            await processMarketTick(next[1]);
          } catch (error) {
            console.error('[market] account/trade tick processing failed:', error);
          }
        }
      } finally {
        processingTicks = false;
        if (pendingTicks.size > 0 && !shuttingDown) void drainMarketTicks();
      }
    })();
    await marketWork;
  };

  const marketEngine = new MarketEngine({
    db,
    onTick: (tick: Tick) => {
      if (shuttingDown) return;
      tickSnapshot.set(tick.symbol, tick);
      wsServer.publishTick(tick);
      pendingTicks.set(tick.symbol, tick);
      if (!processingTicks) void drainMarketTicks();
    },
    onCandle: (candle: Candle) => {
      wsServer.publishCandle(candle);
    },
  });

  const priceProvider: (symbol: string) => { bid: number; ask: number } | null = (symbol) => {
    const t = tickSnapshot.get(symbol);
    if (!t) return null;
    return { bid: t.bid, ask: t.ask };
  };

  const app = createApp(db, priceProvider, new Set(process.env.ADMIN_EMAILS ? process.env.ADMIN_EMAILS.split(',') : []));

  const httpServer = app.listen(PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`[api] HTTP server listening on :${PORT}`);
  });

  const wsServer = createWebSocketServer(httpServer, { db, marketEngine, priceSnapshot: () => tickSnapshot });

  // start market feeds
  await marketEngine.startAll(instruments);
  // eslint-disable-next-line no-console
  console.log(`[market] engine started with ${instruments.length} instruments`);

  // Account equity, position P/L, Stop Loss / Take Profit and pending-order
  // activation are driven from the serialized market tick handler above.

  // stop hooks
  process.on('SIGTERM', async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await marketEngine.stopAll();
    // A tick may already have queued account and position updates. Let that
    // work finish before ending the PostgreSQL pool during a rolling deploy.
    await marketWork;
    httpServer.close();
    await db.disconnect();
    process.exit(0);
  });
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('[backend] fatal:', err);
  process.exit(1);
});
