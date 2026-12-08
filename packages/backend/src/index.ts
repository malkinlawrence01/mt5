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
import type { Database as IDatabase } from '@mt5/db';
import type { Tick, Instrument, Candle } from '@mt5/shared';

const PORT = Number(process.env.PORT || 4000);
const WS_PORT = Number(process.env.WS_PORT || 4001);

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

  const marketEngine = new MarketEngine({
    db,
    onTick: (tick: Tick) => {
      tickSnapshot.set(tick.symbol, tick);
      wsServer.publishTick(tick);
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

  // periodic account/position broadcast (equity, floating PL) to all clients
  setInterval(async () => {
    // refresh prices into positions then broadcast account snapshots for active accounts
    // lightweight: re-snapshot each account with current tick prices
    try {
      const accounts = await db.listAllAccounts({ limit: 1000 });
      if (accounts) {
        for (const acc of accounts.data) {
          if (acc.status !== 'active') continue;
          const positions = await db.getPositionsByAccount(acc.id, { status: 'open' });
          const { calculateAccount } = await import('./calc.js');
          const snapshot = calculateAccount(acc, positions, instrumentMap, 1);
          wsServer.publishAccount(acc.userId, { id: acc.id, ...snapshot, balance: acc.balance });
        }
      }
    } catch {
      // ignore broadcast errors
    }
  }, 2000);

  // stop hooks
  process.on('SIGTERM', async () => {
    await marketEngine.stopAll();
    await db.disconnect();
    httpServer.close();
    process.exit(0);
  });
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('[backend] fatal:', err);
  process.exit(1);
});
