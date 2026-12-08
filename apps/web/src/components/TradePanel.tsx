/**
 * Trade Panel: place a market buy/sell order for the selected symbol.
 * All execution decisions are made server-side; the frontend only submits intent.
 */

import { useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { trading, type Account } from '@/lib/api';

interface Props {
  symbol: string;
  account: Account | null;
}

export default function TradePanel({ symbol, account }: Props) {
  const { token } = useAuth();
  const [volume, setVolume] = useState('0.01');
  const [stopLoss, setStopLoss] = useState('');
  const [takeProfit, setTakeProfit] = useState('');
  const [status, setStatus] = useState<'idle' | 'pending' | 'ok' | 'error'>('idle');
  const [message, setMessage] = useState('');

  const canTrade = Boolean(token && account && account.status === 'active');

  const place = async (direction: 'buy' | 'sell') => {
    if (!canTrade || !account) return;
    setStatus('pending');
    setMessage('');
    try {
      const vol = Number(volume);
      if (!vol || vol <= 0) throw new Error('Invalid volume');
      const body: any = {
        accountId: account.id,
        symbol,
        type: 'market',
        execution: 'market',
        direction,
        volume: vol,
      };
      if (stopLoss) body.stopLoss = Number(stopLoss);
      if (takeProfit) body.takeProfit = Number(takeProfit);
      await trading.placeOrder(body);
      setStatus('ok');
      setMessage(`Market ${direction} ${vol} ${symbol} sent`);
      setTimeout(() => setStatus('idle'), 2000);
    } catch (err: any) {
      setStatus('error');
      setMessage(err.message ?? 'Order rejected');
    }
  };

  const disabledStyle = canTrade ? '' : 'opacity-50 cursor-not-allowed';

  return (
    <div className="p-3 border-t border-[#3a3a3c] bg-[#0a0a0b] flex flex-col gap-2">
      <div className="flex items-center justify-between px-1">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8a8a8f]">New Order</span>
        <span className={`text-[10px] font-bold ${account?.status === 'active' ? 'text-[#17b07a]' : 'text-[#e5484d]'}`}>
          {account?.status ?? 'inactive'}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-1 px-1 text-xs">
        <div className="flex flex-col gap-0.5">
          <label className="text-[#8a8a8f]">Symbol</label>
          <span className="font-mono text-[#e6e6e6]">{symbol}</span>
        </div>
        <div className="flex flex-col gap-0.5">
          <label className="text-[#8a8a8f]">Volume (lots)</label>
          <input
            className="w-full px-1.5 py-1 bg-[#171718] border border-[#3a3a3c] rounded text-[#e6e6e6] text-xs focus:outline-none focus:ring-1 focus:ring-[#ff9d00]"
            value={volume} onChange={(e) => setVolume(e.target.value)} />
        </div>
        <div className="flex flex-col gap-0.5">
          <label className="text-[#8a8a8f]">Stop Loss</label>
          <input
            className="w-full px-1.5 py-1 bg-[#171718] border border-[#3a3a3c] rounded text-[#e6e6e6] text-xs focus:outline-none focus:ring-1 focus:ring-[#ff9d00]"
            placeholder="optional" value={stopLoss} onChange={(e) => setStopLoss(e.target.value)} />
        </div>
        <div className="flex flex-col gap-0.5">
          <label className="text-[#8a8a8f]">Take Profit</label>
          <input
            className="w-full px-1.5 py-1 bg-[#171718] border border-[#3a3a3c] rounded text-[#e6e6e6] text-xs focus:outline-none focus:ring-1 focus:ring-[#ff9d00]"
            placeholder="optional" value={takeProfit} onChange={(e) => setTakeProfit(e.target.value)} />
        </div>
      </div>
      <div className="px-1 grid grid-cols-2 gap-1">
        <button
          onClick={() => place('buy')}
          disabled={!canTrade}
          className={`px-2 py-2 rounded text-xs font-semibold ${disabledStyle} btn-buy`}
        >
          Buy {symbol}
        </button>
        <button
          onClick={() => place('sell')}
          disabled={!canTrade}
          className={`px-2 py-2 rounded text-xs font-semibold ${disabledStyle} btn-sell`}
        >
          Sell {symbol}
        </button>
      </div>
      {status !== 'idle' && (
        <div className="px-1 py-1 text-[10px] rounded bg-[#171718] border border-[#3a3a3c]">
          {status === 'ok' ? (
            <span className="text-[#17b07a]">✓ {message}</span>
          ) : status === 'error' ? (
            <span className="text-[#e5484d]">✗ {message}</span>
          ) : (
            <span className="text-[#8a8a8f]">Sending…</span>
          )}
        </div>
      )}
    </div>
  );
}
