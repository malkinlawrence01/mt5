/**
 * REST API client. Every authenticated request carries the Bearer access token
 * from the auth context. The backend is authoritative for all financial state;
 * the frontend never fakes balances or execution.
 */

const API_BASE = import.meta.env.VITE_API_BASE ?? '';

let getToken: () => string | null = () => null;
export function setTokenProvider(fn: () => string | null) {
  getToken = fn;
}

let isOnline = true;
export function isBackendOnline(): boolean {
  return isOnline;
}

function headers(): Record<string, string> {
  const token = getToken();
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) h['Authorization'] = `Bearer ${token}`;
  return h;
}

async function request<T>(input: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${input}`, { ...init, headers: { ...headers(), ...(init.headers as object) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    isOnline = false;
    throw new Error((data as any)?.error ?? `Request failed (${res.status})`);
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
  isTradeable: boolean; isVisible: boolean;
  lastBid?: number; lastAsk?: number; lastUpdate?: number;
  dailyChange?: number; dailyChangePercent?: number;
};

export type Tick = { symbol: string; bid: number; ask: number; spread: number; timestamp: number; source: string };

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
  takeProfit?: number; status: string; filledVolume: number;
  averagePrice?: number; commission: number; createdAt: number; updatedAt: number;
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
  commission: number; swap: number; openedAt: number; closedAt?: number;
  type: string;
};

export const market = {
  instruments: () => api.get<{ instruments: Instrument[] }>('/instruments'),
  tick: (symbol: string) => api.get<{ tick: Tick }>(`/market/tick/${symbol}`),
  ticks: (symbols: string[]) =>
    api.get<{ ticks: Record<string, Tick> }>(`/market/ticks?symbols=${symbols.join(',')}`),
};

export const accounts = {
  list: () => api.get<{ accounts: Account[] }>('/accounts'),
  get: (id: string) => api.get<{ account: Account }>(`/accounts/${id}`),
  create: (body: { name: string; currency?: string; leverage?: number; startingBalance?: number; maxVolume?: number }) =>
    api.post<{ account: Account }>('/accounts', body),
};

export const trading = {
  placeOrder: (body: {
    accountId: string; symbol: string; type: string; execution: string;
    direction: string; volume: number; price?: number; stopLoss?: number;
    takeProfit?: number; expiry?: number;
  }) => api.post<{ order: Order; position?: Position }>('/orders', body),
  orders: (accountId: string) => api.get<{ orders: Order[] }>(`/orders?accountId=${accountId}`),
  cancelOrder: (id: string) => api.post<{ ok: boolean }>(`/orders/${id}/cancel`, {}),
  modifyPosition: (id: string, body: { stopLoss?: number; takeProfit?: number }) =>
    api.post<{ position: Position }>(`/positions/${id}/modify`, body),
  closePosition: (id: string, body?: { volume?: number }) =>
    api.post<{ position: Position; deal?: Deal }>(`/positions/${id}/close`, body ?? {}),
  positions: (accountId: string) =>
    api.get<{ positions: Position[] }>(`/positions?accountId=${accountId}`),
  deals: (accountId: string) =>
    api.get<{ data: Deal[]; page: number; pageSize: number; total: number }>(
      `/history/deals?accountId=${accountId}`,
    ),
  ledger: (accountId: string) => api.get<{ entries: any[] }>(`/history/ledger?accountId=${accountId}`),
};

export const admin = {
  stats: () => api.get<{ stats: any }>('/admin/stats'),
  users: () => api.get<{ data: any[] }>('/admin/users'),
  accounts: () => api.get<{ data: any[] }>('/admin/accounts'),
};
