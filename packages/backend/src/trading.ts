/**
 * Demo trading engine.
 *
 * All execution decisions are made server-side. The frontend never decides the
 * authoritative result. Every financial mutation runs inside a database
 * transaction. Orders support idempotency keys to prevent duplicate execution.
 */

import type {
  Order, Position, Deal, Instrument, Tick, DemoAccount,
  PlaceOrderInput, ModifyPositionInput, ClosePositionInput, OrderExecution,
  OrderDirection, OrderStatus,
} from '@mt5/shared';
import { ORDER_EXECUTION, ORDER_STATUS, POSITION_STATUS, LEDGER_TYPE } from '@mt5/shared';
import type { Database } from '@mt5/db';
import {
  calculateAccount, marginRequired, validateVolume, roundCurrency,
  commissionFor,
} from './calc.js';

export type PriceProvider = (symbol: string) => { bid: number; ask: number } | null;

const DEFAULT_SLIPPAGE = 0.00002;

export class TradingEngine {
  private db: Database;
  private price: PriceProvider;
  private account: DemoAccount;
  private instruments: Map<string, Instrument>;
  private administratorId?: string;
  private quoteToAccountRate: number;

  constructor({
    db, price, account, instruments, administratorId, quoteToAccountRate = 1,
  }: {
    db: Database;
    price: PriceProvider;
    account: DemoAccount;
    instruments: Map<string, Instrument>;
    administratorId?: string;
    quoteToAccountRate?: number;
  }) {
    this.db = db;
    this.price = price;
    this.account = account;
    this.instruments = instruments;
    this.administratorId = administratorId;
    this.quoteToAccountRate = quoteToAccountRate;
  }

  async refreshAccountFromDb(): Promise<void> {
    const fresh = await this.db.getAccount(this.account.id);
    if (fresh) this.account = fresh;
  }

  // ========================================================================
  // Place order (market or pending)
  // ========================================================================
  async placeOrder(input: PlaceOrderInput): Promise<{ order: Order; position?: Position; error?: string }> {
    await this.refreshAccountFromDb();
    const account = this.account;

    if (account.status !== 'active') {
      return { error: 'Account is not active', order: this.rejectedOrder(input) };
    }

    const instrument = this.instruments.get(input.symbol);
    if (!instrument) {
      return { error: 'Unknown instrument', order: this.rejectedOrder(input) };
    }
    if (!instrument.isTradeable || instrument.priceSource === 'disabled') {
      return { error: 'Instrument is not tradeable', order: this.rejectedOrder(input) };
    }

    const volCheck = validateVolume(input.volume, instrument, account.maxVolume);
    if (!volCheck.ok) {
      return { error: volCheck.error, order: this.rejectedOrder(input) };
    }

    const tick = this.price(input.symbol);
    if (!tick) {
      return { error: 'No price available for symbol', order: this.rejectedOrder(input) };
    }

    const isBuy = input.direction === 'buy';
    const basePrice = isBuy ? tick.ask : tick.bid;
    let executionPrice = input.price ?? basePrice;

    if (input.type === 'market' || input.execution === ORDER_EXECUTION.MARKET) {
      executionPrice = this.applySlippage(basePrice, input.direction);
    }

    if (input.type === 'pending') {
      if (input.execution === ORDER_EXECUTION.BUY_LIMIT && executionPrice >= tick.ask) {
        return { error: 'Buy Limit must be below current ask', order: this.rejectedOrder(input) };
      }
      if (input.execution === ORDER_EXECUTION.SELL_LIMIT && executionPrice <= tick.bid) {
        return { error: 'Sell Limit must be above current bid', order: this.rejectedOrder(input) };
      }
      if (input.execution === ORDER_EXECUTION.BUY_STOP && executionPrice <= tick.bid) {
        return { error: 'Buy Stop must be above current bid', order: this.rejectedOrder(input) };
      }
      if (input.execution === ORDER_EXECUTION.SELL_STOP && executionPrice >= tick.ask) {
        return { error: 'Sell Stop must be below current ask', order: this.rejectedOrder(input) };
      }
    }

    if (input.stopLoss != null) {
      if (isBuy && input.stopLoss >= executionPrice) {
        return { error: 'Stop Loss must be below entry for buy', order: this.rejectedOrder(input) };
      }
      if (!isBuy && input.stopLoss <= executionPrice) {
        return { error: 'Stop Loss must be above entry for sell', order: this.rejectedOrder(input) };
      }
    }
    if (input.takeProfit != null) {
      if (isBuy && input.takeProfit <= executionPrice) {
        return { error: 'Take Profit must be above entry for buy', order: this.rejectedOrder(input) };
      }
      if (!isBuy && input.takeProfit >= executionPrice) {
        return { error: 'Take Profit must be below entry for sell', order: this.rejectedOrder(input) };
      }
    }

    const requiredMargin = marginRequired(input.volume, executionPrice, instrument, account.leverage, this.quoteToAccountRate);
    const freeMargin = account.freeMargin ?? account.equity - account.usedMargin;
    if (requiredMargin > freeMargin + 1e-9) {
      return { error: 'Insufficient free margin', order: this.rejectedOrder(input) };
    }

    let order: Order | undefined;
    let position: Position | undefined;

    try {
      await this.db.transaction(async () => {
        order = await this.createOrderRecord(input, executionPrice, requiredMargin);

        if (input.type === 'market' || input.execution === ORDER_EXECUTION.MARKET) {
          position = await this.openPosition(order, executionPrice);
          await this.applyMarginAndLedger(order, position, requiredMargin);
          await this.db.updateOrder(order.id, { status: ORDER_STATUS.FILLED, updatedAt: Date.now() } as any);
        } else {
          await this.db.updateOrder(order.id, { status: ORDER_STATUS.PENDING, updatedAt: Date.now() } as any);
        }
      });
    } catch (e) {
      return { error: `Execution failed: ${(e as Error).message}`, order: this.rejectedOrder(input) };
    }

    if (!order) throw new Error('Order was not created');
    await this.refreshAccountSnapshot();
    return { order, position };
  }

  // ========================================================================
  // Modify position (SL/TP)
  // ========================================================================
  async modifyPosition(input: ModifyPositionInput): Promise<{ position: Position | null; error?: string }> {
    if (this.account.status !== 'active') return { position: null, error: 'Account not active' };

    const position = await this.db.getPosition(input.positionId);
    if (!position) return { position: null, error: 'Position not found' };
    if (position.accountId !== this.account.id) return { position: null, error: 'Unauthorized' };
    if (position.status !== 'open') return { position: null, error: 'Position is not open' };

    const patch: Partial<Position> = {};
    if (input.stopLoss != null) patch.stopLoss = input.stopLoss;
    if (input.takeProfit != null) patch.takeProfit = input.takeProfit;

    const updated = await this.db.updatePosition(input.positionId, patch);
    await this.refreshAccountSnapshot();
    return { position: updated, error: undefined };
  }

  // ========================================================================
  // Close position (full or partial)
  // ========================================================================
  async closePosition(input: ClosePositionInput): Promise<{ position: Position | null; deal?: Deal; error?: string }> {
    if (this.account.status !== 'active') return { position: null, error: 'Account not active' };

    const position = await this.db.getPosition(input.positionId);
    if (!position) return { position: null, error: 'Position not found' };
    if (position.accountId !== this.account.id) return { position: null, error: 'Unauthorized' };
    if (position.status !== 'open') return { position: null, error: 'Position is not open' };

    const instrument = this.instruments.get(position.symbol);
    if (!instrument) return { position: null, error: 'Instrument not found' };

    const tick = this.price(position.symbol);
    if (!tick) return { position: null, error: 'No price available' };

    const isBuy = position.direction === 'buy';
    const closePrice = isBuy ? tick.bid : tick.ask;

    const closeVolume = input.volume ?? position.volume;
    if (!closeVolume || closeVolume <= 0 || closeVolume > position.volume) {
      return { position: null, error: 'Invalid close volume' };
    }
    const isPartial = closeVolume < position.volume;

    const size = closeVolume * (instrument.contractSize || 100000);
    const gross = isBuy ? (closePrice - position.openPrice) * size : (position.openPrice - closePrice) * size;
    const commission = commissionFor(closeVolume, instrument);
    const netProfit = roundCurrency(gross - commission);

    let updatedPosition: Position | null = null;
    let deal: Deal | undefined;

    try {
      await this.db.transaction(async () => {
        deal = await this.db.createDeal({
          id: undefined,
          accountId: this.account.id,
          positionId: position.id,
          orderId: undefined,
          symbol: position.symbol,
          direction: position.direction,
          entryPrice: position.openPrice,
          exitPrice: closePrice,
          volume: closeVolume,
          profit: netProfit,
          commission,
          swap: 0,
          openedAt: position.openedAt,
          closedAt: Date.now(),
          type: position.direction,
        });

        if (isPartial) {
          const newVolume = roundCurrency(position.volume - closeVolume);
          const marginUsed = roundCurrency(position.usedMargin * (newVolume / position.volume));
          await this.db.updatePosition(input.positionId, {
            volume: newVolume,
            profit: roundCurrency(position.profit + netProfit),
            usedMargin: marginUsed,
            status: POSITION_STATUS.PARTIAL,
          } as any);
          updatedPosition = await this.db.getPosition(input.positionId);
          await this.creditLedger(netProfit, `Partial close ${position.symbol} ${position.direction}`, position.id, 'partial_close');
          await this.db.upsertAccountSnapshot({
            id: this.account.id,
            balance: roundCurrency(this.account.balance + netProfit),
            realisedPL: roundCurrency(this.account.realisedPL + netProfit),
            lastTradeAt: Date.now(),
          } as any);
        } else {
          await this.db.closePosition(input.positionId, {
            closePrice, closeProfit: netProfit, commission, swap: 0,
          } as any);
          updatedPosition = await this.db.getPosition(input.positionId);
          await this.creditLedger(netProfit, `Close ${position.symbol} ${position.direction}`, position.id, 'close');
          await this.db.upsertAccountSnapshot({
            id: this.account.id,
            balance: roundCurrency(this.account.balance + netProfit),
            realisedPL: roundCurrency(this.account.realisedPL + netProfit),
            usedMargin: roundCurrency((this.account.usedMargin ?? 0) - position.usedMargin),
            lastTradeAt: Date.now(),
          } as any);
        }
      });
    } catch (e) {
      return { position: null, error: `Close failed: ${(e as Error).message}` };
    }

    await this.refreshAccountSnapshot();
    return { position: updatedPosition, deal };
  }

  // ========================================================================
  // Cancel pending order
  // ========================================================================
  async cancelOrder(orderId: string): Promise<{ ok: boolean; error?: string }> {
    const order = await this.db.getOrder(orderId);
    if (!order) return { ok: false, error: 'Order not found' };
    if (order.accountId !== this.account.id) return { ok: false, error: 'Unauthorized' };
    if (order.status !== ORDER_STATUS.PENDING && order.status !== ORDER_STATUS.NEW) {
      return { ok: false, error: 'Order cannot be cancelled' };
    }
    await this.db.updateOrder(orderId, { status: ORDER_STATUS.CANCELLED, updatedAt: Date.now() } as any);
    await this.refreshAccountSnapshot();
    return { ok: true };
  }

  // ========================================================================
  // Activate pending orders when price touches (market loop)
  // ========================================================================
  async checkPendingActivations(tick: Tick): Promise<Order[]> {
    const orders = await this.db.getOrdersByAccount(this.account.id, { status: ORDER_STATUS.PENDING, symbol: tick.symbol });
    const activated: Order[] = [];

    for (const order of orders) {
      let shouldActivate = false;
      if (order.execution === ORDER_EXECUTION.BUY_LIMIT && tick.ask <= order.price) shouldActivate = true;
      if (order.execution === ORDER_EXECUTION.SELL_LIMIT && tick.bid >= order.price) shouldActivate = true;
      if (order.execution === ORDER_EXECUTION.BUY_STOP && tick.bid >= order.price) shouldActivate = true;
      if (order.execution === ORDER_EXECUTION.SELL_STOP && tick.ask <= order.price) shouldActivate = true;
      if (!shouldActivate) continue;

      const instrument = this.instruments.get(order.symbol);
      if (!instrument) continue;

      const isBuy = order.direction === 'buy';
      const base = isBuy ? tick.ask : tick.bid;
      let execPrice = this.applySlippage(base, order.direction);

      const required = marginRequired(order.volume, execPrice, instrument, this.account.leverage, this.quoteToAccountRate);
      const freeMargin = this.account.freeMargin ?? this.account.equity - this.account.usedMargin;
      if (required > freeMargin + 1e-9) {
        await this.db.updateOrder(order.id, { status: ORDER_STATUS.REJECTED, updatedAt: Date.now() } as any);
        continue;
      }

      try {
        await this.db.transaction(async () => {
          const position = await this.openPosition(order, execPrice);
          await this.applyMarginAndLedger(order, position, required);
          await this.db.updateOrder(order.id, {
            status: ORDER_STATUS.FILLED, activatedAt: Date.now(), updatedAt: Date.now(),
          } as any);
        });
        const act = await this.db.getOrder(order.id);
        if (act) activated.push(act);
      } catch {
        await this.db.updateOrder(order.id, { status: ORDER_STATUS.REJECTED, updatedAt: Date.now() } as any);
      }
    }

    if (activated.length) await this.refreshAccountSnapshot();
    return activated;
  }

  // ========================================================================
  // Check SL/TP for open positions (market loop)
  // ========================================================================
  async checkStopLevels(tick: Tick): Promise<{ closed: Position[] }> {
    const positions = await this.db.getPositionsByAccount(this.account.id, { status: 'open', symbol: tick.symbol });
    const closed: Position[] = [];

    for (const position of positions) {
      const instrument = this.instruments.get(position.symbol);
      if (!instrument) continue;
      const isBuy = position.direction === 'buy';
      const current = isBuy ? tick.bid : tick.ask;

      let hit = false;
      if (position.stopLoss != null) {
        if (isBuy && current <= position.stopLoss) hit = true;
        if (!isBuy && current >= position.stopLoss) hit = true;
      }
      if (!hit && position.takeProfit != null) {
        if (isBuy && current >= position.takeProfit) hit = true;
        if (!isBuy && current <= position.takeProfit) hit = true;
      }
      if (!hit) continue;

      const closePrice = (position.stopLoss != null &&
        ((isBuy && current <= position.stopLoss) || (!isBuy && current >= position.stopLoss)))
        ? position.stopLoss : (position.takeProfit ?? current);

      const res = await this.closePosition({ positionId: position.id, accountId: this.account.id });
      if (res.position) closed.push(res.position);
    }

    return { closed };
  }

  // ========================================================================
  // internals
  // ========================================================================
  private applySlippage(price: number, direction: OrderDirection): number {
    return direction === 'buy' ? price + DEFAULT_SLIPPAGE : price - DEFAULT_SLIPPAGE;
  }

  private rejectedOrder(input: PlaceOrderInput): Order {
    return {
      id: '', accountId: input.accountId, symbol: input.symbol, type: input.type,
      execution: input.execution, direction: input.direction, volume: input.volume,
      price: input.price ?? 0, status: ORDER_STATUS.REJECTED, filledVolume: 0,
      commission: 0, createdAt: Date.now(), updatedAt: Date.now(),
    } as any;
  }

  private async createOrderRecord(input: PlaceOrderInput, executionPrice: number, requiredMargin: number): Promise<Order> {
    const instrument = this.instruments.get(input.symbol)!;
    const order = {
      id: undefined, accountId: input.accountId, symbol: input.symbol, type: input.type,
      execution: input.execution, direction: input.direction, volume: input.volume,
      price: executionPrice, stopLoss: input.stopLoss, takeProfit: input.takeProfit,
      expiry: input.expiry, status: ORDER_STATUS.NEW, filledVolume: 0,
      averagePrice: undefined, commission: commissionFor(input.volume, instrument),
      createdAt: Date.now(), updatedAt: Date.now(), idempotencyKey: input.idempotencyKey,
    } as any;
    return this.db.createOrder(order);
  }

  private async openPosition(order: Order, executionPrice: number): Promise<Position> {
    const instrument = this.instruments.get(order.symbol)!;
    const usedMargin = marginRequired(order.volume, executionPrice, instrument, this.account.leverage, this.quoteToAccountRate);
    const position = {
      id: undefined, accountId: this.account.id, symbol: order.symbol, direction: order.direction,
      volume: order.volume, openPrice: executionPrice, currentPrice: executionPrice,
      stopLoss: order.stopLoss, takeProfit: order.takeProfit, profit: 0,
      commission: order.commission, swap: 0, usedMargin, status: POSITION_STATUS.OPEN,
      openedAt: Date.now(), updatedAt: Date.now(),
    } as any;
    return this.db.createPosition(position);
  }

  private async applyMarginAndLedger(order: Order, position: Position, requiredMargin: number): Promise<void> {
    if (order.commission > 0) {
      await this.db.createLedgerEntry({
        accountId: this.account.id, type: LEDGER_TYPE.COMMISSION, amount: -order.commission,
        balanceAfter: roundCurrency(this.account.balance - order.commission),
        description: `Commission ${order.symbol}`, referenceId: order.id,
        createdBy: this.administratorId, reason: 'commission', createdAt: Date.now(),
      } as any);
    }
    await this.db.upsertAccountSnapshot({
      id: this.account.id, usedMargin: roundCurrency((this.account.usedMargin ?? 0) + requiredMargin),
      balance: roundCurrency(this.account.balance - (order.commission ?? 0)),
      lastTradeAt: Date.now(),
    } as any);
  }

  private async creditLedger(amount: number, description: string, referenceId: string, reason: string): Promise<void> {
    await this.db.createLedgerEntry({
      accountId: this.account.id,
      type: amount >= 0 ? LEDGER_TYPE.TRADE_PROFIT : LEDGER_TYPE.TRADE_LOSS,
      amount,
      balanceAfter: roundCurrency(this.account.balance + this.account.realisedPL + amount),
      description, referenceId, createdBy: this.administratorId, reason, createdAt: Date.now(),
    } as any);
  }

  private async refreshAccountSnapshot(): Promise<void> {
    const positions = await this.db.getPositionsByAccount(this.account.id, { status: 'open' });
    const snapshot = calculateAccount(this.account, positions, this.instruments, this.quoteToAccountRate);
    await this.db.upsertAccountSnapshot({
      id: this.account.id, equity: snapshot.equity, usedMargin: snapshot.usedMargin,
      freeMargin: snapshot.freeMargin, marginLevel: snapshot.marginLevel ?? null, floatingPL: snapshot.floatingPL,
    });
  }
}
