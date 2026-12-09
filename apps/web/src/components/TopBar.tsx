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
  return <header className="desktop-titlebar">
    <div className="desktop-titlebar-left">
      <div className="desktop-app-icon">5</div>
      <div className="desktop-titlebar-name">MetaTrader 5</div>
    </div>
    <div className="desktop-titlebar-right">
      {isAuthenticated ? <>
        <span className="desktop-titlebar-user">{user?.email}</span>
        <span className="desktop-titlebar-role">{user?.role?.toUpperCase()}</span>
        <button onClick={logout} className="desktop-titlebar-logout"><LogOut size={12}/> Log out</button>
      </> : <form onSubmit={handleLogin} className="desktop-titlebar-login">
        <input aria-label="Email" autoComplete="username" placeholder="Email" value={email} onChange={event=>setEmail(event.target.value)}/>
        <input aria-label="Password" type="password" autoComplete="current-password" placeholder="Password" value={password} onChange={event=>setPassword(event.target.value)}/>
        <button disabled={connecting}>{connecting?'Connecting…':'Connect'}</button>
      </form>}
    </div>
    {error&&<div role="alert" className="desktop-titlebar-error">{error}</div>}
  </header>;
}
