import { NextApiRequest, NextApiResponse } from 'next';
import bcrypt from 'bcryptjs';
import { initDb } from '../../../lib/db';
import { generateToken } from '../../../lib/auth';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({
      error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' }
    });
  }

  const { email, password, name, role = 'user' } = req.body;

  if (!email || !password || !name) {
    return res.status(400).json({
      error: { code: 'FIELD_REQUIRED', field: 'email|password|name', message: 'Email, password and name are required' }
    });
  }

  if (!['user', 'agent', 'admin'].includes(role)) {
    return res.status(400).json({
      error: { code: 'INVALID_ROLE', field: 'role', message: 'Role must be user, agent, or admin' }
    });
  }

  try {
    const db = await initDb();
    
    // Check if user exists
    const existingUser = await db.get('SELECT id FROM users WHERE email = ?', [email]);
    if (existingUser) {
      return res.status(400).json({
        error: { code: 'USER_EXISTS', field: 'email', message: 'User already exists' }
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    
    const result = await db.run(
      'INSERT INTO users (email, password, name, role) VALUES (?, ?, ?, ?)',
      [email, hashedPassword, name, role]
    );

    if (typeof result.lastID !== 'number') {
      return res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to create user' }
      });
    }

    const user = {
      id: result.lastID as number,
      email,
      name,
      role
    };

    const token = generateToken(user);

    res.status(201).json({
      user,
      token
    });
  } catch (error) {
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Internal server error' }
    });
  }
}