import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/**
 * Passwords are stored only as salted scrypt hashes (SRS 3.3, SEC-05).
 * Format: "scrypt$<salt hex>$<hash hex>"
 */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [algo, saltHex, hashHex] = stored.split('$');
  if (algo !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(expected, actual);
}

export type Role = 'admin' | 'driver';

export interface Session {
  token: string;
  userId: string;
  role: Role;
  driverId?: string;
  expiresAt: number;
}

const SESSION_MS = 12 * 60 * 60 * 1000;
const sessions = new Map<string, Session>();

export function createSession(userId: string, role: Role, driverId?: string): Session {
  const s: Session = { token: randomBytes(32).toString('hex'), userId, role, driverId, expiresAt: Date.now() + SESSION_MS };
  sessions.set(s.token, s);
  return s;
}

export function getSession(token: string | undefined): Session | null {
  if (!token) return null;
  const s = sessions.get(token);
  if (!s) return null;
  if (s.expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return s;
}

export function destroySession(token: string | undefined): void {
  if (token) sessions.delete(token);
}

export const SESSION_COOKIE = 'sdds_session';
