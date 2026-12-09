import { Fragment, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { market, type Instrument, type Tick } from '@/lib/api';
import { onMessage, subscribe, unsubscribe } from '@/lib/ws';
import { CandlestickChart, ChevronRight, Compass, Search } from 'lucide-react';
interface Props { selectedSymbol?: string; onSelectSymbol?: (symbol: string) => void; initialTab?: 'watch'|'navigator'; fixedTab?: boolean; }
const GROUPS = [{ key: 'forex', label: 'Forex' }, { key: 'gold', label: 'Metals' }, { key: 'indices', label: 'Indices' }, { key: 'crypto', label: 'Crypto' }, { key: 'synthetic', label: 'Synthetic' }];
export default function MarketWatch({ selectedSymbol, onSelectSymbol, initialTab = 'watch', fixedTab = false }: Props) {
  const { token } = useAuth();
  const [tab, setTab] = useState<'watch'|'navigator'>(initialTab);
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [ticks, setTicks] = useState<Record<string, Tick>>({});
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    market.instruments().then(({ instruments: rows }) => { if (!cancelled) { setInstruments(rows.filter((i)=>i.isVisible)); setLoading(false); } })
      .catch((err)=>{ if (!cancelled) { setError(err.message); setLoading(false); } });
    return () => { cancelled = true; };
  }, [token]);
  useEffect(() => {
    if (!token) return;
    const unsubscribeHandler = onMessage((message: any) => {
      if (message.type === 'tick' && message.symbol) setTicks((prev)=>({...prev,[message.symbol]:message}));
    });
    return unsubscribeHandler;
  }, [token]);
  useEffect(() => {
    if (!instruments.length) return;
    const symbols = instruments.map((i)=>i.symbol);
    subscribe(symbols);
    return () => unsubscribe(symbols);
  }, [instruments]);
  const visibleRows = useMemo(()=>instruments.filter((i)=>i.symbol.toLowerCase().includes(query.toLowerCase()) || i.name.toLowerCase().includes(query.toLowerCase())),[instruments,query]);
  const format = (n:number|undefined,digits:number)=>n==null?'—':n.toFixed(digits);
  const formatTime = (timestamp:number|undefined)=>timestamp?new Date(timestamp).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'}):'—';
  const toggleGroup = (key: string) => setCollapsed((current)=>current.includes(key)?current.filter((v)=>v!==key):[...current,key]);
  return <section className="flex h-full min-h-0 flex-col bg-[#1b2024] text-[#d9dfe3]">
    {!fixedTab && <div className="flex h-8 items-center gap-1 border-b border-[#343b40] px-2">
      <button onClick={()=>setTab('watch')} className={tab==='watch'?'side-tab-active':'side-tab'}><CandlestickChart size={12}/> Market Watch</button>
      <button onClick={()=>setTab('navigator')} className={tab==='navigator'?'side-tab-active':'side-tab'}><Compass size={12}/> Navigator</button>
    </div>}
    {tab==='watch'? <>
      <div className="mx-2 my-2 flex items-center gap-2 rounded-sm border border-[#c5ccd2] bg-white px-2"><Search size={12} className="text-[#7e8b94]"/><input className="min-w-0 flex-1 bg-transparent py-1.5 text-[10px] text-[#20272c] outline-none placeholder:text-[#75818a]" placeholder="Find symbol" value={query} onChange={(e)=>setQuery(e.target.value)}/></div>
      {loading ? <div className="p-4 text-center text-[10px] text-[#8a969e]">Loading symbols…</div> : error ? <div className="p-3 text-[10px] text-[#a33]">{error}</div> : <div className="min-h-0 flex-1 overflow-auto scrollbar-thin">
        <table className="w-full border-collapse text-[10px]">
          <thead className="sticky top-0 z-10 bg-[#e8ecef] text-[#48545e]"><tr><th className="px-2 py-1 text-left font-medium">Symbol</th><th className="px-1 py-1 text-right font-medium">Bid</th><th className="px-1 py-1 text-right font-medium">Ask</th><th className="px-1 py-1 text-right font-medium">Spread</th></tr></thead>
          <tbody>{visibleRows.map((item)=>{const tick=ticks[item.symbol];const bid=tick?.bid??item.lastBid;const ask=tick?.ask??item.lastAsk;const spread=tick?.spread??item.lastSpread??item.spreadPoints;const move=item.dailyChangePercent??0;const selected=item.symbol===selectedSymbol;return <tr key={item.symbol} onDoubleClick={()=>onSelectSymbol?.(item.symbol)} onClick={()=>onSelectSymbol?.(item.symbol)} className={['cursor-pointer border-b border-[#e1e5e8] hover:bg-[#eaf2f8]',selected?'bg-[#dcebf7]':''].join(' ')}><td className="px-2 py-1.5 font-semibold text-[#25313a]">{item.symbol}<div className="text-[8px] font-normal text-[#84909a]">{item.name}</div></td><td className={['px-1 py-1.5 text-right font-mono',move>0?'text-[#1474bc]':move<0?'text-[#cf454c]':'text-[#505b63]'].join(' ')}>{format(bid,item.digits)}</td><td className={['px-1 py-1.5 text-right font-mono',move>0?'text-[#1474bc]':move<0?'text-[#cf454c]':'text-[#505b63]'].join(' ')}>{format(ask,item.digits)}</td><td className="px-1 py-1.5 text-right font-mono text-[#5f6b74]">{format(spread,0)}</td></tr>})}</tbody>
        </table>
        {!visibleRows.length&&<div className="p-4 text-center text-[10px] text-[#8a969e]">No matching instruments.</div>}
      </div>}
      <div className="flex h-6 items-center justify-between border-t border-[#c5ccd2] px-2 text-[9px] text-[#66737c]"><span>Symbols: {instruments.length} · Showing {visibleRows.length}</span><span>{ticks && Object.keys(ticks).length} quotes</span></div>
    </> : <div className="min-h-0 flex-1 overflow-auto p-2 text-[11px]">
      <div className="mb-2 text-[10px] font-semibold uppercase tracking-widest text-[#83909a]">Accounts</div><div className="tree-row">▾ <span className="text-[#d3a24d]">Demo Account</span></div>
      <div className="tree-row pl-6">▸ Accounts</div><div className="tree-row pl-6">▸ Indicators</div><div className="tree-row pl-6">▸ Expert Advisors</div><div className="tree-row pl-6">▸ Scripts</div>
      <div className="mb-2 mt-5 text-[10px] font-semibold uppercase tracking-widest text-[#83909a]">Market</div>{GROUPS.map((group)=><div key={group.key} className="tree-row cursor-pointer" onClick={()=>setQuery(group.key)}>▸ {group.label}</div>)}
      <p className="mt-4 border-t border-[#333b40] pt-3 text-[9px] leading-relaxed text-[#75818a]">Navigator shortcuts · Drag indicators and symbols to the chart when supported by the connected terminal.</p>
    </div>}
  </section>;
}
