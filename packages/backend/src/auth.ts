/**
 * Authentication: password hashing and JWT access/refresh tokens.
 *
 * Secrets come from environment variables only. A development fallback is used
 * when JWT_SECRET is absent (with a clear warning); production must set it.
 */

import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { IncomingHttpHeaders } from 'http';

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me-in-production';
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'dev-refresh-secret-change-me-in-production';
const ACCESS_TTL = '15m';
const REFRESH_TTL = '7d';

if (process.env.NODE_ENV === 'production' && JWT_SECRET === 'dev-secret-change-me-in-production') {
  // eslint-disable-next-line no-console
  console.warn('[auth] WARNING: JWT_SECRET using development fallback in production');
}

export interface TokenPayload {
  userId: string;
  email: string;
  role: string;
}

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export function comparePassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export function generateAccessToken(payload: TokenPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: ACCESS_TTL, subject: payload.userId });
}

export function generateRefreshToken(payload: TokenPayload): string {
  return jwt.sign(payload, JWT_REFRESH_SECRET, { expiresIn: REFRESH_TTL, subject: payload.userId });
}

export function verifyAccessToken(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET) as TokenPayload;
  } catch {
    return null;
  }
}

export function verifyRefreshToken(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, JWT_REFRESH_SECRET) as TokenPayload;
  } catch {
    return null;
  }
}

export function authenticate(req: { headers: IncomingHttpHeaders }): TokenPayload | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  return verifyAccessToken(auth.slice(7));
}

export function requireRole(allowed: string[]) {
  return (payload: TokenPayload | null): boolean => {
    if (!payload) return false;
    return allowed.includes(payload.role);
  };
}
