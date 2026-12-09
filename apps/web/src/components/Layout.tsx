import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { accounts, type Account } from '@/lib/api';
import { onMessage } from '@/lib/ws';
import { Bell, ChevronRight, LayoutGrid, PanelLeft, Plus, Search, Settings2, Signal, X } from 'lucide-react';
import TopBar from './TopBar';
import MarketWatch from './MarketWatch';
import Chart from './Chart';
import TradePanel from './TradePanel';
import Terminal from './Terminal';
import MobileTerminal from './MobileTerminal';

type Menu='File'|'View'|'Insert'|'Charts'|'Tools'|'Window'|'Help';
const MENUS:Menu[]=['File','View','Insert','Charts','Tools','Window','Help'];
const MENU_ITEMS:Record<Menu,string[]>={
  File:['New Chart','New Order','Print','Exit'],
  View:['Market Watch','Navigator','Toolbox','Full Screen','Refresh'],
  Insert:['Indicators','SMA','EMA','Trendline','Horizontal Line','Fibonacci Retracement'],
  Charts:['Candlesticks','Line Chart','Zoom In','Zoom Out','Auto Scroll','Shift Chart'],
  Tools:['New Order','Options'],
  Window:['Tile Windows','Cascade Windows'],
  Help:['Help Topics','About MetaTrader 5'],
};
export default function Layout() {
  const {isAuthenticated,token}=useAuth();
  const [isMobile,setIsMobile]=useState(()=>typeof window!=='undefined'&&window.matchMedia('(max-width: 767px)').matches);
  const [selectedAccount,setSelectedAccount]=useState<Account|null>(null);
  const [accountOptions,setAccountOptions]=useState<Account[]>([]);
  const [selectedSymbol,setSelectedSymbol]=useState('EURUSD');
  const [openCharts,setOpenCharts]=useState<string[]>(['EURUSD']);
  const [connectionError,setConnectionError]=useState('');
  const [menu,setMenu]=useState<Menu|null>(null);
  const [watchVisible,setWatchVisible]=useState(true);
  const [navigatorVisible,setNavigatorVisible]=useState(true);
  const [toolboxVisible,setToolboxVisible]=useState(true);
  const [orderOpen,setOrderOpen]=useState(false);
  const [alertCount,setAlertCount]=useState(0);

  useEffect(()=>{
    const query=window.matchMedia('(max-width: 767px)');
    const update=()=>setIsMobile(query.matches);
    update();query.addEventListener('change',update);
    return()=>query.removeEventListener('change',update);
  },[]);

  useEffect(()=>{
    if(!isAuthenticated||!token)return;
    let cancelled=false;
    accounts.list().then(({accounts:rows})=>{
      if(!cancelled){setAccountOptions(rows);setSelectedAccount(current=>current&&rows.some(row=>row.id===current.id)?current:(rows[0]??null));if(!rows.length)setConnectionError('No trading account is assigned to this user.');}
    }).catch(error=>{if(!cancelled)setConnectionError(error instanceof Error?error.message:'Unable to connect to the trading server.');});
    return()=>{cancelled=true;};
  },[isAuthenticated,token]);

  useEffect(()=>{
    if(!isAuthenticated)return;
    const unsubscribe=onMessage((message:any)=>{
      if(message.type==='account'&&message.id)setSelectedAccount(current=>current?.id===message.id?{...current,...message}:current);
      if(message.type==='notification')setAlertCount(current=>current+1);
    });
    return unsubscribe;
  },[isAuthenticated]);

  useEffect(()=>{
    const handler=(event:KeyboardEvent)=>{
      if(event.key==='F9'){event.preventDefault();setOrderOpen(true);}
      if(event.ctrlKey&&event.key.toLowerCase()==='m'){event.preventDefault();setWatchVisible(value=>!value);}
      if(event.ctrlKey&&event.key.toLowerCase()==='n'){event.preventDefault();setNavigatorVisible(value=>!value);}
      if(event.ctrlKey&&event.key.toLowerCase()==='t'){event.preventDefault();setToolboxVisible(value=>!value);}
      if(event.key==='Escape'){setMenu(null);setOrderOpen(false);}
    };
    window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler);
  },[]);

  const updateAccount=useCallback((account:Account)=>setSelectedAccount(account),[]);
  const selectSymbol=(symbol:string)=>{
    setSelectedSymbol(symbol);setOpenCharts(current=>current.includes(symbol)?current:[...current,symbol]);
  };
  const closeChart=(symbol:string)=>{
    setOpenCharts(current=>{
      const next=current.filter(item=>item!==symbol);
      if(!next.length)return [selectedSymbol];
      if(selectedSymbol===symbol)setSelectedSymbol(next[next.length-1]);
      return next;
    });
  };
  const action=(item:string)=>{
    setMenu(null);
    if(item==='Market Watch')setWatchVisible(value=>!value);
    if(item==='Navigator')setNavigatorVisible(value=>!value);
    if(item==='Toolbox')setToolboxVisible(value=>!value);
    if(item==='New Chart')selectSymbol(selectedSymbol);
    if(item==='New Order')setOrderOpen(true);
    if(item==='Print')window.print();
    if(item==='Full Screen')document.documentElement.requestFullscreen?.().catch(()=>undefined);
    if(item==='Refresh')window.location.reload();
    if(item==='About MetaTrader 5')window.alert('Independent MT5-style demo terminal. This is not MetaQuotes software and does not connect to a live broker.');
    if(['SMA','EMA','Trendline','Horizontal Line','Fibonacci Retracement','Candlesticks','Line Chart','Zoom In','Zoom Out','Auto Scroll','Shift Chart'].includes(item))window.dispatchEvent(new CustomEvent('mt5-chart-command',{detail:item}));
  };

  if(isMobile)return <MobileTerminal/>;

  if(!isAuthenticated)return <div className="desktop-shell"><TopBar/><div className="desktop-login-screen"><div className="desktop-login-box"><div className="desktop-login-mark">M</div><h1>MetaTrader 5</h1><p>Sign in to your demo trading account to open the trading terminal.</p><span>Demo trading environment</span></div></div></div>;

  return <div className="desktop-shell">
    <TopBar/>
    <nav className="desktop-menubar">
      {MENUS.map(name=><div className="desktop-menu-wrap" key={name}>
        <button onClick={()=>setMenu(current=>current===name?null:name)} onMouseEnter={()=>{if(menu)setMenu(name);}} className={menu===name?'selected':''}>{name}</button>
        {menu===name&&<div className="desktop-menu-dropdown">{MENU_ITEMS[name].map(item=><button key={item} onClick={()=>action(item)}>{item}</button>)}</div>}
      </div>)}
      <div className="desktop-menubar-spacer"/>
      <span className="desktop-server-state"><i/> Demo server · Simulated</span>
      <span className="desktop-alerts"><Bell size={12}/>{alertCount}</span>
    </nav>
    <div className="desktop-toolbar">
      <div className="desktop-toolbar-group">
        <button className={watchVisible?'on':''} title="Market Watch (Ctrl+M)" onClick={()=>setWatchVisible(value=>!value)}><PanelLeft size={15}/></button>
        <button className={navigatorVisible?'on':''} title="Navigator (Ctrl+N)" onClick={()=>setNavigatorVisible(value=>!value)}><Search size={15}/></button>
        <button className={toolboxVisible?'on':''} title="Toolbox (Ctrl+T)" onClick={()=>setToolboxVisible(value=>!value)}><LayoutGrid size={15}/></button>
      </div>
      <span className="desktop-toolbar-separator"/>
      <div className="desktop-toolbar-group">
        <button title="New Order (F9)" onClick={()=>setOrderOpen(true)}><Plus size={15}/> New Order</button>
        <button title="Indicators" onClick={()=>action('SMA')}><Settings2 size={15}/> Indicators</button>
      </div>
      <span className="desktop-toolbar-separator"/>
      <div className="desktop-toolbar-group">
        <button onClick={()=>action('Candlesticks')} title="Candlesticks">Candles</button>
        <button onClick={()=>action('Line Chart')} title="Line chart">Line</button>
        <button onClick={()=>action('Trendline')} title="Trend line">／</button>
        <button onClick={()=>action('Horizontal Line')} title="Horizontal line">━</button>
        <button onClick={()=>action('Fibonacci Retracement')} title="Fibonacci">F</button>
      </div>
      <div className="desktop-toolbar-account">
        <span>Account</span>
        <select aria-label="Trading account" value={selectedAccount?.id??''} onChange={event=>setSelectedAccount(accountOptions.find(account=>account.id===event.target.value)??null)}>
          {accountOptions.map(account=><option value={account.id} key={account.id}>{account.login} · {account.currency}</option>)}
        </select>
      </div>
    </div>

    {connectionError&&<div className="desktop-connection-error" role="alert">{connectionError}</div>}

    <div className={['desktop-workspace',toolboxVisible?'with-toolbox':'without-toolbox'].join(' ')}>
      <div className={['desktop-left-dock',(!watchVisible&&!navigatorVisible)?'collapsed':''].join(' ')}>
        {watchVisible&&<section className="desktop-dock-panel market-dock"><div className="desktop-dock-title">Market Watch <span>⌄</span></div><MarketWatch selectedSymbol={selectedSymbol} onSelectSymbol={selectSymbol} initialTab="watch" fixedTab/></section>}
        {navigatorVisible&&<section className="desktop-dock-panel navigator-dock"><div className="desktop-dock-title">Navigator <span>⌄</span></div><MarketWatch selectedSymbol={selectedSymbol} onSelectSymbol={selectSymbol} initialTab="navigator" fixedTab/></section>}
        {(!watchVisible&&!navigatorVisible)&&<button className="desktop-restore-dock" onClick={()=>setWatchVisible(true)}><ChevronRight size={15}/> Open Market Watch</button>}
      </div>
      <section className="desktop-chart-workspace">
        <div className="desktop-chart-caption"><span>{selectedSymbol}</span><span>, M15</span><div className="desktop-chart-caption-spacer"/><span>{selectedAccount?.name??'Demo Account'} · {selectedAccount?.currency??'USD'}</span><button onClick={()=>setOrderOpen(true)}>New Order</button></div>
        <Chart symbol={selectedSymbol}/>
        <div className="desktop-chart-tabs">{openCharts.map(chartSymbol=><button key={chartSymbol} className={chartSymbol===selectedSymbol?'active':''} onClick={()=>setSelectedSymbol(chartSymbol)}><span>{chartSymbol}, M15</span>{openCharts.length>1&&<i onClick={event=>{event.stopPropagation();closeChart(chartSymbol);}}><X size={10}/></i>}</button>)}</div>
      </section>
    </div>

    {toolboxVisible&&selectedAccount&&<div className="desktop-toolbox"><Terminal account={selectedAccount} onAccountUpdate={updateAccount}/></div>}
    <footer className="desktop-statusbar">
      <div><Signal size={12}/> Demo server connection</div>
      <span>{selectedAccount?.login??'No account'} · {selectedAccount?.currency??'—'} · Simulated execution</span>
      <span className="desktop-status-volume">●  Connected UI · Demo feed</span>
    </footer>

    {orderOpen&&selectedAccount&&<div className="desktop-modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)setOrderOpen(false);}}>
      <div className="desktop-order-modal"><div className="desktop-order-modal-title"><strong>New Order</strong><button onClick={()=>setOrderOpen(false)} aria-label="Close new order"><X size={16}/></button></div><TradePanel symbol={selectedSymbol} account={selectedAccount}/></div>
    </div>}
  </div>;
}
