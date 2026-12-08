/**
 * Express API for the MT5 Demo Simulator backend.
 *
 * Routes are grouped by domain. Authentication is JWT Bearer. Admin routes
 * require the admin role (enforced in backend, never trusted from frontend).
 */

import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import type { Database } from '@mt5/db';
import { TradingEngine } from './trading.js';
import type { PriceProvider } from './trading.js';
import { authenticate } from './auth.js';
import {
  validateRegister, validateLogin, validatePlaceOrder, validateCreateAccount,
  validateBalanceAdjustment, validateInstrumentSpec, validatePagination,
  LEDGER_TYPE,
} from '@mt5/shared';
import type { DemoAccount, Instrument, OrderStatus, PlaceOrderInput } from '@mt5/shared';
import { roundCurrency } from './calc.js';

export function createApp(db: Database, priceProvider: PriceProvider, adminEmails: Set<string>): express.Application {
  const app = express();

  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json());

  // ---------- auth helper ----------
  const requireAuth = (req: Request, res: Response, next: NextFunction) => {
    const payload = authenticate(req);
    if (!payload) return res.status(401).json({ error: 'Unauthorized' });
    (req as any).auth = payload;
    next();
  };

  const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
    const payload = (req as any).auth as { role?: string } | undefined;
    if (!payload || payload.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }
    next();
  };

  const getAccountEngine = async (accountId: string, userId: string) => {
    const account = await db.getAccount(accountId);
    if (!account) throw new Error('Account not found');
    if (account.userId !== userId) throw new Error('Unauthorized');
    const instruments = new Map<string, Instrument>();
    for (const inst of await db.listInstruments()) instruments.set(inst.symbol, inst);
    return new TradingEngine({ db, price: priceProvider, account, instruments });
  };

  // ========================================================================
  // Auth
  // ========================================================================
  app.post('/auth/register', async (req, res) => {
    if (!validateRegister(req.body)) return res.status(400).json({ error: 'Invalid registration data' });
    const { email, password, fullName } = req.body as { email: string; password: string; fullName?: string };
    const existing = await db.getUserByEmail(email);
    if (existing) return res.status(409).json({ error: 'Email already registered' });
    const { hashPassword } = await import('./auth.js');
    const passwordHash = await hashPassword(password);
    const user = await db.createUser({ id: crypto.randomUUID(), email, passwordHash, fullName });
    await db.upsertProfile({ userId: user.id, fullName: fullName ?? null } as any);
    return res.status(201).json({ user: { id: user.id, email: user.email, role: user.role } });
  });

  app.post('/auth/login', async (req, res) => {
    if (!validateLogin(req.body)) return res.status(400).json({ error: 'Invalid login data' });
    const { email, password } = req.body as { email: string; password: string };
    const user = await db.getUserByEmail(email);
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });
    const { comparePassword, generateAccessToken, generateRefreshToken } = await import('./auth.js');
    const creds = await db.getUserCredentials(email);
    if (!creds) return res.status(401).json({ error: 'Invalid credentials' });
    const ok = await comparePassword(password, creds.passwordHash);
    if (!ok) return res.status(401).json({ error: 'Invalid credentials' });
    const payload = { userId: user.id, email: user.email, role: user.role };
    return res.json({ accessToken: generateAccessToken(payload), refreshToken: generateRefreshToken(payload), user: payload });
  });

  app.post('/auth/refresh', (req, res) => {
    const { refreshToken } = req.body as { refreshToken?: string };
    if (!refreshToken) return res.status(400).json({ error: 'Refresh token required' });
    const { verifyRefreshToken, generateAccessToken, generateRefreshToken } = require('./auth');
    const payload = verifyRefreshToken(refreshToken);
    if (!payload) return res.status(401).json({ error: 'Invalid refresh token' });
    return res.json({ accessToken: generateAccessToken(payload), refreshToken: generateRefreshToken(payload) });
  });

  app.get('/auth/me', requireAuth, async (req, res) => {
    const payload = (req as any).auth as { userId: string };
    const user = await db.getUserById(payload.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    const profile = await db.getProfile(user.id);
    return res.json({ user: { id: user.id, email: user.email, role: user.role, isActive: user.isActive }, profile });
  });

  // ========================================================================
  // Accounts (current user)
  // ========================================================================
  app.get('/accounts', requireAuth, async (req, res) => {
    const payload = (req as any).auth as { userId: string };
    const accounts = await db.listAccountsByUser(payload.userId);
    return res.json({ accounts });
  });

  app.post('/accounts', requireAuth, async (req, res) => {
    const payload = (req as any).auth as { userId: string };
    if (!validateCreateAccount(req.body)) return res.status(400).json({ error: 'Invalid account data' });
    const account = await db.createAccount({ ...req.body, userId: payload.userId } as any);
    return res.status(201).json({ account });
  });

  app.get('/accounts/:id', requireAuth, async (req, res) => {
    const payload = (req as any).auth as { userId: string };
    const account = await db.getAccount(req.params.id);
    if (!account) return res.status(404).json({ error: 'Account not found' });
    if (account.userId !== payload.userId) return res.status(403).json({ error: 'Unauthorized' });
    return res.json({ account });
  });

  app.patch('/accounts/:id', requireAuth, async (req, res) => {
    const payload = (req as any).auth as { userId: string };
    const account = await db.getAccount(req.params.id);
    if (!account) return res.status(404).json({ error: 'Account not found' });
    if (account.userId !== payload.userId) return res.status(403).json({ error: 'Unauthorized' });
    const updated = await db.updateAccount(req.params.id, req.body as any);
    return res.json({ account: updated });
  });

  // ========================================================================
  // Instruments
  // ========================================================================
  app.get('/instruments', async (req, res) => {
    const instruments = await db.listInstruments();
    return res.json({ instruments });
  });

  app.get('/instruments/:id', async (req, res) => {
    const instrument = await db.getInstrument(req.params.id);
    if (!instrument) return res.status(404).json({ error: 'Instrument not found' });
    return res.json({ instrument });
  });

  app.get('/instruments/symbol/:symbol', async (req, res) => {
    const instrument = await db.getInstrumentBySymbol(req.params.symbol);
    if (!instrument) return res.status(404).json({ error: 'Instrument not found' });
    return res.json({ instrument });
  });

  // ========================================================================
  // Market data
  // ========================================================================
  app.get('/market/tick/:symbol', async (req, res) => {
    const tick = await db.getLatestTick(req.params.symbol);
    if (!tick) return res.status(404).json({ error: 'No price available' });
    return res.json({ tick });
  });

  app.get('/market/ticks', async (req, res) => {
    const symbols = (req.query.symbols as string | undefined)?.split(',') ?? [];
    const ticks = await db.getLatestTicks(symbols.length ? symbols : []);
    return res.json({ ticks: Object.fromEntries(ticks) });
  });

  app.get('/market/candles', async (req, res) => {
    const { symbol, timeframe, from, to, limit } = req.query as { symbol?: string; timeframe?: string; from?: string; to?: string; limit?: string };
    if (!symbol || !timeframe) return res.status(400).json({ error: 'symbol and timeframe required' });
    const fromNum = from ? Number(from) : Date.now() - 7 * 24 * 60 * 60 * 1000;
    const toNum = to ? Number(to) : Date.now();
    const candles = await db.getCandles(symbol, timeframe, fromNum, toNum, limit ? Number(limit) : undefined);
    return res.json({ candles });
  });

  app.get('/market/status/:symbol', async (req, res) => {
    const instrument = await db.getInstrumentBySymbol(req.params.symbol);
    if (!instrument) return res.status(404).json({ error: 'Instrument not found' });
    return res.json({ symbol: req.params.symbol, source: instrument.priceSource, providerId: instrument.providerId, tradeable: instrument.isTradeable });
  });

  // ========================================================================
  // Trading
  // ========================================================================
  app.post('/orders', requireAuth, async (req, res) => {
    const payload = (req as any).auth as { userId: string };
    if (!validatePlaceOrder(req.body)) return res.status(400).json({ error: 'Invalid order data' });
    const { accountId, ...rest } = req.body as PlaceOrderInput & { accountId: string };
    const account = await db.getAccount(accountId);
    if (!account) return res.status(404).json({ error: 'Account not found' });
    if (account.userId !== payload.userId) return res.status(403).json({ error: 'Unauthorized' });
    const instruments = new Map<string, Instrument>();
    for (const inst of await db.listInstruments()) instruments.set(inst.symbol, inst);
    const engine = new TradingEngine({ db, price: priceProvider, account, instruments });
    const result = await engine.placeOrder({ ...rest, accountId });
    if (result.error) return res.status(400).json({ error: result.error, order: result.order });
    return res.status(201).json({ order: result.order, position: result.position });
  });

  app.get('/orders', requireAuth, async (req, res) => {
    const payload = (req as any).auth as { userId: string };
    const accountId = req.query.accountId as string | undefined;
    if (!accountId) return res.status(400).json({ error: 'accountId required' });
    const account = await db.getAccount(accountId);
    if (!account || account.userId !== payload.userId) return res.status(403).json({ error: 'Unauthorized' });
    const status = req.query.status as string | undefined;
    const symbol = req.query.symbol as string | undefined;
    const orders = await db.getOrdersByAccount(accountId, { status, symbol, limit: 100 });
    return res.json({ orders });
  });

  app.post('/orders/:id/cancel', requireAuth, async (req, res) => {
    const payload = (req as any).auth as { userId: string };
    const order = await db.getOrder(req.params.id);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    if (order.accountId) {
      const account = await db.getAccount(order.accountId);
      if (!account || account.userId !== payload.userId) return res.status(403).json({ error: 'Unauthorized' });
    }
    const result = await db.getAccount(order.accountId).then((acc) => {
      const engines = new TradingEngine({ db, price: priceProvider, account: acc!, instruments: new Map() });
      return engines.cancelOrder(req.params.id);
    });
    if (!result.ok) return res.status(400).json({ error: result.error });
    return res.json({ ok: true });
  });

  app.get('/positions', requireAuth, async (req, res) => {
    const payload = (req as any).auth as { userId: string };
    const accountId = req.query.accountId as string | undefined;
    if (!accountId) return res.status(400).json({ error: 'accountId required' });
    const account = await db.getAccount(accountId);
    if (!account || account.userId !== payload.userId) return res.status(403).json({ error: 'Unauthorized' });
    const positions = await db.getPositionsByAccount(accountId, { status: 'open', symbol: req.query.symbol as string | undefined });
    return res.json({ positions });
  });

  app.post('/positions/:id/modify', requireAuth, async (req, res) => {
    const payload = (req as any).auth as { userId: string };
    const position = await db.getPosition(req.params.id);
    if (!position) return res.status(404).json({ error: 'Position not found' });
    const account = await db.getAccount(position.accountId);
    if (!account || account.userId !== payload.userId) return res.status(403).json({ error: 'Unauthorized' });
    const instruments = new Map<string, Instrument>();
    for (const inst of await db.listInstruments()) instruments.set(inst.symbol, inst);
    const engine = new TradingEngine({ db, price: priceProvider, account, instruments });
    const result = await engine.modifyPosition({ positionId: req.params.id, ...req.body } as any);
    if (result.error) return res.status(400).json({ error: result.error });
    return res.json({ position: result.position });
  });

  app.post('/positions/:id/close', requireAuth, async (req, res) => {
    const payload = (req as any).auth as { userId: string };
    const position = await db.getPosition(req.params.id);
    if (!position) return res.status(404).json({ error: 'Position not found' });
    const account = await db.getAccount(position.accountId);
    if (!account || account.userId !== payload.userId) return res.status(403).json({ error: 'Unauthorized' });
    const instruments = new Map<string, Instrument>();
    for (const inst of await db.listInstruments()) instruments.set(inst.symbol, inst);
    const engine = new TradingEngine({ db, price: priceProvider, account, instruments });
    const result = await engine.closePosition({ positionId: req.params.id, ...req.body } as any);
    if (result.error) return res.status(400).json({ error: result.error });
    return res.json({ position: result.position, deal: result.deal });
  });

  // ========================================================================
  // History
  // ========================================================================
  app.get('/history/deals', requireAuth, async (req, res) => {
    const payload = (req as any).auth as { userId: string };
    const accountId = req.query.accountId as string | undefined;
    if (!accountId) return res.status(400).json({ error: 'accountId required' });
    const account = await db.getAccount(accountId);
    if (!account || account.userId !== payload.userId) return res.status(403).json({ error: 'Unauthorized' });
    const filters: any = { ...req.query, accountId };
    const page = Number(req.query.page) || 1;
    const pageSize = Number(req.query.pageSize) || 50;
    const result = await db.getDealsByAccount(accountId, { ...filters, page, pageSize });
    return res.json(result);
  });

  app.get('/history/ledger', requireAuth, async (req, res) => {
    const payload = (req as any).auth as { userId: string };
    const accountId = req.query.accountId as string | undefined;
    if (!accountId) return res.status(400).json({ error: 'accountId required' });
    const account = await db.getAccount(accountId);
    if (!account || account.userId !== payload.userId) return res.status(403).json({ error: 'Unauthorized' });
    const entries = await db.getLedgerEntries(accountId, { limit: 100 });
    return res.json({ entries });
  });

  // ========================================================================
  // Settings
  // ========================================================================
  app.get('/settings', requireAuth, async (req, res) => {
    const payload = (req as any).auth as { userId: string };
    const accounts = await db.listAccountsByUser(payload.userId);
    const settings = await Promise.all(accounts.map((a) => db.getAccountSettings(a.id).then((s) => ({ accountId: a.id, settings: s }))));
    return res.json({ settings });
  });

  app.patch('/settings/:accountId', requireAuth, async (req, res) => {
    const payload = (req as any).auth as { userId: string };
    const account = await db.getAccount(req.params.accountId);
    if (!account || account.userId !== payload.userId) return res.status(403).json({ error: 'Unauthorized' });
    const settings = await db.upsertAccountSettings(req.params.accountId, req.body as any);
    return res.json({ settings });
  });

  // ========================================================================
  // Notifications
  // ========================================================================
  app.get('/notifications', requireAuth, async (req, res) => {
    const payload = (req as any).auth as { userId: string };
    const notifications = await db.listNotifications(payload.userId, { unreadOnly: req.query.unreadOnly === 'true', limit: 50 });
    return res.json({ notifications });
  });

  app.post('/notifications/:id/read', requireAuth, async (req, res) => {
    const payload = (req as any).auth as { userId: string };
    const ok = await db.markNotificationRead(req.params.id, payload.userId);
    return res.json({ ok });
  });

  // ========================================================================
  // Admin
  // ========================================================================
  app.get('/admin/stats', requireAuth, requireAdmin, async (req, res) => {
    const stats = await db.getStats();
    return res.json({ stats });
  });

  app.get('/admin/users', requireAuth, requireAdmin, async (req, res) => {
    const p = validatePagination(req.query);
    const result = await db.listUsers({ role: req.query.role as string, isActive: req.query.isActive === 'true' ? true : req.query.isActive === 'false' ? false : undefined, limit: p.pageSize, offset: (p.page - 1) * p.pageSize });
    return res.json(result);
  });

  app.get('/admin/accounts', requireAuth, requireAdmin, async (req, res) => {
    const p = validatePagination(req.query);
    const result = await db.listAllAccounts({ status: req.query.status as string, userId: req.query.userId as string, limit: p.pageSize, offset: (p.page - 1) * p.pageSize });
    return res.json(result);
  });

  app.post('/admin/accounts', requireAuth, requireAdmin, async (req, res) => {
    if (!validateCreateAccount(req.body)) return res.status(400).json({ error: 'Invalid account data' });
    const account = await db.createAccount(req.body as any);
    await db.createAuditLog({ administratorId: ((req as any).auth as { userId: string }).userId, action: 'create_account', targetType: 'demo_account', targetId: account.id, details: req.body } as any);
    return res.status(201).json({ account });
  });

  app.post('/admin/balance-adjustment', requireAuth, requireAdmin, async (req, res) => {
    if (!validateBalanceAdjustment(req.body)) return res.status(400).json({ error: 'Invalid adjustment data' });
    const { accountId, amount, reason, administratorId } = req.body as any;
    const account = await db.getAccount(accountId);
    if (!account) return res.status(404).json({ error: 'Account not found' });
    const newBalance = roundCurrency(account.balance + amount);
    await db.transaction(() => {
      db.upsertAccountSnapshot({ id: accountId, balance: newBalance, updatedAt: Date.now() } as any);
      db.createLedgerEntry({
        accountId, type: amount >= 0 ? LEDGER_TYPE.ADJUSTMENT : LEDGER_TYPE.ADJUSTMENT, amount,
        balanceAfter: newBalance, description: `Admin balance adjustment: ${reason}`, referenceId: undefined,
        createdBy: administratorId, reason, createdAt: Date.now(),
      } as any);
      db.createAuditLog({ administratorId, action: 'balance_adjustment', targetType: 'demo_account', targetId: accountId, details: { amount, reason, previousBalance: account.balance, newBalance } } as any);
    });
    const updated = await db.getAccount(accountId);
    return res.json({ account: updated });
  });

  app.patch('/admin/accounts/:id', requireAuth, requireAdmin, async (req, res) => {
    const account = await db.getAccount(req.params.id);
    if (!account) return res.status(404).json({ error: 'Account not found' });
    const updated = await db.updateAccount(req.params.id, req.body as any);
    await db.createAuditLog({ administratorId: ((req as any).auth as { userId: string }).userId, action: 'update_account', targetType: 'demo_account', targetId: req.params.id, details: req.body } as any);
    return res.json({ account: updated });
  });

  app.get('/admin/instruments', async (req, res) => {
    const instruments = await db.listInstruments();
    return res.json({ instruments });
  });

  app.post('/admin/instruments', requireAuth, requireAdmin, async (req, res) => {
    if (!validateInstrumentSpec(req.body)) return res.status(400).json({ error: 'Invalid instrument data' });
    const instrument = await db.createInstrument(req.body as any);
    await db.createAuditLog({ administratorId: ((req as any).auth as { userId: string }).userId, action: 'create_instrument', targetType: 'instrument', targetId: instrument.id, details: req.body } as any);
    return res.status(201).json({ instrument });
  });

  app.patch('/admin/instruments/:id', requireAuth, requireAdmin, async (req, res) => {
    const instrument = await db.updateInstrument(req.params.id, req.body as any);
    if (!instrument) return res.status(404).json({ error: 'Instrument not found' });
    await db.createAuditLog({ administratorId: ((req as any).auth as { userId: string }).userId, action: 'update_instrument', targetType: 'instrument', targetId: req.params.id, details: req.body } as any);
    return res.json({ instrument });
  });

  app.post('/admin/instruments/:id/feed', requireAuth, requireAdmin, async (req, res) => {
    const { source, providerId } = req.body as { source?: string; providerId?: string };
    if (!source) return res.status(400).json({ error: 'source required' });
    const instrument = await db.setInstrumentPriceSource(req.params.id, source, providerId);
    if (!instrument) return res.status(404).json({ error: 'Instrument not found' });
    await db.createAuditLog({ administratorId: ((req as any).auth as { userId: string }).userId, action: 'set_feed', targetType: 'instrument', targetId: req.params.id, details: { source, providerId } } as any);
    return res.json({ instrument });
  });

  app.get('/admin/audit-logs', requireAuth, requireAdmin, async (req, res) => {
    const logs = await db.listAuditLogs({ limit: 100 });
    return res.json({ logs });
  });

  // health
  app.get('/health', async (req, res) => {
    const health = await db.health();
    return res.json({ status: 'ok', ...health });
  });

  // error handler
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
