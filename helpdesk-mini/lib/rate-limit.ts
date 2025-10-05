import { openDb } from './db';

export async function checkRateLimit(userId: number): Promise<{ allowed: boolean; remaining: number }> {
  const db = await openDb();
  const now = Math.floor(Date.now() / 1000 / 60); // Current minute
  
  // Clean up old records
  await db.run('DELETE FROM rate_limits WHERE window_start < ?', [now - 1]);
  
  // Get or create current window
  const result = await db.get(
    `INSERT INTO rate_limits (user_id, window_start, request_count) 
     VALUES (?, ?, 1)
     ON CONFLICT(user_id, window_start) 
     DO UPDATE SET request_count = request_count + 1
     RETURNING request_count`,
    [userId, now]
  );
  
  const requestCount = result.request_count;
  const remaining = Math.max(0, 60 - requestCount);
  
  return {
    allowed: requestCount <= 60,
    remaining
  };
}