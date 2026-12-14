import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digest = value => createHash('sha256').update(value).digest();
const publicAssets = new Map([
  ['', 'text/html; charset=utf-8'], ['index.html', 'text/html; charset=utf-8'],
  ['style.css', 'text/css; charset=utf-8'], ['app.js', 'text/javascript; charset=utf-8'],
  ['config.js', 'text/javascript; charset=utf-8'], ['game.js', 'text/javascript; charset=utf-8'],
  ['assets/orange.png', 'image/png'], ['assets/green.png', 'image/png'],
  ['assets/logo.jpg', 'image/jpeg'], ['assets/banner.jpg', 'image/jpeg'], ['event-poster.png', 'image/png']
]);
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const bad = message => { throw new HttpError(400, message); };
function nameOf(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > 24) bad('姓名須為 1 至 24 個字');
  return name;
}
function minutesOf(value) {
  if (!Number.isInteger(value) || value < 1 || value > 300) bad('每次請輸入 1 至 300 的整數分鐘');
  return value;
}
function idOf(value) {
  if (typeof value !== 'string' || !uuid.test(value)) bad('資料識別碼無效');
  return value;
}
function signupUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) bad('報名網址無效');
  if (!value.trim()) return '';
  let parsed;
  try { parsed = new URL(value.trim()); } catch { bad('請輸入完整報名網址'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) bad('報名網址須使用 HTTP 或 HTTPS');
  return parsed.href;
}
export function taipeiPeriods(now) {
  const local = new Date(now + 8 * hour);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const today = midnight - 8 * hour;
  const monday = today - ((local.getUTCDay() + 6) % 7) * day;
  return { today: [today, today + day], week: [monday, monday + 7 * day], all: [0, Number.MAX_SAFE_INTEGER] };
}
async function json(req) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new HttpError(415, '請使用 JSON 格式');
  }
  const buffer = new Uint8Array(8192);
  let length = 0;
  for await (const chunk of req) {
    if (length + chunk.length > buffer.length) throw new HttpError(413, '資料太長');
    buffer.set(chunk, length);
    length += chunk.length;
  }
  let value;
  try { value = JSON.parse(new TextDecoder().decode(buffer.subarray(0, length))); }
  catch { bad('JSON 格式錯誤'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) bad('資料格式錯誤');
  return value;
}
export function createApp({ filename, pin, origin = '', clock = Date.now, staticSite = false }) {
  if (pin && !/^\d{4}$/.test(pin)) throw new Error('ADMIN_PIN 必須由四位數字組成');
  const pinDigest = pin ? digest(pin) : null;
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS exercise(id TEXT PRIMARY KEY, name TEXT NOT NULL, minutes INTEGER NOT NULL, time INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS exercise_time ON exercise(time);
    CREATE INDEX IF NOT EXISTS exercise_name ON exercise(name);
    CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY, name TEXT NOT NULL, message TEXT NOT NULL, time INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS likes(message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE, voter TEXT NOT NULL, PRIMARY KEY(message_id, voter));
    CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS rate_limits(key TEXT PRIMARY KEY, tokens REAL NOT NULL, time INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS submissions(id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, time INTEGER NOT NULL);
  `);
  const stmt = sql => db.prepare(sql);
  const transaction = callback => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = callback();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };
  const ip = req => req.socket.remoteAddress || 'unknown';
  function rate(key, capacity, replenishMs, now) {
    const previous = stmt('SELECT tokens,time FROM rate_limits WHERE key=?').get(key);
    const available = previous ? Math.min(capacity, previous.tokens + Math.max(0, now - previous.time) / replenishMs) : capacity;
    if (available < 1) return false;
    stmt('INSERT INTO rate_limits VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET tokens=excluded.tokens,time=excluded.time')
      .run(key, available - 1, now);
    return true;
  }
  function authenticate(req, now) {
    const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
    if (!token) throw new HttpError(401, '請先登入管理後台');
    const key = digest(token).toString('hex');
    if (!stmt('SELECT 1 FROM sessions WHERE token=? AND expires>?').get(key, now)) throw new HttpError(401, '管理登入已失效，請重新登入');
    return key;
  }
  function settings() {
    return { url: stmt("SELECT value FROM settings WHERE key='signup'").get()?.value || '' };
  }
  function newSubmission(id, fingerprint, now, action) {
    return transaction(() => {
      const existing = stmt('SELECT fingerprint FROM submissions WHERE id=?').get(id);
      if (existing) {
        if (existing.fingerprint !== fingerprint) throw new HttpError(409, '這次送出與先前的資料不同');
        return { ok: true };
      }
      action();
      stmt('INSERT INTO submissions VALUES(?,?,?)').run(id, fingerprint, now);
      return { ok: true };
    });
  }
  async function api(req, location) {
    const path = location.pathname.slice(4);
    const method = req.method;
    const now = clock();
    const range = taipeiPeriods(now);
    if (method === 'GET' && path === '/settings') return settings();
    if (method === 'GET' && path === '/ranking') {
      const period = location.searchParams.get('period') || 'today';
      if (!Object.hasOwn(range, period)) bad('排行榜期間無效');
      return stmt('SELECT name,SUM(minutes) AS minutes FROM exercise WHERE time>=? AND time<? GROUP BY name ORDER BY minutes DESC, MIN(time),name')
        .all(...range[period]);
    }
    if (method === 'GET' && path === '/personal') {
      const name = nameOf(location.searchParams.get('name'));
      return { name, ...stmt('SELECT COALESCE(SUM(minutes),0) AS minutes,COUNT(*) AS count FROM exercise WHERE name=?').get(name) };
    }
    if (method === 'GET' && path === '/wall') {
      const voter = location.searchParams.get('voter');
      if (voter) idOf(voter);
      return stmt(`SELECT m.id,m.name,m.message,COUNT(l.voter) AS likes,COALESCE(MAX(l.voter=?),0) AS liked
        FROM messages m LEFT JOIN likes l ON l.message_id=m.id WHERE m.hidden=0 GROUP BY m.id ORDER BY m.time DESC,m.id LIMIT 100`)
        .all((voter || '').toLowerCase()).map(post => ({ ...post, liked: Boolean(post.liked) }));
    }
    if (method === 'POST' && path === '/login') {
      if (!pinDigest) throw new HttpError(503, '管理登入尚未啟用');
      const input = await json(req);
      const allowed = transaction(() => rate('login-ip:' + ip(req), 5, 3 * minute, now) &&
        rate('login-global', 15, minute, now));
      if (!allowed) throw new HttpError(429, '登入嘗試太頻繁，請稍後再試');
      if (typeof input.pin !== 'string' || !timingSafeEqual(digest(input.pin), pinDigest)) {
        throw new HttpError(401, '管理密碼錯誤');
      }
      const token = randomBytes(32).toString('hex');
      stmt('INSERT INTO sessions VALUES(?,?)').run(digest(token).toString('hex'), now + hour);
      return { token };
    }
    if (method === 'POST' && ['/exercise', '/wall'].includes(path)) {
      const input = await json(req);
      const name = nameOf(input.name);
      const id = idOf(input.requestId).toLowerCase();
      if (path === '/exercise') {
        const minutes = minutesOf(input.minutes);
        return newSubmission(id, JSON.stringify([path, name, minutes]), now, () => {
          if (!rate('exercise-ip:' + ip(req), 25, 12_000, now)) throw new HttpError(429, '登記太頻繁，請稍後再試');
          const logged = stmt('SELECT COALESCE(SUM(minutes),0) AS minutes FROM exercise WHERE name=? AND time>=? AND time<?')
            .get(name, ...range.today);
          if (logged.minutes + minutes > 720) bad('同一姓名每天最多可登記 720 分鐘');
          stmt('INSERT INTO exercise VALUES(?,?,?,?)').run(id, name, minutes, now);
        });
      }
      const message = typeof input.message === 'string' ? input.message.trim() : '';
      if (!message || message.length > 240) bad('留言須為 1 至 240 個字');
      return newSubmission(id, JSON.stringify([path, name, message]), now, () => {
        if (!rate('wall-ip:' + ip(req), 15, 15_000, now)) throw new HttpError(429, '發文太頻繁，請稍後再試');
        stmt('INSERT INTO messages(id,name,message,time) VALUES(?,?,?,?)').run(id, name, message, now);
      });
    }
    if (method === 'PUT' && path === '/like') {
      const input = await json(req);
      const id = idOf(input.id);
      const voter = idOf(input.voter).toLowerCase();
      if (typeof input.liked !== 'boolean') bad('愛心狀態無效');
      return transaction(() => {
        if (!rate('like-ip:' + ip(req), 50, 1000, now)) throw new HttpError(429, '操作太頻繁，請稍後再試');
        if (!stmt('SELECT id FROM messages WHERE id=? AND hidden=0').get(id)) throw new HttpError(404, '留言目前無法查看');
        if (input.liked) stmt('INSERT OR IGNORE INTO likes VALUES(?,?)').run(id, voter);
        else stmt('DELETE FROM likes WHERE message_id=? AND voter=?').run(id, voter);
        return { ok: true };
      });
    }
    if (path === '/logout' && method === 'POST') {
      stmt('DELETE FROM sessions WHERE token=?').run(authenticate(req, now));
      return { ok: true };
    }
    if (path === '/settings' && method === 'PUT') {
      const input = await json(req);
      authenticate(req, clock());
      const url = signupUrl(input.url);
      stmt("INSERT INTO settings VALUES('signup',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(url);
      return { url };
    }
    if (path === '/admin' && method === 'GET') {
      authenticate(req, now);
      return {
        ...settings(),
        ...stmt('SELECT COUNT(DISTINCT name) AS people,COALESCE(SUM(minutes),0) AS minutes FROM exercise').get(),
        ...stmt('SELECT COUNT(*) AS posts FROM messages').get(),
        records: stmt('SELECT * FROM exercise ORDER BY time DESC').all(),
        messages: stmt('SELECT * FROM messages ORDER BY time DESC').all()
      };
    }
    if (['/admin/wall', '/admin/exercise'].includes(path) && ['PATCH', 'DELETE'].includes(method)) {
      const input = await json(req);
      authenticate(req, clock());
      const id = idOf(input.id);
      let result;
      if (path === '/admin/wall') {
        if (method === 'PATCH' && typeof input.hidden !== 'boolean') bad('留言狀態無效');
        result = method === 'DELETE' ? stmt('DELETE FROM messages WHERE id=?').run(id) :
          stmt('UPDATE messages SET hidden=? WHERE id=?').run(Number(input.hidden), id);
      } else {
        result = method === 'DELETE' ? stmt('DELETE FROM exercise WHERE id=?').run(id) :
          stmt('UPDATE exercise SET minutes=? WHERE id=?').run(minutesOf(input.minutes), id);
      }
      if (!result.changes) throw new HttpError(404, '找不到這筆資料');
      return { ok: true };
    }
    throw new HttpError(404, '找不到這個服務');
  }
  const cleanup = setInterval(() => {
    const now = clock();
    stmt('DELETE FROM sessions WHERE expires<=?').run(now);
    stmt('DELETE FROM rate_limits WHERE time<?').run(now - day);
    stmt('DELETE FROM submissions WHERE time<?').run(now - 7 * day);
  }, hour).unref();
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    let url;
    try { url = new URL(req.url, 'http://localhost'); }
    catch { res.writeHead(400).end(); return; }
    if (!url.pathname.startsWith('/api/')) {
      const name = url.pathname.replace(/^\//, '');
      if (staticSite && req.method === 'GET' && publicAssets.has(name)) {
        const file = new URL('../v2/' + (name || 'index.html'), import.meta.url);
        res.setHeader('Content-Type', publicAssets.get(name));
        res.setHeader('Content-Length', statSync(file).size);
        createReadStream(file).pipe(res);
      } else {
        res.writeHead(404).end();
      }
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Vary', 'Origin');
    try {
      const browserOrigin = req.headers.origin;
      const local = staticSite && browserOrigin === 'http://' + req.headers.host;
      if (browserOrigin && !local && browserOrigin !== origin) throw new HttpError(403, '來源未授權');
      if (browserOrigin && browserOrigin === origin) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      }
      if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
      res.end(JSON.stringify(await api(req, url)));
    } catch (error) {
      const status = error.status || 500;
      res.statusCode = status;
      res.end(JSON.stringify({ error: status === 500 ? '服務發生錯誤' : error.message }));
    }
  });
  server.on('close', () => { clearInterval(cleanup); db.close(); });
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const local = process.env.LOCAL_PREVIEW === '1';
  if (!local && (!process.env.DB_PATH || !process.env.ADMIN_PIN || !process.env.FRONTEND_ORIGIN)) {
    throw new Error('正式環境須設定 DB_PATH、ADMIN_PIN 與 FRONTEND_ORIGIN');
  }
  const server = createApp({
    filename: process.env.DB_PATH || 'preview.sqlite',
    pin: process.env.ADMIN_PIN,
    origin: process.env.FRONTEND_ORIGIN,
    staticSite: local
  });
  const port = Number(process.env.PORT || 8787);
  server.listen(port, local ? '127.0.0.1' : '0.0.0.0', () => console.log('Server listening on port ' + port));
}
