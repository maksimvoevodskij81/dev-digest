import { randomUUID } from 'node:crypto';

export interface Session {
  id: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
}

export const SESSION_TTL_MS = 30 * 60 * 1000;

export function createSession(userId: string, ttlMs: number = SESSION_TTL_MS): Session {
  const now = Date.now();
  return { id: randomUUID(), userId, createdAt: now, expiresAt: now + ttlMs };
}

export function isExpired(session: Session): boolean {
  return Date.now() >= session.expiresAt;
}

export function remainingMs(session: Session): number {
  return Math.max(0, session.expiresAt - Date.now());
}
