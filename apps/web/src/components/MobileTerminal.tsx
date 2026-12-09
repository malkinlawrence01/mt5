import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ChartCandlestick, Check, Clock3, LogOut, Menu, MessageSquareText, MoreHorizontal, Pencil, Plus, Search, Settings, Wallet, X, List } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { accounts, market, trading, type Account, type Deal, type Instrument, type Order, type Position, type Tick } from '@/lib/api';
import { onMessage, subscribe, unsubscribe } from '@/lib/ws';
import Chart from './Chart';

type MobileTab = 'quotes'|'chart'|'trade'|'history'|'messages'|'settings';
type Execution = 'market'|'buy_limit'|'sell_limit'|'buy_stop'|'sell_stop';
const NAV: { id: MobileTab; label: string; Icon: typeof ChartCandlestick }[] = [
  {id:'quotes',label:'Quotes',Icon:List},{id:'chart',label:'Charts',Icon:ChartCandlestick},{id:'trade',label:'Trade',Icon:Wallet},{id:'history',label:'History',Icon:Clock3},{id:'messages',label:'Messages',Icon:MessageSquareText},
];
const formatMoney=(value:number,currency:string)=>new Intl.NumberFormat('en-US',{style:'currency',currency,minimumFractionDigits:2,maximumFractionDigits:2}).format(value||0);
const formatTime=(value:number)=>value?new Date(value).toLocaleString(): '—';

export default function MobileTerminal() {
  const {user,token,isAuthenticated,login,logout}=useAuth();
  const [tab,setTab]=useState<MobileTab>('quotes');
  const [drawerOpen,setDrawerOpen]=useState(false);
  const [account,setAccount]=useState<Account|null>(null);
  const [accountsList,setAccountsList]=useState<Account[]>([]);
  const [instruments,setInstruments]=useState<Instrument[]>([]);
  const [allInstruments,setAllInstruments]=useState<Instrument[]>([]);
  const [showAddSymbols,setShowAddSymbols]=useState(false);
  const [addSearch,setAddSearch]=useState('');
  const [quoteEditMode,setQuoteEditMode]=useState(false);
  const [ticks,setTicks]=useState<Record<string,Tick>>({});
  const [positions,setPositions]=useState<Position[]>([]);
  const [orders,setOrders]=useState<Order[]>([]);
  const [editId,setEditId]=useState<string|null>(null);
  const [editSL,setEditSL]=useState('');
  const [editTP,setEditTP]=useState('');
  const [editBusy,setEditBusy]=useState(false);
  const [deals,setDeals]=useState<Deal[]>([]);
  const [symbol,setSymbol]=useState('EURUSD');
  const [search,setSearch]=useState('');
  const [showSearch,setShowSearch]=useState(false);
  const [showOrder,setShowOrder]=useState(false);
  const [execution,setExecution]=useState<Execution>('market');
  const [direction,setDirection]=useState<'buy'|'sell'>('buy');
  const [volume,setVolume]=useState('0.01');
  const [price,setPrice]=useState('');
  const [sl,setSl]=useState('');
  const [tp,setTp]=useState('');
  const [orderBusy,setOrderBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [signingIn,setSigningIn]=useState(false);
  const [loginError,setLoginError]=useState('');

  useEffect(()=>{
    if(!token)return;
    let active=true;
    market.instruments().then(({instruments:rows})=>{if(active){const visible=rows.filter(row=>row.isVisible);setAllInstruments(rows);setInstruments(visible);if(visible.length&&!visible.some(row=>row.symbol===symbol))setSymbol(visible[0].symbol);setLoading(false);}})
      .catch(err=>{if(active){setError(err instanceof Error?err.message:'Unable to load symbols.');setLoading(false);}});
    accounts.list().then(({accounts:rows})=>{if(active){setAccountsList(rows);setAccount(rows[0]??null);}})
      .catch(err=>{if(active)setError(err instanceof Error?err.message:'Unable to load account.');});
    return()=>{active=false;};
  },[token]);

  useEffect(()=>{
    if(!token)return;
    const symbols=instruments.map(item=>item.symbol);
    if(symbols.length)subscribe(symbols);
    const off=onMessage((message:any)=>{
      if(message.type==='tick'&&message.symbol)setTicks(previous=>({...previous,[message.symbol]:message}));
      if(message.type==='account'&&message.id)setAccount(current=>current?.id===message.id?{...current,...message}:current);
    });
    return()=>{off();if(symbols.length)unsubscribe(symbols);};
  },[token,instruments]);

  const refreshAccountData=useCallback(async()=>{
    if(!account?.id)return;
    try{
      const [accountResult,positionResult,orderResult]=await Promise.all([accounts.get(account.id),trading.positions(account.id),trading.orders(account.id)]);
      setAccount(accountResult.account);setPositions(positionResult.positions||[]);setOrders(orderResult.orders||[]);
    }catch(err){setError(err instanceof Error?err.message:'Unable to refresh account data.');}
  },[account?.id]);

  useEffect(()=>{
    if(!isAuthenticated||!account?.id)return;
    void refreshAccountData();
    const interval=window.setInterval(()=>void refreshAccountData(),5000);
    return()=>window.clearInterval(interval);
  },[isAuthenticated,account?.id,refreshAccountData]);

  useEffect(()=>{
    if(!isAuthenticated||!account?.id||tab!=='history')return;
    let active=true;
    trading.deals(account.id).then(({data})=>{if(active)setDeals(data||[]);})
      .catch(err=>{if(active)setError(err instanceof Error?err.message:'Unable to load history.');});
    return()=>{active=false;};
  },[isAuthenticated,account?.id,tab]);

  const visibleInstruments=useMemo(()=>{
    const query=search.trim().toLowerCase();
    return instruments.filter(item=>!query||item.symbol.toLowerCase().includes(query)||item.name.toLowerCase().includes(query));
  },[instruments,search]);
  const activeInstrument=instruments.find(item=>item.symbol===symbol);
  const activeTick=ticks[symbol];
  const digits=activeInstrument?.digits??(symbol.includes('JPY')?3:5);

  const placeOrder=async(event:FormEvent)=>{
    event.preventDefault();if(!account)return;
    setOrderBusy(true);setNotice('');setError('');
    try{
      const lots=Number(volume);
      if(!Number.isFinite(lots)||lots<=0)throw new Error('Enter a valid volume.');
      const payload:{accountId:string;symbol:string;type:string;execution:string;direction:string;volume:number;price?:number;stopLoss?:number;takeProfit?:number}={accountId:account.id,symbol,type:execution==='market'?'market':'pending',execution,direction,volume:lots};
      if(execution!=='market'){const entry=Number(price);if(!price.trim()||!Number.isFinite(entry)||entry<=0)throw new Error('Enter a valid pending order price.');payload.price=entry;}
      if(sl.trim())payload.stopLoss=Number(sl);
      if(tp.trim())payload.takeProfit=Number(tp);
      const result=await trading.placeOrder(payload);
      setNotice(result.position?'Position opened successfully.':'Pending order placed successfully.');
      setShowOrder(false);setSl('');setTp('');setPrice('');await refreshAccountData();
    }catch(err){setError(err instanceof Error?err.message:'The order could not be submitted.');}
    finally{setOrderBusy(false);}
  };

  const submitLogin=async(event:FormEvent)=>{
    event.preventDefault();setSigningIn(true);setLoginError('');
    const result=await login(email.trim(),password);
    if(!result.ok)setLoginError(result.error||'Sign in failed.');
    else{setEmail('');setPassword('');}
    setSigningIn(false);
  };

  const pendingOrders=orders.filter(order=>order.status==='pending'||order.status==='new');
  const saveProtection=async(id:string)=>{
    setEditBusy(true);setError('');
    try{
      const body:{stopLoss?:number;takeProfit?:number}={};
      if(editSL.trim())body.stopLoss=Number(editSL);
      if(editTP.trim())body.takeProfit=Number(editTP);
      if(!Object.keys(body).length)throw new Error('Enter a Stop Loss or Take Profit value.');
      await trading.modifyPosition(id,body);setEditId(null);setNotice('Position protection updated.');await refreshAccountData();
    }catch(err){setError(err instanceof Error?err.message:'Could not update protection.');}
    finally{setEditBusy(false);}
  };
  const cancelPending=async(id:string)=>{
    setError('');
    try{await trading.cancelOrder(id);setNotice('Pending order cancelled.');await refreshAccountData();}
    catch(err){setError(err instanceof Error?err.message:'Could not cancel pending order.');}
  };

  const closePosition=async(position:Position)=>{
    setError('');setNotice('');
    try{await trading.closePosition(position.id);setNotice(position.symbol+' position closed.');await refreshAccountData();}
    catch(err){setError(err instanceof Error?err.message:'Unable to close position.');}
  };

  if(!isAuthenticated){
    return <div className="mobile-login min-h-screen">
      <header className="mobile-topbar"><div className="mobile-brand-mark">M</div><div><strong>MetaTrader 5</strong><small>Trading platform</small></div></header>
      <main className="mobile-login-card">
        <div className="mobile-login-logo">M</div><h1>Sign in to your account</h1><p>Connect to your demo trading account.</p>
        <form onSubmit={submitLogin} className="mobile-form">
          <label>Email<input autoComplete="username" type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="Email address"/></label>
          <label>Password<input autoComplete="current-password" type="password" required value={password} onChange={e=>setPassword(e.target.value)} placeholder="Password"/></label>
          {loginError&&<div className="mobile-error">{loginError}</div>}
          <button className="mobile-primary-button" disabled={signingIn}>{signingIn?'Signing in…':'Sign in'}</button>
        </form>
        <small className="mobile-demo-note">Demo environment · Simulated trading</small>
      </main>
    </div>;
  }

  return <div className="mobile-terminal">
    <header className="mt5-mobile-header">
      <button className="mt5-mobile-menu" aria-label="Open navigation" onClick={()=>setDrawerOpen(true)}><Menu size={22}/></button>
      <div className="mt5-mobile-title">{tab==='trade'&&showOrder?'New Order':tab==='chart'?'Chart':tab==='messages'?'Messages':tab==='settings'?'Settings':tab==='history'?'History':'Quotes'}</div>
      <div className="mt5-mobile-actions">
        {tab==='quotes'&&<button aria-label="Search symbols" onClick={()=>setShowSearch(value=>!value)}><Search size={20}/></button>}
        {tab==='quotes'&&<button aria-label="Add symbol" onClick={()=>{setAddSearch('');setShowAddSymbols(true);}}><Plus size={22}/></button>}
        {tab==='quotes'&&<button aria-label={quoteEditMode?'Finish editing symbols':'Edit symbols'} onClick={()=>setQuoteEditMode(value=>!value)}>{quoteEditMode?<Check size={20}/>:<Pencil size={18}/>}</button>}
        {tab==='chart'&&<button aria-label="New order" onClick={()=>{setShowOrder(true);setTab('trade');}}><Plus size={22}/></button>}
        {tab==='trade'&&!showOrder&&<button aria-label="New order" onClick={()=>setShowOrder(true)}><Plus size={22}/></button>}
        {tab==='trade'&&showOrder&&<button aria-label="Close order form" onClick={()=>setShowOrder(false)}><X size={20}/></button>}
        {tab==='history'&&<button aria-label="Refresh history" onClick={()=>{if(account)trading.deals(account.id).then(({data})=>setDeals(data||[])).catch(err=>setError(err instanceof Error?err.message:'Unable to refresh history.'));}}><span className="mt5-mobile-refresh">↻</span></button>}
      </div>
    </header>
    {drawerOpen&&<div className="mt5-mobile-drawer-backdrop" onClick={()=>setDrawerOpen(false)}>
      <aside className="mt5-mobile-drawer" onClick={event=>event.stopPropagation()}>
        <div className="mt5-mobile-drawer-account">
          <div className="mt5-mobile-drawer-avatar">{(user?.email??'M').slice(0,1).toUpperCase()}</div>
          <div><strong>{account?.name??user?.email??'Trading account'}</strong><small>{account?.login??'No account'} · {account?.server??'Demo server'}</small></div>
        </div>
        {accountsList.length>1&&<label className="mt5-mobile-account-picker">Account<select value={account?.id??''} onChange={event=>setAccount(accountsList.find(item=>item.id===event.target.value)??null)}>{accountsList.map(item=><option key={item.id} value={item.id}>{item.login} · {item.currency}</option>)}</select></label>}
        <button onClick={()=>{setTab('settings');setShowOrder(false);setDrawerOpen(false);}}><Settings size={18}/> Settings</button>
        <button onClick={()=>{setTab('messages');setDrawerOpen(false);}}><MessageSquareText size={18}/> Messages</button>
        <div className="mt5-mobile-drawer-divider"/>
        <button className="mt5-mobile-logout" onClick={logout}><LogOut size={18}/> Log out</button>
      </aside>
    </div>}
    {error&&<div className="mobile-error-banner" role="alert">{error}<button onClick={()=>setError('')} aria-label="Dismiss error"><X size={14}/></button></div>}
    {notice&&<div className="mobile-notice" role="status">{notice}<button onClick={()=>setNotice('')} aria-label="Dismiss message"><X size={14}/></button></div>}

    <main className="mobile-content">
      {tab==='quotes'&&<section className="mobile-screen">
        <div className="mobile-screen-heading"><div><h1>Quotes</h1><p>{instruments.length} instruments</p></div><div className="mobile-heading-actions"><button aria-label="Search symbols" onClick={()=>setShowSearch(value=>!value)}><Search size={20}/></button><button aria-label="New order" onClick={()=>{setShowOrder(true);setTab('trade');}}><Plus size={21}/></button></div></div>
        {showSearch&&<input className="mobile-search" placeholder="Search symbol" value={search} onChange={e=>setSearch(e.target.value)} autoFocus/>}
        {quoteEditMode&&<div className="mobile-edit-hint">Select a symbol to remove it from Quotes.</div>}
        {showAddSymbols&&<div className="mt5-add-symbol-backdrop" onClick={()=>setShowAddSymbols(false)}>
          <section className="mt5-add-symbol-panel" onClick={event=>event.stopPropagation()}>
            <header><strong>Add Symbols</strong><button aria-label="Close add symbols" onClick={()=>setShowAddSymbols(false)}><X size={19}/></button></header>
            <input autoFocus placeholder="Search instruments" value={addSearch} onChange={event=>setAddSearch(event.target.value)}/>
            <div className="mt5-add-symbol-list">
              {allInstruments.filter(item=>!instruments.some(active=>active.symbol===item.symbol)&&(!addSearch.trim()||item.symbol.toLowerCase().includes(addSearch.toLowerCase())||item.name.toLowerCase().includes(addSearch.toLowerCase()))).map(item=><button key={item.symbol} onClick={()=>{setInstruments(current=>[...current,item]);setSearch('');setShowAddSymbols(false);}}><span><b>{item.symbol}</b><small>{item.name}</small></span><Plus size={18}/></button>)}
              {!allInstruments.some(item=>!instruments.some(active=>active.symbol===item.symbol)&&(!addSearch.trim()||item.symbol.toLowerCase().includes(addSearch.toLowerCase())||item.name.toLowerCase().includes(addSearch.toLowerCase())))&&<p>No more matching symbols.</p>}
            </div>
          </section>
        </div>}
        <div className="mobile-quote-columns"><span>Symbol</span><span>Bid</span><span>Ask</span></div>
        <div className="mobile-quote-list">
          {loading?<div className="mobile-empty">Loading symbols…</div>:visibleInstruments.map(item=>{
            const tick=ticks[item.symbol];const bid=tick?.bid??item.lastBid;const ask=tick?.ask??item.lastAsk;const change=item.dailyChangePercent??0;const quoteTime=tick?.timestamp??item.lastUpdate;const quoteSpread=tick?.spread??item.spreadPoints;
            return <button key={item.symbol} className={['mobile-quote-row',quoteEditMode?'editing':''].join(' ')} onClick={()=>{if(quoteEditMode){setInstruments(current=>current.filter(row=>row.symbol!==item.symbol));}else{setSymbol(item.symbol);setTab('chart');}}}>
              <div className={["mobile-quote-symbol",quoteEditMode?"editing":""] .join(" ")}>{quoteEditMode&&<span className="mobile-quote-remove"><X size={13}/></span>}<strong>{item.symbol}</strong><small>{item.name}</small><small>{quoteTime?new Date(quoteTime).toLocaleTimeString():"Waiting for quote"} · Spread {quoteSpread}</small><em className={change>=0?'positive':'negative'}>{change>=0?'+':''}{change.toFixed(2)}%</em></div>
              <b className="mobile-quote-bid">{bid==null?'—':bid.toFixed(item.digits)}</b><b className="mobile-quote-ask">{ask==null?'—':ask.toFixed(item.digits)}</b>
            </button>;
          })}
          {!loading&&!visibleInstruments.length&&<div className="mobile-empty">No matching instruments.</div>}
        </div>
      </section>}

      {tab==='chart'&&<section className="mobile-screen mobile-chart-screen">
        <div className="mobile-screen-heading mobile-chart-heading"><div><h1>{symbol}</h1><p>{activeInstrument?.name??'Price chart'} · {ticks[symbol]?'Live quote feed':'Demo feed'}</p></div><button className="mobile-outline-button" onClick={()=>{setShowOrder(true);setTab('trade');}}>New Order</button></div>
        <div className="mobile-chart-quote"><span className="mobile-bid-label">SELL <b>{activeTick?.bid?.toFixed(digits)??'—'}</b></span><span className="mobile-ask-label">BUY <b>{activeTick?.ask?.toFixed(digits)??'—'}</b></span></div>
        <Chart symbol={symbol} mobile/>
      </section>}

      {tab==='trade'&&<section className="mobile-screen">
        {showOrder?<div className="mobile-order-screen">
          <div className="mobile-screen-heading"><div><h1>New Order</h1><p>{symbol} · {account?.currency??'USD'}</p></div><button onClick={()=>setShowOrder(false)} aria-label="Close order form"><X size={21}/></button></div>
          <form onSubmit={placeOrder} className="mobile-form">
            <label>Symbol<select value={symbol} onChange={e=>setSymbol(e.target.value)}>{instruments.map(item=><option key={item.symbol} value={item.symbol}>{item.symbol}</option>)}</select></label>
            <label>Order type<select value={execution} onChange={e=>{const value=e.target.value as Execution;setExecution(value);if(value.startsWith('sell'))setDirection('sell');else if(value.startsWith('buy'))setDirection('buy');}}><option value="market">Market execution</option><option value="buy_limit">Buy Limit</option><option value="sell_limit">Sell Limit</option><option value="buy_stop">Buy Stop</option><option value="sell_stop">Sell Stop</option></select></label>
            <div className="mobile-direction-toggle"><button type="button" className={direction==='sell'?'selected-sell':''} onClick={()=>{setDirection('sell');if(execution==='buy_limit')setExecution('sell_limit');if(execution==='buy_stop')setExecution('sell_stop');}}>Sell</button><button type="button" className={direction==='buy'?'selected-buy':''} onClick={()=>{setDirection('buy');if(execution==='sell_limit')setExecution('buy_limit');if(execution==='sell_stop')setExecution('buy_stop');}}>Buy</button></div>
            <label>Volume (lots)<input type="number" min="0.01" step="0.01" value={volume} onChange={e=>setVolume(e.target.value)} required/></label>
            {execution!=='market'&&<label>Price<input type="number" step="any" value={price} onChange={e=>setPrice(e.target.value)} required placeholder="Pending order price"/></label>}
            <div className="mobile-form-pair"><label>Stop Loss<input type="number" step="any" value={sl} onChange={e=>setSl(e.target.value)} placeholder="Optional"/></label><label>Take Profit<input type="number" step="any" value={tp} onChange={e=>setTp(e.target.value)} placeholder="Optional"/></label></div>
            <div className="mobile-order-prices"><span>Bid <b>{activeTick?.bid?.toFixed(digits)??'—'}</b></span><span>Ask <b>{activeTick?.ask?.toFixed(digits)??'—'}</b></span></div>
            <button className={direction==='buy'?'mobile-buy-button':'mobile-sell-button'} disabled={orderBusy||!account}>{orderBusy?'Submitting…':(direction==='buy'?'BUY':'SELL')+' '+symbol}</button>
          </form>
        </div>:<>
          <div className="mobile-screen-heading"><div><h1>Trade</h1><p>{account?.login??'No account'} · {account?.server??'Demo server'}</p></div><button className="mobile-order-action" onClick={()=>setShowOrder(true)}><Plus size={18}/> New Order</button></div>
          <div className="mobile-balance-card"><div><small>Balance</small><strong>{formatMoney(account?.balance??0,account?.currency??'USD')}</strong></div><div><small>Equity</small><strong>{formatMoney(account?.equity??0,account?.currency??'USD')}</strong></div><div><small>Margin</small><strong>{formatMoney(account?.usedMargin??0,account?.currency??'USD')}</strong></div><div><small>Free margin</small><strong>{formatMoney(account?.freeMargin??0,account?.currency??'USD')}</strong></div><div><small>Margin level</small><strong>{account?.marginLevel==null?'—':account.marginLevel.toFixed(2)+'%'}</strong></div></div>
          <div className="mobile-section-label">POSITIONS ({positions.length})</div>
          {positions.length===0?<div className="mobile-empty-state"><Wallet size={28}/><strong>No open positions</strong><span>Your active trades will appear here.</span><button onClick={()=>setShowOrder(true)}>Place an order</button></div>:positions.map(position=><article className="mobile-position-card" key={position.id}>
            <div className="mobile-position-top"><div><strong>{position.symbol}</strong><span className={position.direction==='buy'?'positive':'negative'}>{position.direction.toUpperCase()} {position.volume}</span></div><b className={position.profit>=0?'positive':'negative'}>{position.profit>=0?'+':''}{formatMoney(position.profit,account?.currency??'USD')}</b></div>
            <div className="mobile-position-grid"><span>Open price <b>{position.openPrice}</b></span><span>Current price <b>{position.currentPrice}</b></span><span>S / L <b>{position.stopLoss??'—'}</b></span><span>T / P <b>{position.takeProfit??'—'}</b></span></div>
            <div className="mobile-position-actions"><button onClick={()=>{setEditId(position.id);setEditSL(position.stopLoss==null?'':String(position.stopLoss));setEditTP(position.takeProfit==null?'':String(position.takeProfit));}}>Modify S/L &amp; T/P</button><button onClick={()=>void closePosition(position)}>Close position</button></div>
            {editId===position.id&&<div className="mobile-edit-protection"><label>Stop Loss<input type="number" step="any" value={editSL} onChange={event=>setEditSL(event.target.value)}/></label><label>Take Profit<input type="number" step="any" value={editTP} onChange={event=>setEditTP(event.target.value)}/></label><div><button onClick={()=>void saveProtection(position.id)} disabled={editBusy}>{editBusy?'Saving…':'Save'}</button><button onClick={()=>setEditId(null)}>Cancel</button></div></div>}
          </article>)}
          <div className="mobile-section-label">PENDING ORDERS ({pendingOrders.length})</div>
          {pendingOrders.map(order=><article className="mobile-position-card" key={order.id}><div className="mobile-position-top"><div><strong>{order.symbol}</strong><span>{order.execution.replace('_',' ').toUpperCase()} · {order.volume} lots</span></div><b>{order.price}</b></div><div className="mobile-position-actions"><button onClick={()=>void cancelPending(order.id)}>Cancel order</button></div></article>)}
        </>}
      </section>}

      {tab==='history'&&<section className="mobile-screen">
        <div className="mobile-screen-heading"><div><h1>History</h1><p>Closed trades and deals</p></div><button onClick={()=>{if(account)trading.deals(account.id).then(({data})=>setDeals(data||[])).catch(err=>setError(err instanceof Error?err.message:'Unable to refresh history.'));}}><MoreHorizontal size={22}/></button></div>
        {deals.length===0?<div className="mobile-empty-state"><Clock3 size={28}/><strong>No trading history</strong><span>Closed deals will appear here.</span></div>:deals.map(deal=><article className="mobile-history-card" key={deal.id}><div><strong>{deal.symbol}</strong><span className={deal.direction==='buy'?'positive':'negative'}>{deal.direction.toUpperCase()} · {deal.volume} lots</span></div><b className={deal.profit>=0?'positive':'negative'}>{deal.profit>=0?'+':''}{formatMoney(deal.profit,account?.currency??'USD')}</b><small>{formatTime(deal.closedAt??deal.openedAt)} · {deal.entryPrice} → {deal.exitPrice??'—'}</small></article>)}
      </section>}

      {tab==='messages'&&<section className="mobile-screen"><div className="mobile-empty-state"><MessageSquareText size={28}/><strong>No messages yet</strong><span>Trading notifications and platform messages will appear here.</span></div></section>}

      {tab==='settings'&&<section className="mobile-screen">
        <div className="mobile-screen-heading"><div><h1>Settings</h1><p>Account and platform</p></div></div>
        <div className="mobile-settings-card"><div className="mobile-avatar">{(user?.email??'M').slice(0,1).toUpperCase()}</div><div><strong>{account?.name??user?.email??'Demo account'}</strong><small>{account?.login??'No account'} · {account?.server??'Demo server'}</small></div></div>
        <div className="mobile-settings-list"><div><span>Account type</span><b>{account?.type??'Demo'}</b></div><div><span>Currency</span><b>{account?.currency??'—'}</b></div><div><span>Leverage</span><b>{account?.leverage?'1:'+account.leverage:'—'}</b></div><div><span>Balance</span><b>{formatMoney(account?.balance??0,account?.currency??'USD')}</b></div><div><span>Equity</span><b>{formatMoney(account?.equity??0,account?.currency??'USD')}</b></div><div><span>Free margin</span><b>{formatMoney(account?.freeMargin??0,account?.currency??'USD')}</b></div></div>
        <div className="mobile-demo-disclaimer">Demo trading environment. Orders and account figures are simulated by this independent application; no live broker is connected.</div>
        <button className="mobile-logout-button" onClick={logout}><LogOut size={17}/> Log out</button>
      </section>}
    </main>

    <nav className="mobile-bottom-nav" aria-label="Main navigation">
      {NAV.map(({id,label,Icon})=><button key={id} onClick={()=>{setTab(id);setDrawerOpen(false);if(id!=='trade')setShowOrder(false);}} className={tab===id?'active':''} aria-current={tab===id?'page':undefined}><Icon size={21} strokeWidth={tab===id?2.4:1.8}/><span>{label}</span></button>)}
    </nav>
  </div>;
}
