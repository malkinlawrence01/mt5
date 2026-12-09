import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { accounts, type Account } from '@/lib/api';
import { onMessage } from '@/lib/ws';
import { Bell, ChartCandlestick, LayoutGrid, Monitor, PanelLeft, PanelRight, SlidersHorizontal, Wallet } from 'lucide-react';
import TopBar from './TopBar';
import MarketWatch from './MarketWatch';
import Chart from './Chart';
import TradePanel from './TradePanel';
import Terminal from './Terminal';

type Menu = 'File'|'View'|'Insert'|'Charts'|'Tools'|'Window'|'Help';
const MENUS:Menu[]=['File','View','Insert','Charts','Tools','Window','Help'];
export default function Layout() {
  const {isAuthenticated,token}=useAuth();
  const [selectedAccount,setSelectedAccount]=useState<Account|null>(null);
  const [accountOptions,setAccountOptions]=useState<Account[]>([]);
  const [selectedSymbol,setSelectedSymbol]=useState('EURUSD');
  const [connectionError,setConnectionError]=useState('');
  const [menu,setMenu]=useState<Menu|null>(null);
  const [watchVisible,setWatchVisible]=useState(true);
  const [tradeVisible,setTradeVisible]=useState(true);
  const [terminalVisible,setTerminalVisible]=useState(true);
  const [mobilePanel,setMobilePanel]=useState<'chart'|'watch'|'trade'>('chart');
  const [alertCount,setAlertCount]=useState(0);
  useEffect(()=>{
    if(!isAuthenticated||!token)return;
    let cancelled=false;
    accounts.list().then(({accounts:rows})=>{if(!cancelled){setAccountOptions(rows);if(rows.length)setSelectedAccount(rows[0]);if(!rows.length)setConnectionError('No trading account is assigned to this user.');}})
      .catch((error)=>{if(!cancelled)setConnectionError(error instanceof Error?error.message:'Unable to connect to the trading server.');});
    return()=>{cancelled=true;};
  },[isAuthenticated,token]);
  useEffect(()=>{
    if(!isAuthenticated)return;
    const unsubscribe=onMessage((message:any)=>{
      if(message.type==='account'&&message.id)setSelectedAccount((current)=>current?.id===message.id?{...current,...message}:current);
      if(message.type==='notification')setAlertCount((current)=>current+1);
    });
    return unsubscribe;
  },[isAuthenticated]);
  const updateAccount=useCallback((account:Account)=>setSelectedAccount(account),[]);
  const handleMenuAction=(action:string)=>{
    setMenu(null);
    if(action==='Market Watch')setWatchVisible((value)=>!value);
    if(action==='Navigator')setWatchVisible(true);
    if(action==='Trade Panel')setTradeVisible((value)=>!value);
    if(action==='Toolbox')setTerminalVisible((value)=>!value);
    if(action==='New Chart')setMobilePanel('chart');
    if(action==='New Order')setMobilePanel('trade');
    if(action==='Print')window.print();
    if(action==='About MetaTrader 5')window.alert('MT5-style demo terminal. This independent project is not MetaQuotes software and does not connect to a live broker.');
    if(['SMA','EMA','Trendline','Horizontal Line','Fibonacci Retracement','Candlesticks','Line Chart','Zoom In','Zoom Out','Auto Scroll'].includes(action))window.dispatchEvent(new CustomEvent('mt5-chart-command',{detail:action}));
    if(action==='Refresh')window.location.reload();
    if(action==='Full screen')document.documentElement.requestFullscreen?.().catch(()=>undefined);
  };
  const menuItems:Record<Menu,string[]>={File:['New Chart','Print'],View:['Market Watch','Navigator','Trade Panel','Toolbox','Full screen','Refresh'],Insert:['SMA','EMA','Trendline','Horizontal Line','Fibonacci Retracement'],Charts:['Candlesticks','Line Chart','Zoom In','Zoom Out','Auto Scroll'],Tools:['New Order'],Window:['Full screen'],Help:['About MetaTrader 5']};
  if(!isAuthenticated)return <div className="flex h-screen flex-col bg-[#161a1e] text-[#e4e8eb]"><TopBar/><main className="flex flex-1 items-center justify-center p-6"><div className="w-full max-w-md rounded border border-[#3d474e] bg-[#20262b] p-6 text-center shadow-xl"><div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded bg-[#c98d2f] text-2xl font-black text-[#171a1c]">M</div><h1 className="text-lg font-semibold">MetaTrader 5 Desktop Terminal</h1><p className="mt-2 text-xs leading-relaxed text-[#9da8b0]">Sign in to your demo trading account to access Market Watch, charts, order execution and the Toolbox.</p><div className="mt-5 text-[10px] text-[#76838b]">Demo environment · No real-money broker connection</div></div></main></div>;
  return <div className="flex h-screen min-h-[520px] flex-col overflow-hidden bg-[#171c20] text-[#e1e6e9]">
    <TopBar/>
    <nav className="relative z-30 flex h-7 shrink-0 items-center border-b border-[#343c42] bg-[#252b30] px-1 text-[10px]">
      {MENUS.map((name)=><div className="relative" key={name}><button onClick={()=>setMenu((value)=>value===name?null:name)} onMouseEnter={()=>{if(menu)setMenu(name);}} className={['px-2 py-1 hover:bg-[#3a4248]',menu===name?'bg-[#3a4248] text-white':'text-[#c0c8ce]'].join(' ')}>{name}</button>{menu===name&&<div className="absolute left-0 top-7 z-40 min-w-44 border border-[#475159] bg-[#252c31] py-1 shadow-2xl">{menuItems[name].map((item)=><button key={item} onClick={()=>handleMenuAction(item)} className="block w-full px-3 py-1.5 text-left text-[10px] text-[#d6dde1] hover:bg-[#3b454c]">{item}</button>)}</div>}</div>)}
      <div className="ml-auto flex items-center gap-3 pr-2 text-[9px] text-[#89959d]"><span className="hidden sm:inline">Demo server</span><span className="flex items-center gap-1 text-[#d5a34a]"><span className="h-1.5 w-1.5 rounded-full bg-[#d5a34a]"/> SIMULATED</span><span className="flex items-center gap-1"><Bell size={11}/>{alertCount}</span></div>
    </nav>
    <div className="flex h-9 shrink-0 flex-wrap items-center gap-1 border-b border-[#333c42] bg-[#20262b] px-2">
      <button onClick={()=>setWatchVisible((value)=>!value)} title="Toggle Market Watch / Navigator" className={watchVisible?'toolbar-active':'toolbar-button'}><PanelLeft size={13}/></button>
      <button onClick={()=>setTradeVisible((value)=>!value)} title="Toggle New Order panel" className={tradeVisible?'toolbar-active':'toolbar-button'}><PanelRight size={13}/></button>
      <button onClick={()=>setTerminalVisible((value)=>!value)} title="Toggle Toolbox" className={terminalVisible?'toolbar-active':'toolbar-button'}><LayoutGrid size={13}/></button>
      <span className="mx-1 h-5 border-l border-[#3b444b]"/>
      <button onClick={()=>setMobilePanel('chart')} className="toolbar-button" title="Chart"><ChartCandlestick size={13}/></button>
      <button onClick={()=>setMobilePanel('watch')} className="toolbar-button" title="Market Watch"><SlidersHorizontal size={13}/></button>
      <button onClick={()=>setMobilePanel('trade')} className="toolbar-button" title="Trade"><Wallet size={13}/></button>
      <span className="mx-1 h-5 border-l border-[#3b444b]"/>
      <span className="hidden text-[10px] text-[#96a2aa] sm:inline">Profile</span><select aria-label="Trading account" value={selectedAccount?.id??''} onChange={(event)=>setSelectedAccount(accountOptions.find((account)=>account.id===event.target.value)??null)} className="rounded border border-[#47525a] bg-[#151a1d] px-2 py-1 font-mono text-[10px] text-[#d8e0e4]">{accountOptions.map((account)=><option value={account.id} key={account.id}>{account.login} · {account.currency}</option>)}</select>
      <span className="ml-auto hidden items-center gap-1 text-[9px] text-[#89969e] md:flex"><Monitor size={12}/> Trading workspace</span>
    </div>
    {connectionError&&<div className="flex shrink-0 items-center gap-2 border-b border-[#8b5050] bg-[#3a2828] px-3 py-1.5 text-[10px] text-[#ffb2b2]">⚠ {connectionError}</div>}
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      {watchVisible&&<aside className={['min-h-0 border-b border-[#394248] lg:w-[260px] lg:shrink-0 lg:border-b-0 lg:border-r',mobilePanel==='watch'?'flex h-[38vh]':'hidden lg:flex'].join(' ')}><MarketWatch selectedSymbol={selectedSymbol} onSelectSymbol={(symbol)=>{setSelectedSymbol(symbol);setMobilePanel('chart');}}/></aside>}
      <main className={['flex min-h-0 flex-1 flex-col',mobilePanel==='chart'?'flex':'hidden lg:flex'].join(' ')}>
        <div className="flex h-7 shrink-0 items-center gap-2 border-b border-[#30383e] bg-[#22292e] px-3 text-[10px]"><span className="font-semibold text-[#d2dbe0]">{selectedSymbol}</span><span className="text-[#84919a]">, M15</span><div className="ml-auto font-mono text-[9px] text-[#88959d]">{selectedAccount?.name??'No account selected'} · {selectedAccount?.currency??'USD'}</div></div>
        <Chart symbol={selectedSymbol}/>
      </main>
      {tradeVisible&&selectedAccount&&<aside className={['min-h-0 border-t border-[#384149] lg:w-[255px] lg:shrink-0 lg:border-l lg:border-t-0',mobilePanel==='trade'?'flex max-h-[42vh]':'hidden lg:flex'].join(' ')}><TradePanel symbol={selectedSymbol} account={selectedAccount}/></aside>}
    </div>
    {terminalVisible&&selectedAccount&&<div className="h-[230px] shrink-0 lg:h-[250px]"><Terminal account={selectedAccount} onAccountUpdate={updateAccount}/></div>}
    <footer className="flex h-5 shrink-0 items-center justify-between border-t border-[#30383e] bg-[#20262b] px-2 text-[9px] text-[#7c8991]"><span>MetaTrader 5 · Demo Terminal</span><span>Netting account · {selectedAccount?.currency??'—'} · Simulated quotes</span></footer>
  </div>;
}
