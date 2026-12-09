import { Fragment, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { market, type Instrument, type Tick } from '@/lib/api';
import { onMessage, subscribe, unsubscribe } from '@/lib/ws';
import { CandlestickChart, ChevronDown, ChevronRight, Compass, Search, Star } from 'lucide-react';
interface Props { selectedSymbol?: string; onSelectSymbol?: (symbol: string) => void; initialTab?: 'watch'|'navigator'; fixedTab?: boolean; }
const GROUPS = [{ key: 'forex', label: 'Forex' }, { key: 'gold', label: 'Metals' }, { key: 'indices', label: 'Indices' }, { key: 'crypto', label: 'Crypto' }, { key: 'synthetic', label: 'Synthetic' }];
export default function MarketWatch({ selectedSymbol, onSelectSymbol, initialTab = 'watch', fixedTab = false }: Props) {
  const { token } = useAuth();
  const [tab, setTab] = useState<'watch'|'navigator'>(initialTab);
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [ticks, setTicks] = useState<Record<string, Tick>>({});
  const [query, setQuery] = useState('');
  const [favourites, setFavourites] = useState<string[]>([]);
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
  const toggleGroup = (key: string) => setCollapsed((current)=>current.includes(key)?current.filter((v)=>v!==key):[...current,key]);
  const visibleGroups = useMemo(()=>GROUPS.map((group)=>({...group, rows:instruments.filter((i)=>i.category===group.key && (i.symbol.toLowerCase().includes(query.toLowerCase()) || i.name.toLowerCase().includes(query.toLowerCase())))})).filter((g)=>g.rows.length),[instruments,query]);
  const format = (n:number|undefined,digits:number)=>n==null?'—':n.toFixed(digits);
  const toggleFavourite = (symbol:string) => setFavourites((prev)=>prev.includes(symbol)?prev.filter((v)=>v!==symbol):[...prev,symbol]);
  return <section className="flex h-full min-h-0 flex-col bg-[#1b2024] text-[#d9dfe3]">
    {!fixedTab && <div className="flex h-8 items-center gap-1 border-b border-[#343b40] px-2">
      <button onClick={()=>setTab('watch')} className={tab==='watch'?'side-tab-active':'side-tab'}><CandlestickChart size={12}/> Market Watch</button>
      <button onClick={()=>setTab('navigator')} className={tab==='navigator'?'side-tab-active':'side-tab'}><Compass size={12}/> Navigator</button>
    </div>}
    {tab==='watch'? <>
      <div className="flex items-center justify-between border-b border-[#30373c] px-3 py-2 text-[10px]"><span className="font-semibold uppercase tracking-widest text-[#aeb8c0]">Symbols</span><span className="text-[#79858e]">{instruments.length} symbols</span></div>
      <div className="mx-2 my-2 flex items-center gap-2 rounded border border-[#3b444b] bg-[#121619] px-2"><Search size={12} className="text-[#7e8b94]"/><input className="min-w-0 flex-1 bg-transparent py-1.5 text-[10px] outline-none placeholder:text-[#75818a]" placeholder="Find symbol" value={query} onChange={(e)=>setQuery(e.target.value)}/></div>
      {loading ? <div className="p-4 text-center text-[10px] text-[#8a969e]">Loading symbols…</div> : error ? <div className="p-3 text-[10px] text-[#ef8585]">{error}</div> : <div className="min-h-0 flex-1 overflow-auto scrollbar-thin">
        <table className="w-full border-collapse text-[10px]">
          <thead className="sticky top-0 z-10 bg-[#20262b] text-[#94a0a8]"><tr><th className="px-2 py-1 text-left font-medium">Symbol</th><th className="px-1 py-1 text-right font-medium">Bid</th><th className="px-1 py-1 text-right font-medium">Ask</th><th className="px-2 py-1 text-right font-medium">!</th></tr></thead>
          <tbody>{visibleGroups.map((group)=><Fragment key={group.key}><tr className="cursor-pointer bg-[#262d32] text-[#c7d0d6]" onClick={()=>toggleGroup(group.key)}><td colSpan={4} className="px-2 py-1"><span className="inline-flex items-center gap-1">{collapsed.includes(group.key)?<ChevronRight size={11}/>:<ChevronDown size={11}/>} {group.label}</span></td></tr>{!collapsed.includes(group.key)&&group.rows.map((item)=>{const tick=ticks[item.symbol];const selected=item.symbol===selectedSymbol;return <tr key={item.symbol} onClick={()=>onSelectSymbol?.(item.symbol)} className={['cursor-pointer border-b border-[#30383d]/60 hover:bg-[#303940]',selected?'bg-[#3b4248]':''].join(' ')}><td className="px-2 py-1.5 font-semibold">{item.symbol}</td><td className={['px-1 py-1.5 text-right font-mono',tick?'text-[#cbd7dc]':'text-[#72808a]'].join(' ')}>{format(tick?.bid,item.digits)}</td><td className="px-1 py-1.5 text-right font-mono">{format(tick?.ask,item.digits)}</td><td className="px-2 py-1 text-right"><button aria-label={favourites.includes(item.symbol)?'Remove favourite':'Add favourite'} onClick={(e)=>{e.stopPropagation();toggleFavourite(item.symbol);}} className={favourites.includes(item.symbol)?'text-[#e3b341]':'text-[#56616a] hover:text-[#e3b341]'}><Star size={11} fill={favourites.includes(item.symbol)?'currentColor':'none'}/></button></td></tr>})}</Fragment>)}</tbody>
        </table>
      </div>}
      <div className="flex h-6 items-center justify-between border-t border-[#30373c] px-2 text-[9px] text-[#7b8790]"><span>Right-click · Symbols</span><span>Market Watch</span></div>
    </> : <div className="min-h-0 flex-1 overflow-auto p-2 text-[11px]">
      <div className="mb-2 text-[10px] font-semibold uppercase tracking-widest text-[#83909a]">Accounts</div><div className="tree-row">▾ <span className="text-[#d3a24d]">Demo Account</span></div>
      <div className="tree-row pl-6">▸ Accounts</div><div className="tree-row pl-6">▸ Indicators</div><div className="tree-row pl-6">▸ Expert Advisors</div><div className="tree-row pl-6">▸ Scripts</div>
      <div className="mb-2 mt-5 text-[10px] font-semibold uppercase tracking-widest text-[#83909a]">Market</div>{GROUPS.map((group)=><div key={group.key} className="tree-row cursor-pointer" onClick={()=>setQuery(group.key)}>▸ {group.label}</div>)}
      <p className="mt-4 border-t border-[#333b40] pt-3 text-[9px] leading-relaxed text-[#75818a]">Navigator shortcuts · Drag indicators and symbols to the chart when supported by the connected terminal.</p>
    </div>}
  </section>;
}
