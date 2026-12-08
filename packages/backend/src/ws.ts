/**
 * WebSocket server for real-time market prices and account updates.
 *
 * Clients authenticate with { type: 'auth', token }, then subscribe to symbols
 * with { type: 'subscribe', symbols: [...] }. The server broadcasts price
 * updates, candle updates, order/position/account updates and notifications.
 */

import { WebSocketServer, WebSocket } from 'ws';
import type { Server as HttpServer } from 'http';
import jwt from 'jsonwebtoken';
import type { Database } from '@mt5/db';
import { verifyAccessToken } from './auth.js';
import type { Tick, Candle } from '@mt5/shared';
import type { MarketEngine } from './market.js';

interface AuthClient {
  ws: WebSocket;
  userId: string;
  role: string;
  subscribedSymbols: Set<string>;
}

export function createWebSocketServer(
  server: HttpServer,
  opts: { db: Database; marketEngine: MarketEngine; priceSnapshot: () => Map<string, Tick> },
): {
  wss: WebSocketServer;
  publishTick: (tick: Tick) => void;
  publishCandle: (candle: Candle) => void;
  publishAccount: (userId: string, account: any) => void;
  publishPosition: (userId: string, position: any) => void;
  publishOrder: (userId: string, order: any) => void;
} {
  const { db, marketEngine, priceSnapshot } = opts;
  const wss = new WebSocketServer({ server, path: '/ws' });
  const clients = new Set<AuthClient>();

  // broadcast to all authenticated clients
  const broadcast = (message: unknown) => {
    const payload = JSON.stringify(message);
    for (const client of clients) {
      if (client.ws.readyState === WebSocket.OPEN) client.ws.send(payload);
    }
  };

  // broadcast to clients subscribed to a symbol
  const broadcastToSymbol = (symbol: string, message: unknown) => {
    const payload = JSON.stringify(message);
    for (const client of clients) {
      if (client.subscribedSymbols.has(symbol) && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(payload);
      }
    }
  };

  // market engine callbacks -> broadcast
  marketEngine; // kept reference; ticks pushed via setInterval publisher below

  wss.on('connection', (ws) => {
    let client: AuthClient | null = null;
    let authenticated = false;

    ws.on('message', (raw) => {
      let message: any;
      try {
        const rawStr = typeof raw === 'string' ? raw : Buffer.from(raw as Uint8Array).toString('utf8');
        message = JSON.parse(rawStr);
      } catch {
        ws.send(JSON.stringify({ type: 'error', error: 'Invalid JSON' }));
        return;
      }

      if (!authenticated) {
        if (message.type === 'auth' && message.token) {
          const payload = verifyAccessToken(message.token);
          if (!payload) {
            ws.send(JSON.stringify({ type: 'error', error: 'Invalid token' }));
            ws.close();
            return;
          }
          authenticated = true;
          client = { ws, userId: payload.userId, role: payload.role, subscribedSymbols: new Set() };
          clients.add(client);
          ws.send(JSON.stringify({ type: 'authenticated', userId: payload.userId, role: payload.role }));
        } else {
          ws.send(JSON.stringify({ type: 'error', error: 'Authentication required' }));
        }
        return;
      }

      switch (message.type) {
        case 'subscribe': {
          const symbols = Array.isArray(message.symbols) ? message.symbols : [];
          if (client) { const c = client; symbols.forEach((s: string) => c.subscribedSymbols.add(s)); }
          ws.send(JSON.stringify({ type: 'subscribed', symbols }));
          // send latest ticks immediately
          const ticks = priceSnapshot();
          for (const [symbol, tick] of ticks) {
            if (client && client.subscribedSymbols.has(symbol)) {
              ws.send(JSON.stringify({ type: 'tick', ...tick }));
            }
          }
          break;
        }
        case 'unsubscribe': {
          const symbols = Array.isArray(message.symbols) ? message.symbols : [];
          if (client) { const c = client; symbols.forEach((s: string) => c.subscribedSymbols.delete(s)); }
          ws.send(JSON.stringify({ type: 'unsubscribed', symbols }));
          break;
        }
        case 'ping':
          ws.send(JSON.stringify({ type: 'pong', time: Date.now() }));
          break;
        default:
          ws.send(JSON.stringify({ type: 'error', error: 'Unknown message type' }));
      }
    });

    ws.on('close', () => {
      authenticated = false;
      if (client) clients.delete(client);
      client = null;
    });

    ws.on('error', () => {
      authenticated = false;
      if (client) clients.delete(client);
      client = null;
    });
  });

  // publish latest tick to subscribed clients on demand (called by market loop)
  return {
    wss,
    publishTick: (tick: Tick) => {
      broadcastToSymbol(tick.symbol, { type: 'tick', ...tick });
    },
    publishCandle: (candle: Candle) => {
      broadcastToSymbol(candle.symbol, { type: 'candle', ...candle });
    },
    publishAccount: (userId: string, account: any) => {
      for (const client of clients) {
        if (client.userId === userId && client.ws.readyState === WebSocket.OPEN) {
          client.ws.send(JSON.stringify({ type: 'account', ...account }));
        }
      }
    },
    publishPosition: (userId: string, position: any) => {
      for (const client of clients) {
        if (client.userId === userId && client.ws.readyState === WebSocket.OPEN) {
          client.ws.send(JSON.stringify({ type: 'position', ...position }));
        }
      }
    },
    publishOrder: (userId: string, order: any) => {
      for (const client of clients) {
        if (client.userId === userId && client.ws.readyState === WebSocket.OPEN) {
          client.ws.send(JSON.stringify({ type: 'order', ...order }));
        }
      }
    },
  };
}
