import { useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { trading, type Account } from '@/lib/api';
import { ArrowDown, ArrowUp, SlidersHorizontal } from 'lucide-react';
interface Props { symbol: string; account: Account | null; }
type Execution = 'market'|'buy_limit'|'sell_limit'|'buy_stop'|'sell_stop';
const OPTIONS: {value:Execution;label:string;direction:'buy'|'sell'}[] = [
  {value:'market',label:'Market Execution',direction:'buy'},
  {value:'buy_limit',label:'Buy Limit',direction:'buy'},
  {value:'sell_limit',label:'Sell Limit',direction:'sell'},
  {value:'buy_stop',label:'Buy Stop',direction:'buy'},
  {value:'sell_stop',label:'Sell Stop',direction:'sell'},
];
export default function TradePanel({symbol,account}:Props) {
  const {token}=useAuth();
  const [execution,setExecution]=useState<Execution>('market');
  const [volume,setVolume]=useState('0.01');
  const [entry,setEntry]=useState('');
  const [stopLoss,setStopLoss]=useState('');
  const [takeProfit,setTakeProfit]=useState('');
  const [status,setStatus]=useState<'idle'|'pending'|'ok'|'error'>('idle');
  const [message,setMessage]=useState('');
  const canTrade=Boolean(token&&account&&account.status==='active');
  const selected=OPTIONS.find((option)=>option.value===execution)!;
  const place=async(direction:'buy'|'sell')=>{
    if(!account||!canTrade)return;
    setStatus('pending');setMessage('');
    try{
      const lots=Number(volume);
      if(!Number.isFinite(lots)||lots<=0)throw new Error('Enter a valid trading volume.');
      if(execution!=='market'&&!Number.isFinite(Number(entry)))throw new Error('Enter a pending order price.');
      const payload:{accountId:string;symbol:string;type:string;execution:string;direction:string;volume:number;price?:number;stopLoss?:number;takeProfit?:number}={accountId:account.id,symbol,type:execution==='market'?'market':'pending',execution,direction,volume:lots};
      if(execution!=='market')payload.price=Number(entry);
      if(stopLoss.trim())payload.stopLoss=Number(stopLoss);
      if(takeProfit.trim())payload.takeProfit=Number(takeProfit);
      const result=await trading.placeOrder(payload);
      setStatus('ok');setMessage(result.position? `Position opened · ${direction.toUpperCase()} ${lots} ${symbol}` : `Pending ${direction.toUpperCase()} order placed · ${symbol}`);
      setStopLoss('');setTakeProfit('');if(execution!=='market')setEntry('');
    }catch(err){setStatus('error');setMessage(err instanceof Error?err.message:'Order rejected by the server.');}
  };
  return <section className="flex h-full flex-col bg-[#1b2024] text-[#dce2e6]">
    <div className="flex h-8 items-center justify-between border-b border-[#343b40] px-3"><span className="text-[10px] font-bold uppercase tracking-widest text-[#aab4bb]">New Order</span><span className={canTrade?'text-[9px] text-[#62b99a]':'text-[9px] text-[#d77c7c]'}>{account?.status??'NO ACCOUNT'}</span></div>
    <div className="space-y-3 p-3">
      <div><label className="mb-1 block text-[9px] font-semibold uppercase tracking-widest text-[#84919a]">Symbol</label><div className="flex items-center justify-between rounded border border-[#394249] bg-[#13181b] px-2 py-2"><span className="font-mono text-sm font-bold">{symbol}</span><span className="text-[9px] text-[#83909a]">{account?.server??'Demo Server'}</span></div></div>
      <div><label className="mb-1 block text-[9px] font-semibold uppercase tracking-widest text-[#84919a]">Order Type</label><select value={execution} onChange={(e)=>setExecution(e.target.value as Execution)} className="terminal-input w-full">{OPTIONS.map((option)=><option value={option.value} key={option.value}>{option.label}</option>)}</select></div>
      <div className="grid grid-cols-2 gap-2"><div><label className="mb-1 block text-[9px] text-[#84919a]">Volume (lots)</label><input type="number" min="0.01" step="0.01" className="terminal-input w-full" value={volume} onChange={(e)=>setVolume(e.target.value)}/></div><div><label className="mb-1 block text-[9px] text-[#84919a]">Price</label><input type="number" step="any" disabled={execution==='market'} placeholder={execution==='market'?'Market':'Order price'} className="terminal-input w-full disabled:opacity-50" value={entry} onChange={(e)=>setEntry(e.target.value)}/></div></div>
      <div className="border-t border-[#343c42] pt-2"><div className="mb-2 flex items-center gap-1 text-[9px] font-semibold uppercase tracking-widest text-[#84919a]"><SlidersHorizontal size={11}/> Protection</div><div className="grid grid-cols-2 gap-2"><div><label className="mb-1 block text-[9px] text-[#84919a]">Stop Loss</label><input type="number" step="any" className="terminal-input w-full" placeholder="Optional" value={stopLoss} onChange={(e)=>setStopLoss(e.target.value)}/></div><div><label className="mb-1 block text-[9px] text-[#84919a]">Take Profit</label><input type="number" step="any" className="terminal-input w-full" placeholder="Optional" value={takeProfit} onChange={(e)=>setTakeProfit(e.target.value)}/></div></div></div>
      <div className="grid grid-cols-2 gap-2"><button onClick={()=>place('sell')} disabled={!canTrade||status==='pending'||(execution!=='market'&&selected.direction!=='sell')} className="flex flex-col items-center justify-center rounded bg-[#c94d50] py-2 text-white hover:bg-[#df5b5d] disabled:cursor-not-allowed disabled:opacity-40"><span className="flex items-center gap-1 text-[10px] font-bold"><ArrowDown size={12}/> SELL</span><span className="mt-0.5 text-[9px] opacity-80">{symbol}</span></button><button onClick={()=>place('buy')} disabled={!canTrade||status==='pending'||(execution!=='market'&&selected.direction!=='buy')} className="flex flex-col items-center justify-center rounded bg-[#168b77] py-2 text-white hover:bg-[#1ca68e] disabled:cursor-not-allowed disabled:opacity-40"><span className="flex items-center gap-1 text-[10px] font-bold"><ArrowUp size={12}/> BUY</span><span className="mt-0.5 text-[9px] opacity-80">{symbol}</span></button></div>
      {status!=='idle'&&<div role="status" className={['rounded border px-2 py-2 text-[10px]',status==='error'?'border-[#824747] bg-[#3b2424] text-[#ffaaaa]':status==='ok'?'border-[#286653] bg-[#19372d] text-[#a5e5ce]':'border-[#735d37] bg-[#3b3020] text-[#eed19a]'].join(' ')}>{status==='pending'?'Submitting to demo server…':message}</div>}
    </div>
    <div className="mt-auto border-t border-[#343b40] px-3 py-2 text-[9px] leading-relaxed text-[#76838c]">Demo execution only. Quotes, margin checks and order validation are handled by the trading server.</div>
  </section>;
}
