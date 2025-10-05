import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import path from 'path';

export async function openDb() {
  return open({
    filename: path.join(process.cwd(), 'helpdesk.db'),
    driver: sqlite3.Database
  });
}

export async function initDb() {
  const db = await openDb();
  
  // Users table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      role TEXT CHECK(role IN ('user', 'agent', 'admin')) NOT NULL,
      name TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Tickets table with optimistic locking
  await db.exec(`
    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT CHECK(status IN ('open', 'in_progress', 'resolved', 'closed')) DEFAULT 'open',
      priority TEXT CHECK(priority IN ('low', 'medium', 'high', 'urgent')) DEFAULT 'medium',
      created_by INTEGER NOT NULL,
      assigned_agent INTEGER,
      sla_breached BOOLEAN DEFAULT FALSE,
      first_response_due DATETIME,
      resolution_due DATETIME,
      version INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (created_by) REFERENCES users (id),
      FOREIGN KEY (assigned_agent) REFERENCES users (id)
    )
  `);

  // Comments table with threading support
  await db.exec(`
    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      content TEXT NOT NULL,
      parent_comment_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (ticket_id) REFERENCES tickets (id),
      FOREIGN KEY (user_id) REFERENCES users (id),
      FOREIGN KEY (parent_comment_id) REFERENCES comments (id)
    )
  `);

  // Timeline events for audit trail
  await db.exec(`
    CREATE TABLE IF NOT EXISTS timeline_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      metadata TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (ticket_id) REFERENCES tickets (id),
      FOREIGN KEY (user_id) REFERENCES users (id)
    )
  `);

  // Idempotency keys table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS idempotency_keys (
      key TEXT PRIMARY KEY,
      response TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Rate limiting table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS rate_limits (
      user_id INTEGER NOT NULL,
      window_start INTEGER NOT NULL,
      request_count INTEGER DEFAULT 1,
      PRIMARY KEY (user_id, window_start)
    )
  `);

  // Seed initial data
  await seedInitialData(db);
  
  return db;
}

async function seedInitialData(db: any) {
  // Check if we already have users
  const userCount = await db.get('SELECT COUNT(*) as count FROM users');
  
  if (userCount.count === 0) {
    const bcrypt = await import('bcryptjs');
    
    // Create sample users
    const users = [
      { email: 'user@example.com', password: 'password123', role: 'user', name: 'John User' },
      { email: 'agent@example.com', password: 'password123', role: 'agent', name: 'Jane Agent' },
      { email: 'admin@example.com', password: 'password123', role: 'admin', name: 'Admin User' }
    ];

    for (const user of users) {
      const hashedPassword = await bcrypt.hash(user.password, 12);
      await db.run(
        'INSERT INTO users (email, password, role, name) VALUES (?, ?, ?, ?)',
        [user.email, hashedPassword, user.role, user.name]
      );
    }

    // Create sample tickets
    const userId = await db.get('SELECT id FROM users WHERE role = "user"');
    const agentId = await db.get('SELECT id FROM users WHERE role = "agent"');
    
    const tickets = [
      {
        title: 'Website not loading',
        description: 'The company website returns 404 error',
        created_by: userId.id,
        assigned_agent: agentId.id,
        status: 'in_progress'
      },
      {
        title: 'Password reset issue',
        description: 'Unable to reset password via email',
        created_by: userId.id,
        status: 'open'
      }
    ];

    for (const ticket of tickets) {
      await db.run(
        `INSERT INTO tickets (title, description, created_by, assigned_agent, status, 
         first_response_due, resolution_due) 
         VALUES (?, ?, ?, ?, ?, datetime('now', '+4 hours'), datetime('now', '+24 hours'))`,
        [ticket.title, ticket.description, ticket.created_by, ticket.assigned_agent, ticket.status]
      );
    }
  }
}