import jwt from 'jsonwebtoken';
import { openDb } from './db';

const JWT_SECRET = process.env.JWT_SECRET || 'helpdesk-mini-secret';

export interface AuthUser {
  id: number;
  email: string;
  role: 'user' | 'agent' | 'admin';
  name: string;
}

export async function authenticateToken(token: string): Promise<AuthUser | null> {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as any;
    const db = await openDb();
    
    const user = await db.get(
      'SELECT id, email, role, name FROM users WHERE id = ?',
      [decoded.userId]
    );
    
    return user || null;
  } catch (error) {
    return null;
  }
}

export function generateToken(user: AuthUser): string {
  return jwt.sign({ userId: user.id, email: user.email, role: user.role }, JWT_SECRET, {
    expiresIn: '24h'
  });
}