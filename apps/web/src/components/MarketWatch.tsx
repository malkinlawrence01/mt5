/**
 * Market Watch: the list of tradable symbols with live bid/ask prices.
 * Prices arrive over WebSocket and are also polled via REST on mount.
 */

import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { market, type Instrument, type Tick } from '@/lib/api';
import { subscribe, unsubscribe, onMessage } from '@/lib/ws';

export default function MarketWatch() {
  const { token } = useAuth();
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [ticks, setTicks] = useState<Record<string, Tick>>({});
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    market.instruments().then(({ instruments }: { instruments: Instrument[] }) => {
      if (!cancelled) {
        setInstruments(instruments);
        setLoaded(true);
      }
    }).catch(() => {
      if (!cancelled) setLoaded(true);
    });
    return () => { cancelled = true; };
  }, [token]);

  useEffect(() => {
    if (!token) return;
    const unsub = onMessage((message: any) => {
      if (message.type === 'tick') {
        setTicks((prev) => ({ ...prev, [message.symbol]: message }));
      }
    });
    return () => { unsub(); };
  }, [token]);

  useEffect(() => {
    if (!loaded || instruments.length === 0) return;
    const symbols = instruments.map((i) => i.symbol);
    subscribe(symbols);
    return () => unsubscribe(symbols);
  }, [loaded, instruments, token]);

  const fmtPrice = (v: number | undefined, digits: number) =>
    v == null ? '--' : v.toFixed(digits);

  const changeColor = (v: number | undefined) => {
    if (v == null) return 'text-[#8a8a8f]';
    return v > 0 ? 'text-[#17b07a]' : v < 0 ? 'text-[#e5484d]' : 'text-[#8a8a8f]';
  };

  const changeSign = (v: number | undefined) => {
    if (v == null) return '';
    return v >= 0 ? '+' : '';
  };

  return (
    <div className="flex flex-col h-full border-r border-[#3a3a3c] bg-[#0a0a0b]">
      <div className="px-3 py-2 border-b border-[#3a3a3c] flex items-center justify-between">
        <h2 className="text-[11px] font-semibold text-[#e6e6e6] uppercase tracking-wider">Market Watch</h2>
        <span className="text-[10px] text-[#8a8a8f]">{instruments.length} symbols</span>
      </div>
      {!loaded ? (
        <div className="px-3 py-8 text-[11px] text-[#8a8a8f] text-center">Loading instruments…</div>
      ) : (
        <div className="flex-1 overflow-y-auto scrollbar-thin">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="text-[10px] text-[#8a8a8f] border-b border-[#3a3a3c]">
                <th className="px-3 py-1 font-medium">Symbol</th>
                <th className="px-3 py-1 font-medium text-right">Bid</th>
                <th className="px-3 py-1 font-medium text-right">Ask</th>
                <th className="px-3 py-1 font-medium text-right">Spread</th>
                <th className="px-3 py-1 font-medium text-right">Change</th>
              </tr>
            </thead>
            <tbody className="text-xs">
              {instruments.map((inst) => {
                const tick = ticks[inst.symbol];
                const bid = fmtPrice(tick?.bid, inst.digits);
                const ask = fmtPrice(tick?.ask, inst.digits);
                const change = tick ? (tick.bid - (inst.lastBid ?? tick.bid)) : 0;
                return (
                  <tr
                    key={inst.symbol}
                    className="border-b border-[#3a3a3c]/50 hover:bg-[#171718]/60 transition group cursor-pointer"
                  >
                    <td className="px-3 py-2 font-medium text-[#e6e6e6]">{inst.symbol}</td>
                    <td className="px-3 py-2 text-right font-mono">{bid}</td>
                    <td className="px-3 py-2 text-right font-mono">{ask}</td>
                    <td className="px-3 py-2 text-right text-[#8a8a8f]">
                      {tick ? (tick.spread / Math.pow(10, inst.digits)).toFixed(inst.digits) : '--'}
                    </td>
                    <td className={`px-3 py-2 text-right font-mono ${changeColor(change)}`}>
                      {changeSign(change)}{change.toFixed(inst.digits)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
