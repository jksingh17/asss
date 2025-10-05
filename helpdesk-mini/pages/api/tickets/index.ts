import { NextApiRequest, NextApiResponse } from 'next';
import { initDb } from '../../../lib/db';
import { authenticateToken } from '../../../lib/auth';
import { checkRateLimit } from '../../../lib/rate-limit';
import { v4 as uuidv4 } from 'uuid';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.split(' ')[1];
  
  if (!token) {
    return res.status(401).json({
      error: { code: 'UNAUTHORIZED', message: 'Authentication required' }
    });
  }

  const user = await authenticateToken(token);
  if (!user) {
    return res.status(401).json({
      error: { code: 'INVALID_TOKEN', message: 'Invalid or expired token' }
    });
  }

  // Rate limiting
  const rateLimit = await checkRateLimit(user.id);
  if (!rateLimit.allowed) {
    return res.status(429).json({
      error: { code: 'RATE_LIMIT', message: 'Rate limit exceeded' }
    });
  }

  if (req.method === 'POST') {
    // Idempotency key check
    const idempotencyKey = req.headers['idempotency-key'] as string;
    if (idempotencyKey) {
      const db = await initDb();
      const existing = await db.get(
        'SELECT response FROM idempotency_keys WHERE key = ?',
        [idempotencyKey]
      );
      if (existing) {
        return res.status(200).json(JSON.parse(existing.response));
      }
    }

    const { title, description, priority = 'medium' } = req.body;

    if (!title || !description) {
      return res.status(400).json({
        error: { code: 'FIELD_REQUIRED', field: 'title|description', message: 'Title and description are required' }
      });
    }

    try {
      const db = await initDb();
      
      // Calculate SLA due dates (4 hours for first response, 24 hours for resolution)
      const firstResponseDue = new Date(Date.now() + 4 * 60 * 60 * 1000);
      const resolutionDue = new Date(Date.now() + 24 * 60 * 60 * 1000);

      const result = await db.run(
        `INSERT INTO tickets (title, description, priority, created_by, 
         first_response_due, resolution_due) 
         VALUES (?, ?, ?, ?, ?, ?)`,
        [title, description, priority, user.id, firstResponseDue.toISOString(), resolutionDue.toISOString()]
      );

      // Add to timeline
      await db.run(
        'INSERT INTO timeline_events (ticket_id, event_type, user_id, metadata) VALUES (?, ?, ?, ?)',
        [result.lastID, 'ticket_created', user.id, JSON.stringify({ title, priority })]
      );

      const ticket = await db.get('SELECT * FROM tickets WHERE id = ?', [result.lastID]);

      // Store idempotency key if provided
      if (idempotencyKey) {
        await db.run(
          'INSERT INTO idempotency_keys (key, response) VALUES (?, ?)',
          [idempotencyKey, JSON.stringify(ticket)]
        );
      }

      res.status(201).json(ticket);
    } catch (error) {
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Internal server error' }
      });
    }
  } else if (req.method === 'GET') {
    try {
      const db = await initDb();
      const { limit = 10, offset = 0, status, priority, search } = req.query;

      let whereClause = '';
      const params: any[] = [];

      // Role-based access control
      if (user.role === 'user') {
        whereClause = 'WHERE created_by = ?';
        params.push(user.id);
      } else {
        whereClause = 'WHERE 1=1';
      }

      if (status) {
        whereClause += ' AND status = ?';
        params.push(status);
      }

      if (priority) {
        whereClause += ' AND priority = ?';
        params.push(priority);
      }

      if (search) {
        whereClause += ` AND (title LIKE ? OR description LIKE ? OR id IN (
          SELECT ticket_id FROM comments WHERE content LIKE ?
        ))`;
        const searchTerm = `%${search}%`;
        params.push(searchTerm, searchTerm, searchTerm);
      }

      const tickets = await db.all(
        `SELECT t.*, 
         u.name as created_by_name,
         a.name as assigned_agent_name,
         (SELECT COUNT(*) FROM comments c WHERE c.ticket_id = t.id) as comment_count
         FROM tickets t
         LEFT JOIN users u ON t.created_by = u.id
         LEFT JOIN users a ON t.assigned_agent = a.id
         ${whereClause}
         ORDER BY t.created_at DESC
         LIMIT ? OFFSET ?`,
        ...params, parseInt(limit as string), parseInt(offset as string)
      );

      const total = await db.get(
        `SELECT COUNT(*) as count FROM tickets t ${whereClause}`,
        ...params
      );

      res.json({
        items: tickets,
        next_offset: tickets.length < parseInt(limit as string) ? null : parseInt(offset as string) + tickets.length,
        total: total.count
      });
    } catch (error) {
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Internal server error' }
      });
    }
  } else {
    res.status(405).json({
      error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' }
    });
  }
}