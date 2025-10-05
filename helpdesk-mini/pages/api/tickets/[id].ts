import { NextApiRequest, NextApiResponse } from 'next';
import { initDb } from '../../../lib/db';
import { authenticateToken } from '../../../lib/auth';
import { checkRateLimit } from '../../../lib/rate-limit';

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

  if (req.method === 'GET') {
    try {
      const db = await initDb();
      
      const ticket = await db.get(
        `SELECT t.*, 
         u.name as created_by_name,
         a.name as assigned_agent_name
         FROM tickets t
         LEFT JOIN users u ON t.created_by = u.id
         LEFT JOIN users a ON t.assigned_agent = a.id
         WHERE t.id = ?`,
        [id]
      );

      if (!ticket) {
        return res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Ticket not found' }
        });
      }

      // Check access control
      if (user.role === 'user' && ticket.created_by !== user.id) {
        return res.status(403).json({
          error: { code: 'FORBIDDEN', message: 'Access denied' }
        });
      }

      // Get comments with user info
      const comments = await db.all(
        `SELECT c.*, u.name as user_name, u.role as user_role
         FROM comments c
         JOIN users u ON c.user_id = u.id
         WHERE c.ticket_id = ?
         ORDER BY c.created_at ASC`,
        [id]
      );

      // Get timeline events
      const timeline = await db.all(
        `SELECT te.*, u.name as user_name
         FROM timeline_events te
         JOIN users u ON te.user_id = u.id
         WHERE te.ticket_id = ?
         ORDER BY te.created_at ASC`,
        [id]
      );

      res.json({
        ...ticket,
        comments,
        timeline
      });
    } catch (error) {
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Internal server error' }
      });
    }
  } else if (req.method === 'PATCH') {
    // Only agents and admins can update tickets
    if (user.role === 'user') {
      return res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Access denied' }
      });
    }

    try {
      const db = await initDb();
      
      const { version, ...updates } = req.body;
      
      // Get current ticket with optimistic locking
      const currentTicket = await db.get(
        'SELECT * FROM tickets WHERE id = ?',
        [id]
      );

      if (!currentTicket) {
        return res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Ticket not found' }
        });
      }

      // Optimistic locking check
      if (currentTicket.version !== version) {
        return res.status(409).json({
          error: { code: 'CONFLICT', message: 'Ticket has been modified by another user' }
        });
      }

      // Build update query dynamically
      const updateFields: string[] = [];
      const params: any[] = [];

      const allowedFields = ['status', 'priority', 'assigned_agent'];
      for (const [field, value] of Object.entries(updates)) {
        if (allowedFields.includes(field)) {
          updateFields.push(`${field} = ?`);
          params.push(value);
        }
      }

      if (updateFields.length === 0) {
        return res.status(400).json({
          error: { code: 'NO_UPDATES', message: 'No valid fields to update' }
        });
      }

      updateFields.push('version = version + 1');
      params.push(id);

      await db.run(
        `UPDATE tickets SET ${updateFields.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        ...params
      );

      // Add to timeline
      await db.run(
        'INSERT INTO timeline_events (ticket_id, event_type, user_id, metadata) VALUES (?, ?, ?, ?)',
        [id, 'ticket_updated', user.id, JSON.stringify(updates)]
      );

      // Check SLA breaches
      await checkSLA(parseInt(id as string), db);

      const updatedTicket = await db.get(
        'SELECT * FROM tickets WHERE id = ?',
        [id]
      );

      res.json(updatedTicket);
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

async function checkSLA(ticketId: number, db: any) {
  const ticket = await db.get('SELECT * FROM tickets WHERE id = ?', [ticketId]);
  
  const now = new Date();
  const slaBreached = 
    (ticket.first_response_due && new Date(ticket.first_response_due) < now && !ticket.assigned_agent) ||
    (ticket.resolution_due && new Date(ticket.resolution_due) < now && ticket.status !== 'resolved' && ticket.status !== 'closed');

  if (slaBreached && !ticket.sla_breached) {
    await db.run(
      'UPDATE tickets SET sla_breached = TRUE WHERE id = ?',
      [ticketId]
    );

    await db.run(
      'INSERT INTO timeline_events (ticket_id, event_type, user_id, metadata) VALUES (?, ?, ?, ?)',
      [ticketId, 'sla_breached', null, JSON.stringify({ reason: 'SLA deadline exceeded' })]
    );
  }
}