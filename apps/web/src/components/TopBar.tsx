/**
 * Top bar: platform title, connection/auth status, current user, logout.
 */

import { useState, useEffect } from 'react';
import { useAuth } from '@/context/AuthContext';
import { accounts } from '@/lib/api';
import { LogOut } from 'lucide-react';

export default function TopBar() {
  const { user, isAuthenticated, login, logout } = useAuth();
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    accounts.list().catch(() => undefined); // connection check
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnecting(true);
    setError(null);
    try {
      await login(email, password);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setConnecting(false);
    }
  };

  return (
    <header className="mt5-header bg-[#0a0a0b] border-b border-[#3a3a3c]">
      <div className="flex items-center justify-between px-4 py-2">
        <div className="flex items-center gap-3">
          <div className="w-2 h-2 rounded-full bg-[#17b07a] animate-pulse" />
          <span className="font-bold text-xs tracking-widest text-[#e6e6e6] uppercase">
            MT5 Demo Simulator
          </span>
          <span className="text-[10px] text-[#8a8a8f] border border-[#3a3a3c] px-1.5 rounded">
            DEMO
          </span>
        </div>

        <div className="flex items-center gap-2">
          {isAuthenticated ? (
            <>
              <div className="hidden md:flex items-center gap-2 px-3 py-1.5 bg-[#171718] border border-[#3a3a3c] rounded text-[11px] text-[#e6e6e6]">
                <span className="text-[#8a8a8f]">User:</span> <span className="font-medium">{user?.email}</span>
                <span className="text-[#8a8a8f]">·</span>
                <span className="text-[#ff9d00] uppercase">{user?.role}</span>
              </div>
              <button
                onClick={() => logout()}
                className="flex items-center gap-1 px-3 py-1.5 text-xs text-[#e6e6e6] hover:text-[#ff9d00] transition"
              >
                <LogOut className="w-3 h-3" /> Logout
              </button>
            </>
          ) : (
            <form onSubmit={handleLogin} className="flex items-center gap-2 w-full md:w-72">
              <input
                className="flex-1 px-2 py-1.5 bg-[#171718] border border-[#3a3a3c] rounded text-xs text-[#e6e6e6] placeholder-[#8a8a8f] focus:outline-none focus:ring-1 focus:ring-[#ff9d00]"
                placeholder="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              <input
                type="password"
                className="flex-1 px-2 py-1.5 bg-[#171718] border border-[#3a3a3c] rounded text-xs text-[#e6e6e6] placeholder-[#8a8a8f] focus:outline-none focus:ring-1 focus:ring-[#ff9d00]"
                placeholder="password" value={password} onChange={(e) => setPassword(e.target.value)} />
              <button
                disabled={connecting}
                className="px-3 py-1.5 bg-[#ff9d00] text-[#000] text-xs font-semibold rounded hover:bg-[#e88a00] disabled:opacity-50 transition"
              >
                {connecting ? 'Signing in…' : 'Sign in'}
              </button>
              {error && (
                <span className="text-[10px] text-[#e5484d]">{error}</span>
              )}
            </form>
          )}
        </div>
      </div>
    </header>
  );
}
