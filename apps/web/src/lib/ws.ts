/**
 * WebSocket client for real-time market ticks and account updates.
 *
 * Connects to ws://localhost:4001/ws, authenticates with the access token,
 * subscribes to symbols, and delivers { type: 'tick' | 'account' | 'position' | 'order' }
 * messages to registered subscribers.
 */

const WS_URL = (() => {
  const envUrl = import.meta.env.VITE_WS_URL;
  if (envUrl) return envUrl;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = window.location.host;
  return `${protocol}//${host}/ws`;
})();

type Handler = (message: any) => void;
const handlers = new Set<Handler>();
let ws: WebSocket | null = null;
let token = '';
let subscribed = new Set<string>();
let connecting = false;
let reconnectTimer: number | null = null;

export function onMessage(handler: Handler) {
  handlers.add(handler);
  return () => handlers.delete(handler);
}

export function setAuthToken(t: string) {
  token = t;
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'auth', token: t }));
  }
}

export function subscribe(symbols: string[]) {
  symbols.forEach((s) => subscribed.add(s));
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'subscribe', symbols: Array.from(subscribed) }));
  }
}

export function unsubscribe(symbols: string[]) {
  symbols.forEach((s) => subscribed.delete(s));
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'unsubscribe', symbols }));
  }
}

function broadcast(message: any) {
  handlers.forEach((h) => h(message));
}

function connect() {
  if (connecting || (ws && ws.readyState === WebSocket.OPEN)) return;
  connecting = true;
  ws = new WebSocket(WS_URL);
  ws.onopen = () => {
    connecting = false;
    ws!.send(JSON.stringify({ type: 'auth', token }));
    if (subscribed.size) {
      ws!.send(JSON.stringify({ type: 'subscribe', symbols: Array.from(subscribed) }));
    }
  };
  ws.onmessage = (event) => {
    try { broadcast(JSON.parse(event.data)); } catch { /* ignore malformed */ }
  };
  ws.onclose = () => {
    connecting = false;
    ws = null;
    if (token) reconnectTimer = window.setTimeout(connect, 2000);
  };
  ws.onerror = () => {
    ws?.close();
  };
}

export function connectWS() {
  connect();
}

export function disconnectWS() {
  if (reconnectTimer) { window.clearTimeout(reconnectTimer); reconnectTimer = null; }
  ws?.close();
  ws = null;
}
