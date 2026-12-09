/**
 * Session-scoped authentication context.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { setTokenProvider } from '@/lib/api';
import { connectWS, disconnectWS, setAuthToken } from '@/lib/ws';
const API_BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '');
export interface AuthUser { userId: string; email: string; role: string; }
interface AuthContextType {
  user: AuthUser | null; token: string | null; isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  register: (email: string, password: string, fullName?: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;
}
const AuthContext = createContext<AuthContextType | undefined>(undefined);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => { setTokenProvider(() => token); }, [token]);
  useEffect(() => {
    if (token) { setAuthToken(token); connectWS(); }
    else disconnectWS();
  }, [token]);
  const login = async (email: string, password: string) => {
    try {
      const response = await fetch(`${API_BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.accessToken) return { ok: false, error: data.error ?? 'Login failed' };
      setTokenProvider(() => data.accessToken);
      setToken(data.accessToken);
      setUser({ userId: data.user.userId, email: data.user.email, role: data.user.role });
      return { ok: true };
    } catch { return { ok: false, error: 'Unable to reach the sign-in service. Please try again.' }; }
  };
  const register = async (email: string, password: string, fullName?: string) => {
    try {
      const response = await fetch(`${API_BASE}/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, fullName }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return { ok: false, error: data.error ?? 'Registration failed' };
      return { ok: true };
    } catch { return { ok: false, error: 'Unable to reach the registration service. Please try again.' }; }
  };
  const logout = () => { setTokenProvider(() => null); setToken(null); setUser(null); };
  return <AuthContext.Provider value={{ user, token, isAuthenticated: !!token && !!user, login, register, logout }}>{children}</AuthContext.Provider>;
}
export function useAuth() { const context = useContext(AuthContext); if (!context) throw new Error('useAuth must be used within AuthProvider'); return context; }
