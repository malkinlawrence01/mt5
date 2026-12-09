/**
 * Authenticated WebSocket client. In production the socket is derived from
 * VITE_API_BASE so the Vercel UI connects to the Render API, not itself.
 */
const WS_URL = (() => {
  const explicit = import.meta.env.VITE_WS_URL;
  if (explicit) return explicit;
  const apiBase = import.meta.env.VITE_API_BASE ?? '';
  const base = new URL(apiBase || window.location.origin, window.location.origin);
  base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
  base.pathname = '/ws';
  base.search = '';
  base.hash = '';
  return base.toString();
})();
type Handler = (message: any) => void;
const handlers = new Set<Handler>();
let ws: WebSocket | null = null;
let token = '';
let subscribed = new Set<string>();
let reconnectTimer: number | null = null;
let manuallyClosed = false;
export function onMessage(handler: Handler): () => void { handlers.add(handler); return () => { handlers.delete(handler); }; }
function send(payload: unknown) { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload)); }
export function setAuthToken(value: string) { token = value; if (ws?.readyState === WebSocket.OPEN) send({ type: 'auth', token }); }
export function subscribe(symbols: string[]) {
  symbols.forEach((symbol) => subscribed.add(symbol));
  send({ type: 'subscribe', symbols: Array.from(subscribed) });
}
export function unsubscribe(symbols: string[]) {
  symbols.forEach((symbol) => subscribed.delete(symbol));
  send({ type: 'unsubscribe', symbols });
}
function connect() {
  if (manuallyClosed || !token || (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING))) return;
  try { ws = new WebSocket(WS_URL); } catch { scheduleReconnect(); return; }
  ws.onopen = () => {
    send({ type: 'auth', token });
    if (subscribed.size) send({ type: 'subscribe', symbols: Array.from(subscribed) });
  };
  ws.onmessage = (event) => {
    try { const message = JSON.parse(event.data); handlers.forEach((handler) => handler(message)); } catch { /* ignore malformed data */ }
  };
  ws.onclose = () => { ws = null; scheduleReconnect(); };
  ws.onerror = () => { ws?.close(); };
}
function scheduleReconnect() {
  if (!manuallyClosed && token && reconnectTimer === null) reconnectTimer = window.setTimeout(() => { reconnectTimer = null; connect(); }, 2500);
}
export function connectWS() { manuallyClosed = false; connect(); }
export function disconnectWS() {
  manuallyClosed = true;
  if (reconnectTimer !== null) { window.clearTimeout(reconnectTimer); reconnectTimer = null; }
  ws?.close(); ws = null;
}
