import { db } from '../db.js';
export async function cleanup() {
  await db.query('DELETE FROM sessions WHERE expires_at<now()');
  await db.query(`DELETE FROM email_codes WHERE created_at<now()-interval '2 days'`);
  await db.query('DELETE FROM rate_limits WHERE reset_at<now()');
}
