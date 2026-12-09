/**
 * Typed REST client for the MT5 demo terminal.
 * The backend remains authoritative for quotes, orders and account calculations.
 */
const API_BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '');
let getToken: () => string | null = () => null;
export function setTokenProvider(fn: () => string | null) { getToken = fn; }
let isOnline = true;
export function isBackendOnline() { return isOnline; }

function headers(): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}
async function request<T>(input: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${input}`, { ...init, headers: { ...headers(), ...(init.headers as Record<string, string> | undefined) } });
  } catch {
    isOnline = false;
    throw new Error('Cannot reach the trading server. Check the backend connection and try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    isOnline = false;
    throw new Error((data as { error?: string })?.error ?? `Request failed (${response.status})`);
  }
  isOnline = true;
  return data as T;
}
export const api = {
  get: <T>(path: string) => request<T>(path, { method: 'GET' }),
  post: <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(body) }),
  patch: <T>(path: string, body: unknown) => request<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
};

export type Instrument = {
  id: string; symbol: string; name: string; category: string;
  pricePrecision: number; digits: number; tickSize: number; tickValue: number;
  contractSize: number; minVolume: number; maxVolume: number; volumeStep: number;
  spread: number; spreadPoints: number; commission: number; commissionType: string;
  longSwap: number; shortSwap: number; swapType: string; leverageMax: number;
  isTradeable: boolean; isVisible: boolean; isFavourite?: boolean;
  lastBid?: number; lastAsk?: number; lastUpdate?: number;
  dailyChange?: number; dailyChangePercent?: number;
};
export type Tick = { symbol: string; bid: number; ask: number; spread: number; timestamp: number; source: string };
export type Candle = { symbol: string; timeframe: string; open: number; high: number; low: number; close: number; volume: number; time: number };
export type Account = {
  id: string; userId: string; name: string; login: string; server: string;
  type: string; status: string; currency: string; leverage: number;
  balance: number; credit: number; equity: number; usedMargin: number;
  freeMargin: number; marginLevel: number | null; floatingPL: number;
  realisedPL: number; maxVolume: number; createdAt: number; updatedAt: number;
  lastTradeAt: number | null;
};
export type Order = {
  id: string; accountId: string; symbol: string; type: string; execution: string;
  direction: string; volume: number; price: number; stopLoss?: number;
  takeProfit?: number; status: string; filledVolume: number; averagePrice?: number;
  commission: number; createdAt: number; updatedAt: number;
};
export type Position = {
  id: string; accountId: string; symbol: string; direction: string;
  volume: number; openPrice: number; currentPrice: number; stopLoss?: number;
  takeProfit?: number; profit: number; commission: number; swap: number;
  usedMargin: number; status: string; openedAt: number; updatedAt: number;
};
export type Deal = {
  id: string; accountId: string; symbol: string; direction: string;
  entryPrice: number; exitPrice?: number; volume: number; profit: number;
  commission: number; swap: number; openedAt: number; closedAt?: number; type: string;
};
export type LedgerEntry = { id: string; accountId: string; type: string; amount: number; balanceAfter: number; description: string; reason?: string; createdAt: number };

export const market = {
  instruments: () => api.get<{ instruments: Instrument[] }>('/instruments'),
  tick: (symbol: string) => api.get<{ tick: Tick }>(`/market/tick/${encodeURIComponent(symbol)}`),
  ticks: (symbols: string[]) => api.get<{ ticks: Record<string, Tick> }>(`/market/ticks?symbols=${encodeURIComponent(symbols.join(','))}`),
  candles: (symbol: string, timeframe: string, from?: number, to?: number, limit?: number) => {
    const query = new URLSearchParams({ symbol, timeframe });
    if (from !== undefined) query.set('from', String(from));
    if (to !== undefined) query.set('to', String(to));
    if (limit !== undefined) query.set('limit', String(limit));
    return api.get<{ candles: Candle[] }>(`/market/candles?${query.toString()}`);
  },
};
export const accounts = {
  list: () => api.get<{ accounts: Account[] }>('/accounts'),
  get: (id: string) => api.get<{ account: Account }>(`/accounts/${encodeURIComponent(id)}`),
  create: (body: { name: string; currency?: string; leverage?: number; startingBalance?: number; maxVolume?: number }) => api.post<{ account: Account }>('/accounts', body),
};
export const trading = {
  placeOrder: (body: { accountId: string; symbol: string; type: string; execution: string; direction: string; volume: number; price?: number; stopLoss?: number; takeProfit?: number; expiry?: number }) => api.post<{ order: Order; position?: Position }>('/orders', body),
  orders: (accountId: string) => api.get<{ orders: Order[] }>(`/orders?accountId=${encodeURIComponent(accountId)}`),
  cancelOrder: (id: string) => api.post<{ ok: boolean }>(`/orders/${encodeURIComponent(id)}/cancel`, {}),
  modifyPosition: (id: string, body: { stopLoss?: number; takeProfit?: number }) => api.post<{ position: Position }>(`/positions/${encodeURIComponent(id)}/modify`, body),
  closePosition: (id: string, body?: { volume?: number }) => api.post<{ position: Position; deal?: Deal }>(`/positions/${encodeURIComponent(id)}/close`, body ?? {}),
  positions: (accountId: string) => api.get<{ positions: Position[] }>(`/positions?accountId=${encodeURIComponent(accountId)}`),
  deals: (accountId: string) => api.get<{ data: Deal[]; page: number; pageSize: number; total: number }>(`/history/deals?accountId=${encodeURIComponent(accountId)}`),
  ledger: (accountId: string) => api.get<{ entries: LedgerEntry[] }>(`/history/ledger?accountId=${encodeURIComponent(accountId)}`),
};
export const admin = {
  stats: () => api.get<{ stats: Record<string, number> }>('/admin/stats'),
  users: () => api.get<{ data: unknown[] }>('/admin/users'),
  accounts: () => api.get<{ data: unknown[] }>('/admin/accounts'),
};
