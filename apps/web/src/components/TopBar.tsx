import { useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { LogOut, Signal } from 'lucide-react';
export default function TopBar() {
  const { user, isAuthenticated, login, logout } = useAuth();
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault(); setConnecting(true); setError('');
    const result = await login(email.trim(), password);
    if (!result.ok) setError(result.error || 'Sign in failed');
    else { setEmail(''); setPassword(''); }
    setConnecting(false);
  };
  return <header className="flex min-h-11 items-center justify-between gap-2 border-b border-[#343a40] bg-[#202428] px-3 text-[#e4e8eb]">
    <div className="flex items-center gap-2 whitespace-nowrap">
      <div className="flex h-7 w-7 items-center justify-center rounded bg-[#c88720] text-sm font-black text-[#16191c]">M</div>
      <div className="leading-tight"><div className="text-[12px] font-bold tracking-wide">MetaTrader 5</div><div className="text-[9px] text-[#8a959e]">CLASSIC TERMINAL · DEMO SERVER</div></div>
      <span className="ml-1 rounded border border-[#5d6870] px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-[#d8a64d]">DEMO</span>
    </div>
    <div className="flex min-w-0 items-center gap-2">
      {isAuthenticated ? <>
        <div className="hidden items-center gap-2 text-[10px] text-[#aab3ba] md:flex"><span className="max-w-44 truncate">{user?.email}</span><span className="text-[#d6a34b]">{user?.role?.toUpperCase()}</span></div>
        <span className="hidden items-center gap-1 text-[9px] text-[#8fa69d] sm:flex"><Signal size={12}/> Demo server</span>
        <button onClick={logout} className="flex items-center gap-1 rounded border border-[#41484e] px-2 py-1 text-[10px] hover:bg-[#343b41]"><LogOut size={12}/> Logout</button>
      </> : <form onSubmit={handleLogin} className="flex items-center gap-1.5">
        <input aria-label="Email" autoComplete="username" className="w-28 rounded border border-[#495159] bg-[#15191c] px-2 py-1.5 text-[10px] outline-none focus:border-[#d39a38] sm:w-36" placeholder="Email" value={email} onChange={(e)=>setEmail(e.target.value)}/>
        <input aria-label="Password" type="password" autoComplete="current-password" className="w-24 rounded border border-[#495159] bg-[#15191c] px-2 py-1.5 text-[10px] outline-none focus:border-[#d39a38] sm:w-32" placeholder="Password" value={password} onChange={(e)=>setPassword(e.target.value)}/>
        <button disabled={connecting} className="rounded bg-[#c98d2f] px-3 py-1.5 text-[10px] font-bold text-[#15191c] hover:bg-[#e3a93d] disabled:opacity-50">{connecting?'Signing in…':'Sign in'}</button>
      </form>}
    </div>
    {error && <div role="alert" className="absolute right-3 top-12 z-50 rounded border border-[#9f4d4d] bg-[#3a2323] px-3 py-2 text-[10px] text-[#ffb2b2]">{error}</div>}
  </header>;
}
