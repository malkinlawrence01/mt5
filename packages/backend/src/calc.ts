/**
 * Account calculation engine.
 *
 * Implements MT5-style account calculations with instrument-specific contract
 * specifications, leverage and (simplified) currency conversion.
 *
 * All math uses double-precision numbers rounded to the instrument's price
 * precision and to 2 decimals for currency amounts. For a production system
 * dealing with real money this layer would use a decimal library (e.g.
 * decimal.js / big.js); for a demo simulator this is sufficient and fully
 * testable.
 *
 * Formulas:
 *   Equity          = Balance + Floating P/L
 *   Free Margin     = Equity - Used Margin
 *   Margin Level    = Equity / Used Margin x 100   (0 when used margin is 0)
 *   Margin Required = (Volume x Contract Size x Price) / Leverage   (then
 *                     converted to account currency via rate)
 *   Floating P/L    = (ClosePrice - OpenPrice) x Volume x Contract Size   (buy)
 *                     (OpenPrice - ClosePrice) x Volume x Contract Size   (sell)
 */

import type { Instrument, Position, DemoAccount } from '@mt5/shared';
import { PRICE_PRECISION } from '@mt5/shared';

/** Round a value to the given number of decimal places. */
export function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

/** Round a currency amount to 2 decimals. */
export function roundCurrency(value: number): number {
  return roundTo(value, 2);
}

/** Price tick size for an instrument (1 / 10^digits). */
export function tickSize(instrument: Instrument): number {
  return Math.pow(10, -instrument.digits);
}

/** Contract size default fallback. */
export function contractSize(instrument: Instrument): number {
  return Number.isFinite(instrument.contractSize) && instrument.contractSize > 0
    ? instrument.contractSize
    : 100000;
}

/**
 * Margin required to open/maintain a position in the instrument's quote
 * currency, before conversion to account currency.
 */
export function marginRequiredRaw(
  volume: number,
  price: number,
  instrument: Instrument,
  leverage: number,
): number {
  const lev = leverage > 0 ? leverage : 1;
  const notional = volume * contractSize(instrument) * price;
  return notional / lev;
}

/**
 * Convert a quote-currency amount to the account currency.
 * This is a simplified single-rate conversion. In production each instrument
 * would resolve its quote currency against the account currency via a live FX
 * rate (e.g. USDJPY for a USD account trading GBPJPY).
 */
export function toAccountCurrency(amount: number, rate: number): number {
  if (!Number.isFinite(rate) || rate === 0) return amount;
  return amount * rate;
}

/**
 * Margin required for a volume at a price, converted to account currency.
 */
export function marginRequired(
  volume: number,
  price: number,
  instrument: Instrument,
  leverage: number,
  quoteToAccountRate: number = 1,
): number {
  return roundCurrency(toAccountCurrency(marginRequiredRaw(volume, price, instrument, leverage), quoteToAccountRate));
}

/**
 * Floating P/L for an open position at the current price, in the instrument's
 * quote currency (before account-currency conversion).
 */
export function floatingPLRaw(
  position: Position,
  currentPrice: number,
  instrument: Instrument,
): number {
  const size = position.volume * contractSize(instrument);
  if (position.direction === 'buy') {
    return (currentPrice - position.openPrice) * size;
  }
  return (position.openPrice - currentPrice) * size;
}

/**
 * Floating P/L converted to account currency.
 */
export function floatingPL(
  position: Position,
  currentPrice: number,
  instrument: Instrument,
  quoteToAccountRate: number = 1,
): number {
  return roundCurrency(toAccountCurrency(floatingPLRaw(position, currentPrice, instrument), quoteToAccountRate));
}

/**
 * Commission for a position volume.
 */
export function commissionFor(volume: number, instrument: Instrument): number {
  const cs = contractSize(instrument);
  if (instrument.commissionType === 'per_lot') {
    return roundCurrency(volume * instrument.commission);
  }
  if (instrument.commissionType === 'per_trade') {
    return roundCurrency(instrument.commission);
  }
  return 0;
}

/**
 * Swap for holding a position one day (simulated).
 */
export function swapFor(volume: number, instrument: Instrument, direction: 'buy' | 'sell'): number {
  const swap = direction === 'buy' ? instrument.longSwap : instrument.shortSwap;
  if (instrument.swapType === 'none' || !swap) return 0;
  const size = volume * contractSize(instrument);
  if (instrument.swapType === 'percent') {
    return roundCurrency((swap / 100) * size);
  }
  // points: swap in points x tick value x volume
  const tick = tickSize(instrument);
  return roundCurrency(swap * tick * size);
}

/**
 * Compute the full account snapshot given an account, its open positions and
 * the instruments map keyed by symbol. quoteToAccountRate defaults to 1 (quote
 * currency == account currency).
 */
export interface AccountSnapshot {
  balance: number;
  equity: number;
  usedMargin: number;
  freeMargin: number;
  marginLevel: number | null;
  floatingPL: number;
  realisedPL: number;
  marginByPosition: Record<string, number>;
}

export function calculateAccount(
  account: DemoAccount,
  positions: Position[],
  instruments: Map<string, Instrument>,
  quoteToAccountRate: number = 1,
): AccountSnapshot {
  const balance = roundCurrency(account.balance);
  const realisedPL = roundCurrency(account.realisedPL);

  let totalFloatingPL = 0;
  let usedMargin = 0;
  const marginByPosition: Record<string, number> = {};

  const openPositions = positions.filter((p) => p.status === 'open');

  for (const pos of openPositions) {
    const instrument = instruments.get(pos.symbol);
    if (!instrument) continue;

    const currentPrice = pos.currentPrice ?? pos.openPrice;
    const pl = floatingPL(pos, currentPrice, instrument, quoteToAccountRate);
    totalFloatingPL += pl;

    const mr = marginRequired(pos.volume, currentPrice, instrument, account.leverage, quoteToAccountRate);
    marginByPosition[pos.id] = mr;
    usedMargin += mr;

    // swap and commission reduce free margin / equity as costs
    totalFloatingPL -= swapFor(pos.volume, instrument, pos.direction);
    totalFloatingPL -= commissionFor(pos.volume, instrument);
  }

  totalFloatingPL = roundCurrency(totalFloatingPL);
  usedMargin = roundCurrency(usedMargin);

  // Realised P/L is already reflected in the running balance after each close.
  const equity = roundCurrency(balance + account.credit + totalFloatingPL);
  const freeMargin = roundCurrency(equity - usedMargin);
  const marginLevel = usedMargin > 0 ? roundTo((equity / usedMargin) * 100, 2) : null;

  return {
    balance,
    equity,
    usedMargin,
    freeMargin,
    marginLevel,
    floatingPL: totalFloatingPL,
    realisedPL,
    marginByPosition,
  };
}

/**
 * Check whether a proposed volume is valid for the instrument and account.
 */
export function validateVolume(
  volume: number,
  instrument: Instrument,
  maxVolumeOverride?: number,
): { ok: boolean; error?: string } {
  if (!Number.isFinite(volume) || volume <= 0) return { ok: false, error: 'Invalid volume' };
  const min = instrument.minVolume > 0 ? instrument.minVolume : 0.01;
  const max = maxVolumeOverride ?? instrument.maxVolume > 0 ? instrument.maxVolume : 100;
  const step = instrument.volumeStep > 0 ? instrument.volumeStep : 0.01;
  if (volume < min) return { ok: false, error: `Volume below minimum (${min})` };
  if (volume > max) return { ok: false, error: `Volume above maximum (${max})` };
  // step check: volume should be a multiple of step (within floating tolerance)
  const steps = volume / step;
  if (Math.abs(Math.round(steps) - steps) > 1e-9) {
    return { ok: false, error: `Volume must be a multiple of step (${step})` };
  }
  return { ok: true };
}
