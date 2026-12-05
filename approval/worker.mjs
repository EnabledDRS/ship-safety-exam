const lowerHex = /^[a-f0-9]{64}$/;
async function hash(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('');
}
function same(left,right) {
  let d = left.length ^ right.length;
  for (let i = 0; i < left.length; i++) d |= left.charCodeAt(i) ^ (right.charCodeAt(i) || 0);
  return d === 0;
}
function birthday(code) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return false;
  const [yy,mm,dd] = [code.slice(0,2),code.slice(2,4),code.slice(4)].map(Number);
  const dt = new Date(Date.UTC(2000+yy,mm-1,dd));
  return dt.getUTCMonth() === mm-1 && dt.getUTCDate() === dd;
}
async function parse(request, max) {
  if (!request.body || !request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) throw 400;
  const reader = request.body.getReader();
  const d = new TextDecoder('utf-8', {fatal:true});
  let size = 0, s = '';
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) { await reader.cancel(); throw 413; }
      s += d.decode(value,{stream:true});
    }
    const v = JSON.parse(s + d.decode());
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw 400;
    return v;
  } catch (err) { throw err === 413 ? 413 : 400; }
}
async function birthdayToken(secret, code) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig = await crypto.subtle.sign('HMAC',key,encoder.encode('ship-safety-birthday-login-v1:' + code));
  return Array.from(new Uint8Array(sig), n=>n.toString(16).padStart(2,'0')).join('');
}
async function birthdayAccess(db, tokenHash, code, approve) {
  const existing = await db.prepare("SELECT access_id FROM birthday_login WHERE token_hash = ?").bind(tokenHash).first();
  if (existing) {
    if (approve) await db.prepare("UPDATE access SET status = 'approved', birthday = ? WHERE id = ?").bind(code,existing.access_id).run();
    return db.prepare("SELECT receipt,status FROM access WHERE id = ?").bind(existing.access_id).first();
  }
  const candidates = await db.prepare("SELECT id FROM access WHERE birthday = ? ORDER BY created ASC LIMIT 2").bind(code).all();
  if (candidates.results.length > 1) throw 409;
  const chosen = candidates.results[0]?.id;
  if (chosen) {
    await db.prepare("INSERT INTO birthday_login(token_hash,access_id) VALUES(?,?) ON CONFLICT(token_hash) DO NOTHING").bind(tokenHash,chosen).run();
  } else {
    await db.batch([
      db.prepare("INSERT INTO access(id,receipt,birthday,status,created) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING").bind(tokenHash,tokenHash.slice(0,12),code,approve?'approved':'pending',Date.now()),
      db.prepare("INSERT INTO birthday_login(token_hash,access_id) VALUES(?,?) ON CONFLICT(token_hash) DO NOTHING").bind(tokenHash,tokenHash)
    ]);
  }
  const linked = await db.prepare("SELECT access_id FROM birthday_login WHERE token_hash = ?").bind(tokenHash).first();
  if (!linked) throw 500;
  if (approve) await db.prepare("UPDATE access SET status = 'approved', birthday = ? WHERE id = ?").bind(code,linked.access_id).run();
  return db.prepare("SELECT receipt,status FROM access WHERE id = ?").bind(linked.access_id).first();
}
export default {async fetch(req, env) {
  const origin = req.headers.get('Origin');
  const allowed = new Set((env.SITE_ORIGINS || '').split(',').map(v => v.trim()).filter(Boolean));
  const headers = {'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8','Vary':'Origin'};
  if (origin && allowed.has(origin)) headers['Access-Control-Allow-Origin'] = origin;
  const send = (v, status=200) => new Response(JSON.stringify(v),{status,headers});
  if (!origin || !allowed.has(origin)) return send({error:'Origin not allowed'},403);
  if (req.method === 'OPTIONS') return new Response(null,{status:204,headers:{
    ...headers,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization'
  }});
  if (!lowerHex.test(env.ADMIN_KEY || '')) return send({error:'Setup required'},503);
  const path = new URL(req.url).pathname;
  const db = env.DB;
  const pinPattern = /^[0-9]{8}$/;
  const adminRoute = path.startsWith('/admin/');
  if (path === '/birthday/login' && req.method === 'POST') {
    try {
      if (!lowerHex.test(env.BIRTH_LOGIN_KEY || '')) return send({error:'Birth login setup required'},503);
      const {code} = await parse(req,1024);
      if (!birthday(code)) return send({error:'Invalid birthdate'},400);
      const quarter = Math.floor(Date.now()/900000);
      const ip = req.headers.get('CF-Connecting-IP') || 'local';
      const prefix = 'dob:' + quarter + ':';
      const bucket = prefix + await hash(env.BIRTH_LOGIN_KEY + ':' + ip);
      const rate = await db.prepare("INSERT INTO throttle(key,count) VALUES(?,1) ON CONFLICT(key) DO UPDATE SET count=count+1 WHERE count < 30 RETURNING count").bind(bucket).first();
      if (!rate) return send({error:'Too many attempts'},429);
      await db.prepare("DELETE FROM throttle WHERE key GLOB 'dob:*' AND key < ?").bind('dob:' + (quarter-8) + ':').run();
      const token = await birthdayToken(env.BIRTH_LOGIN_KEY,code);
      const record = await birthdayAccess(db,await hash(token),code,false);
      return send({...record,token});
    } catch (error) { return send({error:'Birth login failed'},typeof error === 'number' ? error : 500); }
  }
  const token = req.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64}|[0-9]{8})$/)?.[1];
  if (!token || (!adminRoute && !lowerHex.test(token))) return send({error:'Unauthorized'},401);
  const tokenHash = await hash(token);
  try {
    let id = tokenHash;
    if (!adminRoute && lowerHex.test(env.BIRTH_LOGIN_KEY || '')) {
      const alias = await db.prepare('SELECT access_id FROM birthday_login WHERE token_hash = ?').bind(tokenHash).first();
      if (alias) id = alias.access_id;
    }
    if (adminRoute) {
      if (pinPattern.test(token)) {
        if (!pinPattern.test(env.ADMIN_PIN || '')) return send({error:'Unauthorized'},401);
        const bucket = 'pin:' + Math.floor(Date.now()/900000);
        const attempt = await db.prepare("INSERT INTO throttle(key,count) VALUES(?,1) ON CONFLICT(key) DO UPDATE SET count=count+1 WHERE count < 6 RETURNING count").bind(bucket).first();
        if (!attempt) return send({error:'Too many attempts'},429);
        if (!same(id,await hash(env.ADMIN_PIN))) return send({error:'Unauthorized'},401);
        await db.prepare("DELETE FROM throttle WHERE key GLOB 'pin:*' AND key <= ?").bind(bucket).run();
      } else if (!same(id,await hash(env.ADMIN_KEY))) return send({error:'Unauthorized'},401);
      if (path === '/admin/unlock' && req.method === 'POST') {
        if (!lowerHex.test(token)) return send({error:'Recovery key required'},403);
        await db.prepare("DELETE FROM throttle WHERE key GLOB 'pin:*'").run();
        return send({ok:true});
      }
      if (path === '/admin/requests' && req.method === 'GET') {
        const q = await db.prepare("SELECT receipt, birthday, status, created FROM access ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created DESC LIMIT 500").all();
        return send(q.results);
      }
      if (path === '/admin/birthday' && req.method === 'POST') {
        if (!lowerHex.test(env.BIRTH_LOGIN_KEY || '')) return send({error:'Birth login setup required'},503);
        const {code} = await parse(req,1024);
        if (!birthday(code)) return send({error:'Invalid birthdate'},400);
        const token = await birthdayToken(env.BIRTH_LOGIN_KEY,code);
        const row = await birthdayAccess(db,await hash(token),code,true);
        return send(row);
      }
      if (path === '/admin/decision' && req.method === 'POST') {
        const {receipt,status} = await parse(req,1024);
        if (typeof receipt !== 'string' || !/^[a-f0-9]{12}$/.test(receipt) || !['approved','revoked'].includes(status)) return send({error:'Invalid decision'},400);
        const r = await db.prepare("UPDATE access SET status = ? WHERE receipt = ?").bind(status,receipt).run();
        return r.meta.changes ? send({ok:true}) : send({error:'Not found'},404);
      }
      return send({error:'Not found'},404);
    }
    if (path === '/request' && req.method === 'POST') {
      const {code} = await parse(req,1024);
      if (!birthday(code)) return send({error:'Invalid birthdate'},400);
      const current = await db.prepare("SELECT receipt, status FROM access WHERE id = ?").bind(id).first();
      if (current) return send(current);
      const hour = Math.floor(Date.now()/3600000);
      const ip = req.headers.get('CF-Connecting-IP') || 'local';
      const bucket = hour + ':' + await hash(env.ADMIN_KEY + ':' + ip);
      const rate = await db.prepare("INSERT INTO throttle(key,count) VALUES(?,1) ON CONFLICT(key) DO UPDATE SET count=count+1 WHERE count < 12 RETURNING count").bind(bucket).first();
      if (!rate) return send({error:'Too many applications'},429);
      await db.prepare("DELETE FROM throttle WHERE key < ?").bind(String(hour-48) + ':').run();
      const receipt = id.slice(0,12);
      await db.prepare("INSERT INTO access(id,receipt,birthday,status,created) VALUES(?,?,?,'pending',?) ON CONFLICT(id) DO NOTHING").bind(id,receipt,code,Date.now()).run();
      return send({receipt,status:'pending'},201);
    }
    if (path === '/status' && req.method === 'GET') {
      const row = await db.prepare("SELECT receipt, status FROM access WHERE id = ?").bind(id).first();
      return row ? send(row) : send({error:'Not found'},404);
    }
    if (path === '/data' && req.method === 'GET') {
      const row = await db.prepare("SELECT exam.json AS bank, access.progress, access.revision FROM access JOIN exam ON exam.id = 'bank' WHERE access.id = ? AND access.status = 'approved'").bind(id).first();
      if (!row) return send({error:'Not approved or bank not configured'},403);
      return send({bank:JSON.parse(row.bank),state:row.progress && JSON.parse(row.progress),revision:row.revision});
    }
    if (path === '/progress' && req.method === 'POST') {
      const {state,expected} = await parse(req,320000);
      if (!state || typeof state !== 'object' || !Array.isArray(state.history) || typeof expected !== 'string' || expected.length > 36) return send({error:'Invalid progress'},400);
      const revision = crypto.randomUUID();
      const updated = await db.prepare("UPDATE access SET progress = ?, revision = ? WHERE id = ? AND status = 'approved' AND revision = ?").bind(JSON.stringify(state),revision,id,expected).run();
      if (updated.meta.changes) return send({revision});
      const current = await db.prepare("SELECT status FROM access WHERE id = ?").bind(id).first();
      return current?.status === 'approved' ? send({error:'Newer progress'},409) : send({error:'Not approved'},403);
    }
    return send({error:'Not found'},404);
  } catch (error) {
    return send({error:'Request failed'},typeof error === 'number' ? error : 500);
  }
}};
