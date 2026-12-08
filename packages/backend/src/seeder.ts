/**
 * Seeder: creates default instruments and a default admin/demo user so the
 * platform is usable out of the box without external credentials.
 */

import type { Database } from '@mt5/db';
import { hashPassword } from './auth.js';
import { INSTRUMENT_CATEGORY, PRICE_SOURCE, DEFAULT_LEVERAGE, DEFAULT_STARTING_BALANCE, Instrument } from '@mt5/shared';

const INSTRUMENTS = [
  { symbol: 'EURUSD', name: 'Euro vs US Dollar', category: INSTRUMENT_CATEGORY.FOREX, baseCurrency: 'EUR', quoteCurrency: 'USD', pricePrecision: 5, digits: 5, contractSize: 100000, minVolume: 0.01, maxVolume: 100, volumeStep: 0.01, spread: 14, commission: 0, leverageMax: 500, description: 'Major forex pair (simulated)' },
  { symbol: 'GBPUSD', name: 'British Pound vs US Dollar', category: INSTRUMENT_CATEGORY.FOREX, baseCurrency: 'GBP', quoteCurrency: 'USD', pricePrecision: 5, digits: 5, contractSize: 100000, minVolume: 0.01, maxVolume: 100, volumeStep: 0.01, spread: 16, commission: 0, leverageMax: 500, description: 'Major forex pair (simulated)' },
  { symbol: 'USDJPY', name: 'US Dollar vs Japanese Yen', category: INSTRUMENT_CATEGORY.FOREX, baseCurrency: 'USD', quoteCurrency: 'JPY', pricePrecision: 3, digits: 3, contractSize: 100000, minVolume: 0.01, maxVolume: 100, volumeStep: 0.01, spread: 18, commission: 0, leverageMax: 500, description: 'Major forex pair (simulated)' },
  { symbol: 'XAUUSD', name: 'Gold vs US Dollar', category: INSTRUMENT_CATEGORY.GOLD, baseCurrency: 'XAU', quoteCurrency: 'USD', pricePrecision: 2, digits: 2, contractSize: 100, minVolume: 0.01, maxVolume: 500, volumeStep: 0.01, spread: 28, commission: 0, leverageMax: 200, description: 'Gold spot (simulated)' },
  { symbol: 'SP500', name: 'S&P 500 Index', category: INSTRUMENT_CATEGORY.INDICES, baseCurrency: 'USD', quoteCurrency: 'USD', pricePrecision: 2, digits: 2, contractSize: 10, minVolume: 0.1, maxVolume: 1000, volumeStep: 0.1, spread: 60, commission: 0, leverageMax: 100, description: 'US equity index (simulated)' },
  { symbol: 'NAS100', name: 'Nasdaq 100 Index', category: INSTRUMENT_CATEGORY.INDICES, baseCurrency: 'USD', quoteCurrency: 'USD', pricePrecision: 2, digits: 2, contractSize: 10, minVolume: 0.1, maxVolume: 1000, volumeStep: 0.1, spread: 80, commission: 0, leverageMax: 100, description: 'US tech index (simulated)' },
  { symbol: 'BTCUSD', name: 'Bitcoin vs US Dollar', category: INSTRUMENT_CATEGORY.CRYPTO, baseCurrency: 'BTC', quoteCurrency: 'USD', pricePrecision: 2, digits: 2, contractSize: 1, minVolume: 0.001, maxVolume: 100, volumeStep: 0.001, spread: 1500, commission: 0, leverageMax: 50, description: 'Cryptocurrency (simulated)' },
  { symbol: 'ETHUSD', name: 'Ethereum vs US Dollar', category: INSTRUMENT_CATEGORY.CRYPTO, baseCurrency: 'ETH', quoteCurrency: 'USD', pricePrecision: 2, digits: 2, contractSize: 1, minVolume: 0.01, maxVolume: 1000, volumeStep: 0.01, spread: 80, commission: 0, leverageMax: 50, description: 'Cryptocurrency (simulated)' },
  { symbol: 'SYNTH_VOL75', name: 'Volatility 75 Index', category: INSTRUMENT_CATEGORY.SYNTHETIC, baseCurrency: 'USD', quoteCurrency: 'USD', pricePrecision: 2, digits: 2, contractSize: 1, minVolume: 0.1, maxVolume: 1000, volumeStep: 0.1, spread: 40, commission: 0, leverageMax: 100, description: 'Synthetic index — independently simulated unless a provider supplies the real feed' },
];

export async function seed(db: Database): Promise<void> {
  // ensure default instruments
  const existing = await db.listInstruments();
  const existingSymbols = new Set(existing.map((i: Instrument) => i.symbol));
  for (const spec of INSTRUMENTS) {
    if (!existingSymbols.has(spec.symbol)) {
      await db.createInstrument(spec as any);
    }
  }

  // default admin user
  const adminEmail = process.env.ADMIN_EMAIL || 'admin@mt5demo.local';
  const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';
  let admin = await db.getUserByEmail(adminEmail);
  if (!admin) {
    const passwordHash = await hashPassword(adminPassword);
    admin = await db.createUser({ id: 'admin-00000000-0000-0000-0000-000000000001', email: adminEmail, passwordHash, fullName: 'System Administrator' });
    await db.updateUser(admin.id, { role: 'admin' } as any);
    await db.upsertProfile({ userId: admin.id, fullName: 'System Administrator', language: 'en', theme: 'dark', notificationsEnabled: true } as any);
    // eslint-disable-next-line no-console
    console.log(`[seed] admin created: ${adminEmail} / ${adminPassword}`);
  }

  // default demo user
  const demoEmail = process.env.DEMO_EMAIL || 'trader@mt5demo.local';
  const demoPassword = process.env.DEMO_PASSWORD || 'demo123';
  let demo = await db.getUserByEmail(demoEmail);
  if (!demo) {
    const passwordHash = await hashPassword(demoPassword);
    demo = await db.createUser({ id: 'user-00000000-0000-0000-0000-000000000002', email: demoEmail, passwordHash, fullName: 'Demo Trader' });
    await db.upsertProfile({ userId: demo.id, fullName: 'Demo Trader', language: 'en', theme: 'dark', notificationsEnabled: true } as any);

    // create a demo account
    await db.createAccount({
      userId: demo.id,
      name: 'Demo Account',
      currency: 'USD',
      leverage: DEFAULT_LEVERAGE,
      startingBalance: DEFAULT_STARTING_BALANCE,
      maxVolume: 100,
    });
    // eslint-disable-next-line no-console
    console.log(`[seed] demo user created: ${demoEmail} / ${demoPassword}`);
  }
}
