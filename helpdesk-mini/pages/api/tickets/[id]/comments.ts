import { NextApiRequest, NextApiResponse } from 'next';
import { initDb } from '../../../../lib/db';
import { authenticateToken } from '../../../../lib/auth';
import { checkRateLimit } from '../../../../lib/rate-limit';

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

  const rateLimit = await checkRateLimit(user.id);
  if (!rateLimit.allowed) {
    return res.status(429).json({
      error: { code: 'RATE_LIMIT', message: 'Rate limit exceeded' }
    });
  }

  const { id } = req.query;

  if (req.method === 'POST') {
    const { content, parent_comment_id } = req.body;

    if (!content) {
      return res.status(400).json({
        error: { code: 'FIELD_REQUIRED', field: 'content', message: 'Content is required' }
      });
    }

    try {
      const db = await initDb();
      
      // Verify ticket exists and user has access
      const ticket = await db.get('SELECT * FROM tickets WHERE id = ?', [id]);
      if (!ticket) {
        return res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Ticket not found' }
        });
      }

      if (user.role === 'user' && ticket.created_by !== user.id) {
        return res.status(403).json({
          error: { code: 'FORBIDDEN', message: 'Access denied' }
        });
      }

      const result = await db.run(
        'INSERT INTO comments (ticket_id, user_id, content, parent_comment_id) VALUES (?, ?, ?, ?)',
        [id, user.id, content, parent_comment_id || null]
      );

      // Add to timeline
      await db.run(
        'INSERT INTO timeline_events (ticket_id, event_type, user_id, metadata) VALUES (?, ?, ?, ?)',
        [id, 'comment_added', user.id, JSON.stringify({ comment_id: result.lastID })]
      );

      // If this is the first agent response, update first response SLA
      if (user.role !== 'user' && !ticket.assigned_agent) {
        await db.run(
          'UPDATE tickets SET assigned_agent = ? WHERE id = ?',
          [user.id, id]
        );
      }

      const comment = await db.get(
        `SELECT c.*, u.name as user_name, u.role as user_role
         FROM comments c
         JOIN users u ON c.user_id = u.id
         WHERE c.id = ?`,
        [result.lastID]
      );

      res.status(201).json(comment);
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