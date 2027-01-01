// Tiny deletion-sync service for raz-zeevy/tlv-apartments.
// Holds the GitHub token server-side only. The browser sends {key, ids}; nothing else is possible.
import http from 'node:http';
import crypto from 'node:crypto';

const {
  GH_TOKEN,            // fine-grained token, Contents: read+write on tlv-apartments
  SITE_PASSWORD,       // the site password (Watermark2!) - used to re-encrypt
  SYNC_KEY,            // separate key the browser sends; never the site password
  ALLOWED_ORIGIN = 'https://raz-zeevy.github.io',
  PORT = '8080',
} = process.env;

const OWNER = 'raz-zeevy', REPO = 'tlv-apartments', FILE = 'data.enc.js';
const API = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${FILE}`;

const sha256 = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest();
function keyOk(given) {
  if (!SYNC_KEY || typeof given !== 'string') return false;
  const a = sha256(given), b = sha256(SYNC_KEY);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function decryptBlob(text, password) {
  const json = text.slice(text.indexOf('window.ENC'), text.lastIndexOf('}') + 1).replace(/^window\.ENC\s*=\s*/, '');
  const o = JSON.parse(json);
  const key = crypto.pbkdf2Sync(String(password).normalize('NFKC'), Buffer.from(o.salt, 'base64'), o.iterations || 200000, 32, 'sha256');
  const raw = Buffer.from(o.ct, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(o.iv, 'base64'));
  d.setAuthTag(raw.subarray(raw.length - 16));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(0, raw.length - 16)), d.final()]).toString('utf8'));
}

function encryptBlob(payload, password) {
  const iterations = 200000, salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(String(password).normalize('NFKC'), salt, iterations, 32, 'sha256');
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(payload), 'utf8'), c.final()]);
  const tag = c.getAuthTag();
  const enc = { v: 1, iterations, salt: salt.toString('base64'), iv: iv.toString('base64'), ct: Buffer.concat([ct, tag]).toString('base64') };
  return `/* encrypted lead data - nothing readable here without the site password */\nwindow.ENC = ${JSON.stringify(enc)};\n`;
}

async function gh(path = '', init = {}) {
  const r = await fetch(API + path, {
    ...init,
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'tlv-apartments-sync',
      ...(init.headers || {}),
    },
  });
  if (!r.ok) throw new Error(`github ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Vary', 'Origin');
}

const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const win = hits.get(ip) || [];
  const recent = win.filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > 20;
}

const json = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };

const server = http.createServer(async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?';
  if (rateLimited(ip)) return json(res, 429, { error: 'too many requests' });

  try {
    if (req.method === 'GET' && req.url.startsWith('/log')) {
      const commits = await gh(`/commits?path=${encodeURIComponent(FILE)}&per_page=20`);
      return json(res, 200, commits.map((c) => ({ sha: c.sha.slice(0, 10), date: c.commit.author.date, message: c.commit.message })));
    }

    if (req.method === 'POST' && req.url.startsWith('/remove')) {
      const body = await new Promise((resolve, reject) => {
        let raw = '';
        req.on('data', (c) => { raw += c; if (raw.length > 10_000) req.destroy(); });
        req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch (e) { reject(e); } });
        req.on('error', reject);
      });
      if (!keyOk(body.key)) return json(res, 401, { error: 'bad key' });
      const ids = Array.isArray(body.ids) ? body.ids.filter((x) => typeof x === 'string' && /^lead-\d+$/.test(x)) : [];
      if (!ids.length) return json(res, 400, { error: 'no valid ids' });

      const meta = await gh('');
      const text = Buffer.from(meta.content, 'base64').toString('utf8');
      const payload = decryptBlob(text, SITE_PASSWORD);
      const before = (payload.leads || []).length;
      payload.leads = (payload.leads || []).filter((l) => !ids.includes(l.id));
      const removed = before - payload.leads.length;
      if (!removed) return json(res, 200, { ok: true, removed: [], remaining: before, note: 'already gone' });

      const next = encryptBlob(payload, SITE_PASSWORD);
      const out = await gh('', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: `remove leads: ${ids.join(', ')}`, content: Buffer.from(next).toString('base64'), sha: meta.sha }),
      });
      return json(res, 200, { ok: true, removed, remaining: payload.leads.length, commit: out.commit.sha.slice(0, 10) });
    }

    return json(res, 404, { error: 'not found' });
  } catch (e) {
    return json(res, 500, { error: String(e.message || e).slice(0, 200) });
  }
});

server.listen(Number(PORT), () => console.log(`sync service on :${PORT}`));
