/**
 * MT5-style layout shell:
 *  - Top bar (auth/status)
 *  - Left sidebar: Market Watch
 *  - Center: Chart with symbol selector
 *  - Right: Trade panel
 *  - Bottom: Terminal (Trade / History)
 */

import { useState, useEffect } from 'react';
import { useAuth } from '@/context/AuthContext';
import { accounts, market, type Account, type Instrument } from '@/lib/api';
import { connectWS, setAuthToken } from '@/lib/ws';
import TopBar from './TopBar';
import MarketWatch from './MarketWatch';
import Chart from './Chart';
import TradePanel from './TradePanel';
import Terminal from './Terminal';

export default function Layout() {
  const { isAuthenticated, token } = useAuth();
  const [selectedAccount, setSelectedAccount] = useState<Account | null>(null);
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [selectedSymbol, setSelectedSymbol] = useState('EURUSD');
  const [connectionError, setConnectionError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    connectWS();
    setAuthToken(token!);
    accounts.list()
      .then(({ accounts: accs }: { accounts: Account[] }) => {
        if (!cancelled && accs.length && !selectedAccount) setSelectedAccount(accs[0]);
      })
      .catch(() => {
        if (!cancelled) setConnectionError('Unable to connect to the trading server. Please check your connection and refresh.');
      });
    market.instruments()
      .then(({ instruments: insts }: { instruments: Instrument[] }) => {
        if (!cancelled) {
          setInstruments(insts);
          if (insts.length && !selectedSymbol) setSelectedSymbol(insts[0].symbol);
        }
      })
      .catch(() => {
        if (!cancelled) setConnectionError('Unable to load market instruments. The trading server may be unavailable.');
      });
    return () => { cancelled = true; };
  }, [isAuthenticated, token, selectedAccount, selectedSymbol]);

  if (!isAuthenticated) {
    return (
      <div className="flex flex-col h-screen bg-[#0a0a0b] text-[#e6e6e6]">
        <TopBar />
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <h2 className="text-xl font-semibold text-[#e6e6e6] mb-2">Welcome to MT5 Demo Simulator</h2>
            <p className="text-[#8a8a8f] mb-6">Please sign in to access the trading terminal.</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen bg-[#0a0a0b] text-[#e6e6e6]">
      <TopBar />
      {connectionError && (
        <div className="px-4 py-2 bg-[#e5484d]/10 border border-[#e5484d]/30 text-[#e5484d] text-xs flex items-center gap-2">
          <span>⚠</span> {connectionError}
        </div>
      )}
      <div className="flex flex-1 overflow-hidden">
        <aside className="w-72 flex flex-col border-r border-[#3a3a3c]">
          <MarketWatch />
        </aside>
        <div className="flex-1 flex flex-col min-w-0">
          <div className="px-4 py-2 border-b border-[#3a3a3c] bg-[#171718] flex items-center gap-3">
            <span className="text-[11px] font-semibold text-[#8a8a8f]">Chart</span>
            <select
              value={selectedSymbol}
              onChange={(e) => setSelectedSymbol(e.target.value)}
              className="bg-[#171718] border border-[#3a3a3c] rounded text-xs text-[#e6e6e6] px-2 py-1 focus:outline-none focus:ring-1 focus:ring-[#ff9d00]"
            >
              {instruments.map((i) => (
                <option key={i.symbol} value={i.symbol}>
                  {i.symbol}
                </option>
              ))}
            </select>
            <div className="flex-1" />
            {selectedAccount && (
              <span className="text-[10px] text-[#8a8a8f] font-mono">
                {selectedAccount.login} · {selectedAccount.balance.toFixed(2)} {selectedAccount.currency}
              </span>
            )}
          </div>
          <Chart symbol={selectedSymbol} />
        </div>
        <aside className="w-72 flex flex-col border-l border-[#3a3a3c]">
          {selectedAccount ? (
            <TradePanel symbol={selectedSymbol} account={selectedAccount} />
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-[11px] text-[#8a8a8f]">
              Select an account to trade
            </div>
          )}
        </aside>
      </div>
      {selectedAccount && <Terminal account={selectedAccount} />}
    </div>
  );
}
