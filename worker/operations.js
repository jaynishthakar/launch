export async function rateLimit(db, key, {limit=30, windowMs=60000, now=Date.now()}={}) {
  const window = Math.floor(now / windowMs);
  const row = await db.prepare('INSERT INTO request_limits(key,window,count) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN window=excluded.window THEN count+1 ELSE 1 END,window=excluded.window RETURNING count').bind(key,window).first();
  return row.count <= limit;
}
export function logEvent(event, data={}) {
  // Only callers' selected operational fields, never requests, JWTs or provider bodies.
  console.log(JSON.stringify({event,at:new Date().toISOString(),...data}));
}
export async function setSetting(db,key,value) {
  await db.prepare('INSERT INTO runtime_settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').bind(key,JSON.stringify(value),new Date().toISOString()).run();
}
export async function getSetting(db,key,fallback) {
  const row=await db.prepare('SELECT value FROM runtime_settings WHERE key=?').bind(key).first();
  return row?JSON.parse(row.value):fallback;
}
