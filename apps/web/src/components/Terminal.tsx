import { useCallback, useEffect, useState } from 'react';
import { accounts, trading, type Account, type Deal, type LedgerEntry, type Order, type Position } from '@/lib/api';
import { RefreshCw, X, Check, Pencil, Wallet, Clock3, BookOpen, Activity } from 'lucide-react';
interface Props { account: Account; onAccountUpdate?: (account: Account) => void; }
type Tab = 'trade'|'history'|'account'|'journal';
const money=(value:number,currency:string)=>new Intl.NumberFormat('en-US',{style:'currency',currency,minimumFractionDigits:2,maximumFractionDigits:2}).format(value||0);
const dateTime=(value:number)=>value?new Date(value).toLocaleString(): '—';
export default function Terminal({account,onAccountUpdate}:Props) {
  const [tab,setTab]=useState<Tab>('trade');
  const [positions,setPositions]=useState<Position[]>([]);
  const [orders,setOrders]=useState<Order[]>([]);
  const [deals,setDeals]=useState<Deal[]>([]);
  const [ledger,setLedger]=useState<LedgerEntry[]>([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [editId,setEditId]=useState<string|null>(null);
  const [editSL,setEditSL]=useState('');
  const [editTP,setEditTP]=useState('');
  const [workingId,setWorkingId]=useState<string|null>(null);
  const [compact,setCompact]=useState(false);
  const refresh=useCallback(async()=>{
    if(!account?.id)return;
    setLoading(true);setError('');
    try{
      const [positionResult,orderResult,accountResult]=await Promise.all([trading.positions(account.id),trading.orders(account.id),accounts.get(account.id)]);
      setPositions(positionResult.positions||[]);
      setOrders(orderResult.orders||[]);
      onAccountUpdate?.(accountResult.account);
      if(tab==='history'){
        const result=await trading.deals(account.id);setDeals(result.data||[]);
      }
      if(tab==='journal'){
        const result=await trading.ledger(account.id);setLedger(result.entries||[]);
      }
    }catch(err){setError(err instanceof Error?err.message:'Unable to refresh terminal data.');}
    finally{setLoading(false);}
  },[account?.id,tab,onAccountUpdate]);
  useEffect(()=>{void refresh();const timer=window.setInterval(()=>void refresh(),5000);return()=>window.clearInterval(timer);},[refresh]);
  const pendingOrders=orders.filter((order)=>order.status==='pending'||order.status==='new');
  const startEdit=(position:Position)=>{setEditId(position.id);setEditSL(position.stopLoss==null?'':String(position.stopLoss));setEditTP(position.takeProfit==null?'':String(position.takeProfit));};
  const saveEdit=async(id:string)=>{
    setWorkingId(id);setError('');
    try{
      const body:{stopLoss?:number;takeProfit?:number}={};
      if(editSL.trim())body.stopLoss=Number(editSL);
      if(editTP.trim())body.takeProfit=Number(editTP);
      if(Object.keys(body).length===0)throw new Error('Enter at least one Stop Loss or Take Profit value.');
      await trading.modifyPosition(id,body);setEditId(null);await refresh();
    }catch(err){setError(err instanceof Error?err.message:'Could not modify position.');}
    finally{setWorkingId(null);}
  };
  const closePosition=async(position:Position)=>{
    if(!window.confirm(`Close the ${position.direction.toUpperCase()} ${position.volume} ${position.symbol} position?`))return;
    setWorkingId(position.id);setError('');
    try{await trading.closePosition(position.id);await refresh();}
    catch(err){setError(err instanceof Error?err.message:'Could not close position.');}
    finally{setWorkingId(null);}
  };
  const cancelOrder=async(order:Order)=>{
    setWorkingId(order.id);setError('');
    try{await trading.cancelOrder(order.id);await refresh();}
    catch(err){setError(err instanceof Error?err.message:'Could not cancel pending order.');}
    finally{setWorkingId(null);}
  };
  const tabs:[Tab,string,typeof Activity][]=[['trade','Trade',Activity],['history','History',Clock3],['account','Account',Wallet],['journal','Journal',BookOpen]];
  const pnl=(value:number)=><span className={value>=0?'text-[#54b995]':'text-[#e97878]'}>{value>=0?'+':''}{money(value,account.currency)}</span>;
  return <section className={['flex flex-col border-t border-[#3b4247] bg-[#1a1f23] text-[#dce2e6]',compact?'h-9':'h-full min-h-0'].join(' ')}>
    <div className="flex h-9 shrink-0 items-center gap-1 border-b border-[#333b41] bg-[#22282d] px-2">
      {tabs.map(([key,label,Icon])=><button key={key} onClick={()=>{setTab(key);setCompact(false);}} className={tab===key?'toolbox-tab-active':'toolbox-tab'}><Icon size={12}/>{label}</button>)}
      <span className="ml-2 hidden truncate text-[9px] text-[#78858e] sm:block">Balance: {money(account.balance,account.currency)} · Equity: {money(account.equity,account.currency)} · Free margin: {money(account.freeMargin,account.currency)}</span>
      <div className="ml-auto flex items-center gap-1">
        <button title="Refresh terminal" onClick={()=>void refresh()} disabled={loading} className="p-1 text-[#84929b] hover:text-white disabled:opacity-40"><RefreshCw size={13} className={loading?'animate-spin':''}/></button>
        <button title={compact?'Expand terminal':'Collapse terminal'} onClick={()=>setCompact(!compact)} className="px-1 text-[12px] text-[#84929b] hover:text-white">{compact?'▢':'—'}</button>
      </div>
    </div>
    {!compact&&<>
      <div className="grid shrink-0 grid-cols-2 gap-px border-b border-[#333b41] bg-[#333b41] sm:grid-cols-5">
        {[['Balance',account.balance],['Equity',account.equity],['Margin',account.usedMargin],['Free margin',account.freeMargin],['Margin level',account.marginLevel??0]].map(([label,value])=><div key={String(label)} className="bg-[#1d2327] px-3 py-1.5"><div className="text-[8px] uppercase tracking-widest text-[#7e8b94]">{label}</div><div className="mt-0.5 font-mono text-[10px] font-semibold text-[#d9e0e4]">{label==='Margin level'?(account.marginLevel==null?'—':`${account.marginLevel.toFixed(2)}%`):money(Number(value),account.currency)}</div></div>)}
      </div>
      {error&&<div role="alert" className="border-b border-[#7c4141] bg-[#3c2626] px-3 py-1 text-[10px] text-[#ffaaaa]">{error}</div>}
      <div className="min-h-0 flex-1 overflow-auto scrollbar-thin">
        {tab==='trade'&&<div className="min-w-[760px]">
          <table className="w-full border-collapse text-[10px]">
            <thead className="sticky top-0 bg-[#252d32] text-[#9ba7af]"><tr>{['Symbol','Ticket','Time','Type','Volume','Price','S / L','T / P','Price','Swap','Profit',''].map((h)=><th key={h} className="px-2 py-1.5 text-right font-medium first:text-left">{h}</th>)}</tr></thead>
            <tbody>{positions.length===0?<tr><td colSpan={12} className="py-7 text-center text-[10px] text-[#7e8a92]">No open positions</td></tr>:positions.map((position)=><tr key={position.id} className="border-b border-[#333b41]/70 hover:bg-[#252c31]">
              <td className="px-2 py-2 font-semibold text-left">{position.symbol}</td><td className="px-2 py-2 text-right font-mono">{position.id.slice(0,8)}</td><td className="px-2 py-2 text-right">{dateTime(position.openedAt)}</td><td className={['px-2 py-2 text-right font-semibold',position.direction==='buy'?'text-[#54b995]':'text-[#e97878]'].join(' ')}>{position.direction.toUpperCase()}</td><td className="px-2 py-2 text-right font-mono">{position.volume}</td><td className="px-2 py-2 text-right font-mono">{position.openPrice}</td>
              <td className="px-2 py-2 text-right font-mono">{position.stopLoss??'—'}</td><td className="px-2 py-2 text-right font-mono">{position.takeProfit??'—'}</td><td className="px-2 py-2 text-right font-mono">{position.currentPrice}</td><td className="px-2 py-2 text-right">{money(position.swap,account.currency)}</td><td className="px-2 py-2 text-right font-mono font-semibold">{pnl(position.profit)}</td><td className="px-2 py-1 text-right"><div className="flex justify-end gap-1"><button onClick={()=>startEdit(position)} title="Modify Stop Loss / Take Profit" className="rounded border border-[#48545c] p-1 text-[#d0a65e] hover:bg-[#3d454b]"><Pencil size={11}/></button><button onClick={()=>void closePosition(position)} disabled={workingId===position.id} title="Close position" className="rounded border border-[#804747] p-1 text-[#ec8585] hover:bg-[#402a2a] disabled:opacity-40"><X size={11}/></button></div></td>
            </tr>)}</tbody>
          </table>
          {editId&&<div className="flex flex-wrap items-end gap-2 border-t border-[#424b51] bg-[#22292e] px-3 py-2"><span className="mr-2 text-[10px] font-semibold text-[#d0aa65]">Modify SL / TP</span><label className="text-[9px] text-[#8e9ba3]">Stop Loss<input className="terminal-input ml-2 w-32" value={editSL} onChange={(e)=>setEditSL(e.target.value)} type="number" step="any"/></label><label className="text-[9px] text-[#8e9ba3]">Take Profit<input className="terminal-input ml-2 w-32" value={editTP} onChange={(e)=>setEditTP(e.target.value)} type="number" step="any"/></label><button onClick={()=>void saveEdit(editId)} disabled={workingId===editId} className="inline-flex items-center gap-1 rounded bg-[#bd862e] px-3 py-1.5 text-[9px] font-bold text-[#171a1c]"><Check size={11}/> Apply</button><button onClick={()=>setEditId(null)} className="px-2 py-1.5 text-[9px] text-[#9ba6ad]">Cancel</button></div>}
          <div className="border-t border-[#30383d] px-3 py-1.5 text-[9px] text-[#7f8b94]">Positions: {positions.length} · Floating P/L: {pnl(positions.reduce((total,pos)=>total+pos.profit,0))} · Pending orders: {pendingOrders.length}</div>
          {pendingOrders.length>0&&<><div className="border-y border-[#3a4248] bg-[#22282d] px-3 py-1.5 text-[9px] font-bold uppercase tracking-widest text-[#aab4bc]">Pending Orders</div><table className="w-full text-[10px]"><thead className="text-[#87949c]"><tr>{['Symbol','Ticket','Type','Volume','Price','S / L','T / P','Status',''].map((h)=><th key={h} className="px-2 py-1 text-right first:text-left">{h}</th>)}</tr></thead><tbody>{pendingOrders.map((order)=><tr key={order.id} className="border-t border-[#323b41]"><td className="px-2 py-1.5">{order.symbol}</td><td className="px-2 py-1.5 text-right">{order.id.slice(0,8)}</td><td className="px-2 py-1.5 text-right">{order.execution.replace('_',' ').toUpperCase()}</td><td className="px-2 py-1.5 text-right">{order.volume}</td><td className="px-2 py-1.5 text-right">{order.price}</td><td className="px-2 py-1.5 text-right">{order.stopLoss??'—'}</td><td className="px-2 py-1.5 text-right">{order.takeProfit??'—'}</td><td className="px-2 py-1.5 text-right">{order.status}</td><td className="px-2 py-1.5 text-right"><button onClick={()=>void cancelOrder(order)} disabled={workingId===order.id} className="text-[#e98383] hover:text-white">Cancel</button></td></tr>)}</tbody></table></>}
        </div>}
        {tab==='history'&&<table className="w-full min-w-[680px] border-collapse text-[10px]"><thead className="sticky top-0 bg-[#252d32] text-[#9ba7af]"><tr>{['Symbol','Ticket','Open time','Close time','Type','Volume','Entry','Exit','Commission','Profit'].map((h)=><th key={h} className="px-2 py-1.5 text-right font-medium first:text-left">{h}</th>)}</tr></thead><tbody>{deals.length===0?<tr><td colSpan={10} className="py-8 text-center text-[#7e8a92]">No closed trades in history</td></tr>:deals.map((deal)=><tr key={deal.id} className="border-b border-[#333b41]/70 hover:bg-[#252c31]"><td className="px-2 py-1.5">{deal.symbol}</td><td className="px-2 py-1.5 text-right">{deal.id.slice(0,8)}</td><td className="px-2 py-1.5 text-right">{dateTime(deal.openedAt)}</td><td className="px-2 py-1.5 text-right">{dateTime(deal.closedAt||0)}</td><td className="px-2 py-1.5 text-right">{deal.direction.toUpperCase()}</td><td className="px-2 py-1.5 text-right">{deal.volume}</td><td className="px-2 py-1.5 text-right">{deal.entryPrice}</td><td className="px-2 py-1.5 text-right">{deal.exitPrice??'—'}</td><td className="px-2 py-1.5 text-right">{money(deal.commission,account.currency)}</td><td className="px-2 py-1.5 text-right">{pnl(deal.profit)}</td></tr>)}</tbody></table>}
        {tab==='account'&&<div className="grid max-w-4xl grid-cols-1 gap-2 p-3 sm:grid-cols-2 lg:grid-cols-3">{[['Account',account.login],['Name',account.name],['Server',account.server],['Currency',account.currency],['Leverage',`1:${account.leverage}`],['Account type',account.type.toUpperCase()],['Balance',money(account.balance,account.currency)],['Credit',money(account.credit,account.currency)],['Equity',money(account.equity,account.currency)],['Margin',money(account.usedMargin,account.currency)],['Free margin',money(account.freeMargin,account.currency)],['Margin level',account.marginLevel==null?'—':`${account.marginLevel.toFixed(2)}%`]].map(([label,value])=><div key={label} className="rounded border border-[#343d43] bg-[#20262b] p-2"><div className="text-[9px] uppercase tracking-widest text-[#82909a]">{label}</div><div className="mt-1 font-mono text-[11px] text-[#e4e9ec]">{value}</div></div>)}</div>}
        {tab==='journal'&&<table className="w-full min-w-[520px] text-[10px]"><thead className="sticky top-0 bg-[#252d32] text-[#98a4ac]"><tr>{['Time','Type','Description','Amount','Balance'].map((h)=><th key={h} className="px-3 py-1.5 text-left">{h}</th>)}</tr></thead><tbody>{ledger.length===0?<tr><td colSpan={5} className="py-8 text-center text-[#7e8a92]">No account ledger entries</td></tr>:ledger.map((entry)=><tr key={entry.id} className="border-t border-[#333b41]"><td className="px-3 py-1.5">{dateTime(entry.createdAt)}</td><td className="px-3 py-1.5">{entry.type}</td><td className="px-3 py-1.5">{entry.description}</td><td className="px-3 py-1.5">{pnl(entry.amount)}</td><td className="px-3 py-1.5">{money(entry.balanceAfter,account.currency)}</td></tr>)}</tbody></table>}
      </div>
      <div className="flex h-6 shrink-0 items-center justify-between border-t border-[#30383d] px-3 text-[9px] text-[#75828a]"><span>{tab.toUpperCase()} · {account.login}</span><span>{loading?'Refreshing…':'Auto-refresh 5s'} · Demo server</span></div>
    </>}
  </section>;
}
