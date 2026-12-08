/**
 * Lightweight validation helpers. Kept dependency-free to avoid unnecessary
 * packages. Each validator returns { valid: boolean; errors: string[] }.
 */

import type {
  RegisterInput,
  LoginInput,
  PlaceOrderInput,
  CreateAccountInput,
  BalanceAdjustmentInput,
  InstrumentSpecificationInput,
  OrderExecution,
  OrderDirection,
  OrderType,
  Timeframe,
  PriceSource,
  InstrumentCategory,
} from './types.js';

export function validateEmail(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function validatePassword(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return value.length >= 8;
}

export function validateRegister(input: unknown): input is RegisterInput {
  if (!input || typeof input !== 'object') return false;
  const { email, password } = input as RegisterInput;
  return validateEmail(email) && validatePassword(password);
}

export function validateLogin(input: unknown): input is LoginInput {
  if (!input || typeof input !== 'object') return false;
  const { email, password } = input as LoginInput;
  return validateEmail(email) && typeof password === 'string' && password.length > 0;
}

export function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function validatePlaceOrder(input: unknown): input is PlaceOrderInput {
  if (!input || typeof input !== 'object') return false;
  const i = input as PlaceOrderInput;
  if (typeof i.accountId !== 'string' || !i.accountId) return false;
  if (typeof i.symbol !== 'string' || !i.symbol) return false;
  if (!Object.values(['market', 'pending'] as const).includes(i.type)) return false;
  if (
    !Object.values(['buy_limit', 'sell_limit', 'buy_stop', 'sell_stop', 'market'] as const).includes(
      i.execution,
    )
  ) {
    return false;
  }
  if (!Object.values(['buy', 'sell'] as const).includes(i.direction)) return false;
  if (!isPositiveNumber(i.volume)) return false;
  if (i.price !== undefined && !isNonNegativeNumber(i.price)) return false;
  if (i.stopLoss !== undefined && !isNonNegativeNumber(i.stopLoss)) return false;
  if (i.takeProfit !== undefined && !isNonNegativeNumber(i.takeProfit)) return false;
  return true;
}

export function validateCreateAccount(input: unknown): input is CreateAccountInput {
  if (!input || typeof input !== 'object') return false;
  const i = input as CreateAccountInput;
  if (typeof i.userId !== 'string' || !i.userId) return false;
  if (i.leverage !== undefined && !isPositiveNumber(i.leverage)) return false;
  if (i.startingBalance !== undefined && !isNonNegativeNumber(i.startingBalance)) return false;
  if (i.maxVolume !== undefined && !isPositiveNumber(i.maxVolume)) return false;
  return true;
}

export function validateBalanceAdjustment(input: unknown): input is BalanceAdjustmentInput {
  if (!input || typeof input !== 'object') return false;
  const i = input as BalanceAdjustmentInput;
  if (typeof i.accountId !== 'string' || !i.accountId) return false;
  if (typeof i.amount !== 'number' || !Number.isFinite(i.amount)) return false;
  if (typeof i.reason !== 'string' || !i.reason.trim()) return false;
  if (typeof i.administratorId !== 'string' || !i.administratorId) return false;
  return true;
}

export function validateInstrumentSpec(input: unknown): input is InstrumentSpecificationInput {
  if (!input || typeof input !== 'object') return false;
  const i = input as InstrumentSpecificationInput;
  if (typeof i.symbol !== 'string' || !i.symbol) return false;
  if (typeof i.name !== 'string' || !i.name) return false;
  if (!Object.values(['forex', 'gold', 'indices', 'crypto', 'synthetic']).includes(i.category))
    return false;
  if (!Object.values(['real', 'simulated', 'disabled']).includes(i.priceSource)) return false;
  if (!isPositiveNumber(i.pricePrecision) && i.pricePrecision !== 0) return false;
  if (!isPositiveNumber(i.contractSize)) return false;
  if (!isPositiveNumber(i.maxVolume)) return false;
  if (i.volumeStep !== undefined && !isPositiveNumber(i.volumeStep)) return false;
  return true;
}

export function validatePagination(input: unknown) {
  if (!input || typeof input !== 'object') return { page: 1, pageSize: 50 };
  const i = input as { page?: unknown; pageSize?: unknown };
  const page = typeof i.page === 'number' && i.page > 0 ? i.page : 1;
  const pageSize = typeof i.pageSize === 'number' && i.pageSize > 0 ? Math.min(i.pageSize, 200) : 50;
  return { page, pageSize };
}
