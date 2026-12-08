/**
 * Terminal: bottom panel with tabbed Trade / History views.
 * Requires a selected account.
 */

import { useState } from 'react';
import { trading, type Account } from '@/lib/api';

interface Props { account: Account; }

export default function Terminal({ account }: Props) {
  const [tab, setTab] = useState<'trade' | 'history'>('trade');
  const [positions, setPositions] = useState<any[]>([]);
  const [deals, setDeals] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = async () => {
    setLoading(true);
    try {
      const [posRes, dealRes] = await Promise.all([
        trading.positions(account.id),
        trading.deals(account.id),
      ]);
      setPositions(posRes.positions);
      setDeals(dealRes.data);
    } catch { /* errors handled by API layer surfacing 500 */ } finally {
      setLoading(false);
    }
  };

  const pnlColor = (v: number) => (v >= 0 ? 'text-[#17b07a]' : 'text-[#e5484d]');

  return (
    <div className="flex flex-col h-full border-t border-[#3a3a3c] bg-[#0a0a0b]">
      <div className="flex items-center gap-4 px-3 py-1.5 border-b border-[#3a3a3c] bg-[#171718]">
        <button
          onClick={() => setTab('trade')}
          className={`text-[10px] uppercase tracking-wider font-semibold ${tab === 'trade' ? 'text-[#ff9d00] mt5-tab-active' : 'text-[#8a8a8f] hover:text-[#e6e6e6]'}`}
        >
          Trade
        </button>
        <button
          onClick={() => setTab('history')}
          className={`text-[10px] uppercase tracking-wider font-semibold ${tab === 'history' ? 'text-[#ff9d00] mt5-tab-active' : 'text-[#8a8a8f] hover:text-[#e6e6e6]'}`}
        >
          History
        </button>
        <div className="flex-1" />
        <button
          onClick={refresh}
          disabled={loading}
          className="flex items-center gap-1 px-2 py-1 text-[10px] text-[#8a8a8f] hover:text-[#e6e6e6] disabled:opacity-50"
        >
          <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
          Refresh
        </button>
      </div>
      <div className="flex-1 overflow-auto scrollbar-thin p-2">
        {tab === 'trade' ? (
          <div className="space-y-1">
            {positions.length === 0 ? (
              <div className="text-[11px] text-[#8a8a8f] text-center py-8">No open positions</div>
            ) : (
              <table className="w-full text-[10px] border-collapse">
                <thead>
                  <tr className="text-[#8a8a8f] border-b border-[#3a3a3c]">
                    <th className="px-1 py-1 text-left">Symbol</th>
                    <th className="px-1 py-1 text-right">Type</th>
                    <th className="px-1 py-1 text-right">Volume</th>
                    <th className="px-1 py-1 text-right">Open</th>
                    <th className="px-1 py-1 text-right">Profit</th>
                  </tr>
                </thead>
                <tbody>
                  {positions.map((p) => (
                    <tr key={p.id} className="border-b border-[#3a3a3c]/30">
                      <td className="px-1 py-1 font-mono">{p.symbol}</td>
                      <td className="px-1 py-1 text-right font-mono">{p.direction === 'buy' ? 'Buy' : 'Sell'}</td>
                      <td className="px-1 py-1 text-right font-mono">{p.volume}</td>
                      <td className="px-1 py-1 text-right font-mono">{p.openPrice.toFixed(5)}</td>
                      <td className={`px-1 py-1 text-right font-mono font-medium ${pnlColor(p.profit)}`}>
                        {p.profit >= 0 ? '+' : ''}{p.profit.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <div className="space-y-1">
            {deals.length === 0 ? (
              <div className="text-[11px] text-[#8a8a8f] text-center py-8">No history</div>
            ) : (
              <table className="w-full text-[10px] border-collapse">
                <thead>
                  <tr className="text-[#8a8a8f] border-b border-[#3a3a3c]">
                    <th className="px-1 py-1 text-left">Symbol</th>
                    <th className="px-1 py-1 text-right">Type</th>
                    <th className="px-1 py-1 text-right">Volume</th>
                    <th className="px-1 py-1 text-right">Profit</th>
                  </tr>
                </thead>
                <tbody>
                  {deals.map((d) => (
                    <tr key={d.id} className="border-b border-[#3a3a3c]/30">
                      <td className="px-1 py-1 font-mono">{d.symbol}</td>
                      <td className="px-1 py-1 text-right font-mono">{d.direction}</td>
                      <td className="px-1 py-1 text-right font-mono">{d.volume}</td>
                      <td className={`px-1 py-1 text-right font-mono font-medium ${pnlColor(d.profit)}`}>
                        {d.profit >= 0 ? '+' : ''}{d.profit.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
