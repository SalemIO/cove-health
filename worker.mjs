// Private account data always uses the verified Netlify Identity user ID.
// Signup has its own service credential and cannot access account data.
const identity = 'https://covehealth.netlify.app/.netlify/identity/user';
const privateHeaders = {
  'Cache-Control': 'private, no-store, no-transform',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin'
};

function error(status, code) {
  return Response.json({ error: code }, { status, headers: privateHeaders });
}

function success(data, version) {
  const tag = '"' + version + '"';
  return Response.json(data, { headers: { ...privateHeaders, ETag: tag, 'X-Cove-Version': tag } });
}

async function authenticate(req) {
  const authorization = req.headers.get('Authorization');
  if (!authorization || authorization.length > 16384 ||
      !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/i.test(authorization)) return error(401, 'login_required');
  const result = await fetch(identity, {
    headers: { Authorization: authorization, Accept: 'application/json' },
    cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(8000)
  });
  if (result.status === 401 || result.status === 403) return error(401, 'login_required');
  if (result.status !== 200) return error(503, 'identity_unavailable');
  const user = await result.json();
  if (typeof user?.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(user.id)) {
    return error(401, 'login_required');
  }
  if (req.headers.get('X-Cove-User') !== user.id) return error(403, 'account_changed');
  return user.id;
}

// Only structured demo choices can be persisted. Names, email and credentials
// stay with Identity. Keep the ordering in sync with the provider list in data.js.
const services = [
  'Primary care', 'Prescriptions', 'Lab tests', 'Urgent care', 'Specialist visits',
  'Primary care', 'Prescriptions', 'Specialist visits', 'Hospital care', 'Lab tests'
];
const maxClaims = 100;
const maxBytes = 32 * 1024;
const emptyActivity = () => ({ saved: [], submitted: [], read: [] });
const providerId = n => Number.isInteger(n) && n >= 0 && n < services.length;
const unique = list => new Set(list).size === list.length;
const fields = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj)
  && Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k));

function validDate(date) {
  if (typeof date !== 'string' || !/^2026-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(date + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function validActivity(data) {
  if (!fields(data, ['saved', 'submitted', 'read'])) return false;
  const { saved, submitted, read } = data;
  if (![saved, submitted, read].every(Array.isArray)) return false;
  if (saved.length > services.length || !saved.every(providerId) || !unique(saved)) return false;
  if (submitted.length > maxClaims || read.length > submitted.length + 3) return false;
  const notices = new Set(['welcome', 'processed', 'received']);
  for (const [index, c] of submitted.entries()) {
    if (!fields(c, ['id', 'provider', 'date', 'amount', 'receipt', 'service', 'share'])) return false;
    if (c.id !== String(10328 + submitted.length - index) || !providerId(c.provider)) return false;
    if (c.service !== services[c.provider] || c.share !== null || typeof c.receipt !== 'boolean') return false;
    if (!validDate(c.date) || !Number.isFinite(c.amount) || c.amount < 0.01 || c.amount > 999999.99
        || Number(c.amount.toFixed(2)) !== c.amount) return false;
    notices.add(c.id);
  }
  return unique(read) && read.every(id => notices.has(id));
}

async function readBody(req, limit = maxBytes) {
  if (req.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return error(415, 'json_required');
  }
  if (!req.body) return error(400, 'invalid_json');
  if (Number(req.headers.get('Content-Length')) > limit) return error(413, 'too_large');
  const reader = req.body.getReader();
  const bytes = new Uint8Array(limit);
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (size + value.byteLength > limit) {
      await reader.cancel();
      return error(413, 'too_large');
    }
    bytes.set(value, size);
    size += value.byteLength;
  }
  let data;
  try { data = JSON.parse(new TextDecoder().decode(bytes.subarray(0, size))); }
  catch { return error(400, 'invalid_json'); }
  return data;
}

const invalidCode = () => error(422, 'invalid_code');
const unavailable = () => error(503, 'unavailable');
const signupSuccess = () => Response.json({ ok: true }, { headers: privateHeaders });
const limited = () => Response.json({ error: 'rate_limited' }, {
  status: 429, headers: { ...privateHeaders, 'Retry-After': '60' }
});
const encoder = new TextEncoder();
function equal(a, b) {
  const left = encoder.encode(a), right = encoder.encode(b);
  return left.length === right.length && crypto.subtle.timingSafeEqual(left, right);
}

// Store only keyed, purpose-specific tags in D1. Include the unique reservation
// ID in the code tag so a new challenge supersedes any prior one.
async function signupTag(key, value) {
  const bytes = await crypto.subtle.sign('HMAC', key, encoder.encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

async function workos(env, email, code) {
  const headers = { 'Content-Type': 'application/json' };
  if (!code) headers.Authorization = 'Bearer ' + env.WORKOS_API_KEY;
  const body = code ? {
    client_id: env.WORKOS_CLIENT_ID, client_secret: env.WORKOS_API_KEY,
    grant_type: 'urn:workos:oauth:grant-type:magic-auth:code', email, code
  } : { email };
  return fetch('https://api.workos.com/user_management/' + (code ? 'authenticate' : 'magic_auth'), {
    method: 'POST', headers, body: JSON.stringify(body), cache: 'no-store',
    redirect: 'manual', signal: AbortSignal.timeout(8000)
  });
}

async function signup(req, env) {
  if (!env.SIGNUP_SERVICE_KEY || !env.WORKOS_API_KEY || !env.WORKOS_CLIENT_ID) return unavailable();
  if (req.method !== 'POST' || !equal(env.SIGNUP_SERVICE_KEY, req.headers.get('X-Cove-Signup') || '')) {
    return error(400, 'invalid_input');
  }
  const data = await readBody(req, 1024);
  const sending = data?.action === 'send';
  const email = typeof data?.email === 'string' ? data.email.trim().toLowerCase() : '';
  if (!fields(data, sending ? ['action', 'email'] : ['action', 'email', 'code']) ||
      email.length > 254 || !/^[^\s@\x00-\x1f]+@[^\s@\x00-\x1f]+\.[^\s@\x00-\x1f]+$/.test(email) ||
      (!sending && (data.action !== 'verify' || typeof data.code !== 'string' || !/^\d{6}$/.test(data.code)))) {
    return error(400, 'invalid_input');
  }
  const key = await crypto.subtle.importKey('raw', encoder.encode(env.SIGNUP_SERVICE_KEY),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const recipient = await signupTag(key, 'email:' + email);
  if (sending) {
    const ip = req.headers.get('X-Cove-IP');
    const network = ip ? await signupTag(key, 'ip:' + ip) : null;
    // One atomic D1 write enforces the global, daily, IP and resend limits.
    const slot = await env.DB.prepare(`INSERT INTO cove_signup (recipient, network)
      SELECT ?1, ?2 WHERE (SELECT coalesce(max(id),0) FROM cove_signup) < 10000
      AND (SELECT count(*) FROM cove_signup WHERE sent_at >= unixepoch('now','start of day')) < 100
      AND (SELECT count(*) FROM cove_signup WHERE network = ?2 AND sent_at > unixepoch()-3600) < 12
      AND NOT EXISTS (SELECT 1 FROM cove_signup WHERE recipient = ?1 AND sent_at > unixepoch()-60)
      RETURNING id`).bind(recipient, network).first();
    if (!slot) return limited();
    const response = await workos(env, email);
    if (response.status === 429) return limited();
    if (!response.ok) return unavailable();
    const issued = await response.json();
    if (issued?.email?.toLowerCase() !== email || typeof issued.code !== 'string' ||
        !/^\d{6}$/.test(issued.code)) return unavailable();
    const tag = await signupTag(key, 'code:' + slot.id + ':' + issued.code);
    const stored = await env.DB.prepare('UPDATE cove_signup SET code_mac = ?1 WHERE id = ?2')
      .bind(tag, slot.id).run();
    return stored.meta.changes === 1 ? signupSuccess() : unavailable();
  }

  // Only the newest reservation may verify, even if its send failed. Reserve
  // an attempt before checking the code. Consume a success exactly once.
  const latest = '(SELECT max(id) FROM cove_signup WHERE recipient = ?1)';
  const slot = await env.DB.prepare(`UPDATE cove_signup SET attempts = attempts + 1
    WHERE id = ${latest} AND sent_at > unixepoch()-600 AND code_mac IS NOT NULL AND attempts < 5
    RETURNING id, code_mac`).bind(recipient).first();
  if (!slot) return invalidCode();
  const tag = await signupTag(key, 'code:' + slot.id + ':' + data.code);
  if (!equal(tag, slot.code_mac)) return invalidCode();
  const response = await workos(env, email, data.code);
  if (response.status === 429) return limited();
  if (!response.ok) return [400, 422].includes(response.status) ? invalidCode() : unavailable();
  const { user } = await response.json();
  if (user?.email_verified !== true || user.email?.toLowerCase() !== email) return invalidCode();
  const used = await env.DB.prepare(`UPDATE cove_signup SET code_mac = NULL
    WHERE id = ${latest} AND id = ?2 AND sent_at > unixepoch()-600 AND code_mac = ?3`)
    .bind(recipient, slot.id, tag).run();
  return used.meta.changes === 1 ? signupSuccess() : invalidCode();
}

async function load(db, userId) {
  const row = await db.prepare(
    'SELECT version, saved, submitted, read_notices, receipt_versions FROM cove_activity WHERE user_id = ?1'
  ).bind(userId).first();
  if (!row) return { version: 'empty', data: emptyActivity(), receipts: {} };
  const data = {
    saved: JSON.parse(row.saved),
    submitted: JSON.parse(row.submitted),
    read: JSON.parse(row.read_notices)
  };
  if (!validActivity(data)) throw new Error('Invalid record');
  const receipts = JSON.parse(row.receipt_versions);
  // The lookup contains only successfully written objects. Other checked
  // receipts are reproducible from validated D1 data alone.
  const checked = new Set(data.submitted.filter(c => c.receipt).map(c => c.id));
  for (const [id, version] of Object.entries(receipts)) {
    if (!checked.has(id) || !/^[a-f0-9-]{36}$/.test(version)) throw new Error('Invalid reference');
  }
  return { data, version: row.version, receipts };
}

function receiptKey(userId, version, id) {
  return 'sample-receipts/' + userId + '/' + version + '/' + id + '.txt';
}

function receiptText(c) {
  return [
    'Cove Health Beta', 'Sample receipt for demo claim #' + c.id, '',
    'Service: ' + c.service, 'Sample date: ' + c.date, 'Amount billed: USD ' + c.amount.toFixed(2), '',
    'For demonstration only. This is not proof of payment or coverage.', ''
  ].join('\n');
}

// One statement reserves slots across all users before any billable R2 call.
// Never refund slots on errors or version conflicts. If D1 cannot confirm the
// reservation, serve that request from the claim data without touching R2.
async function reserve(db, scope, count) {
  if (!Number.isInteger(count) || count < 1 || count > 10000) return false;
  try {
    const result = await db.prepare(`INSERT INTO cove_receipt_quota (scope, used) VALUES (?1, ?2)
      ON CONFLICT(scope) DO UPDATE SET used = used + excluded.used
      WHERE used <= 10000 - excluded.used`).bind(scope, count).run();
    return result.success === true && result.meta.changes === 1;
  } catch {
    return false;
  }
}

async function receipt(env, userId, state, id) {
  const claim = state.data.submitted.find(item => item.id === id && item.receipt);
  if (!claim) return error(404, 'receipt_not_found');
  const version = state.receipts[id];
  let body = receiptText(claim);
  if (version && env.RECEIPTS && await reserve(env.DB, 'reads:' + new Date().toISOString().slice(0, 7), 1)) {
    try {
      const file = await env.RECEIPTS.get(receiptKey(userId, version, id));
      if (file) body = await file.text();
    } catch {
      // Missing or unavailable storage must not prevent a sample download.
    }
  }
  return new Response(body, { headers: {
    ...privateHeaders, 'Content-Type': 'text/plain; charset=utf-8',
    'Content-Disposition': 'attachment; filename="Cove-demo-' + id + '.txt"'
  } });
}

// Changes use fresh object keys. Only the winner of the atomic D1 update can
// publish new references, so a simultaneous request cannot overwrite a receipt.
async function cleanup(bucket, keys) {
  if (!bucket || !keys.length) return;
  try { await bucket.delete(keys); }
  catch { console.warn('Temporary error cleaning up unused demo receipts'); }
}

async function save(env, userId, previous, data) {
  const version = crypto.randomUUID();
  const byId = new Map(previous.data.submitted.map(c => [c.id, c]));
  const receipts = {};
  const staged = [];
  const pending = [];
  for (const c of data.submitted) {
    if (!c.receipt) continue;
    const old = byId.get(c.id);
    if (old?.receipt && old.provider === c.provider && old.date === c.date && old.amount === c.amount) {
      if (previous.receipts[c.id]) receipts[c.id] = previous.receipts[c.id];
    } else {
      const bytes = new TextEncoder().encode(receiptText(c));
      if (env.RECEIPTS && bytes.byteLength < 1024) pending.push({ id: c.id, bytes });
    }
  }
  if (pending.length && await reserve(env.DB, 'writes', pending.length)) {
    for (let i = 0; i < pending.length; i += 5) {
      await Promise.allSettled(pending.slice(i, i + 5).map(async ({ id, bytes }) => {
        const key = receiptKey(userId, version, id);
        const written = await env.RECEIPTS.put(key, bytes, { httpMetadata: { contentType: 'text/plain; charset=utf-8' } });
        if (written) {
          receipts[id] = version;
          staged.push(key);
        }
      }));
    }
  }

  const values = [
    userId, version, JSON.stringify(data.saved), JSON.stringify(data.submitted),
    JSON.stringify(data.read), JSON.stringify(receipts)
  ];
  const change = previous.version === 'empty'
    ? env.DB.prepare(`INSERT INTO cove_activity
        (user_id, version, saved, submitted, read_notices, receipt_versions)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(user_id) DO NOTHING`).bind(...values)
    : env.DB.prepare(`UPDATE cove_activity SET version = ?2, saved = ?3, submitted = ?4,
        read_notices = ?5, receipt_versions = ?6, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ?1 AND version = ?7`).bind(...values, previous.version);
  const result = await change.run();
  if (result.meta.changes !== 1) {
    await cleanup(env.RECEIPTS, staged);
    return error(412, 'version_conflict');
  }
  const obsolete = Object.entries(previous.receipts)
    .filter(([id, oldVersion]) => receipts[id] !== oldVersion)
    .map(([id, oldVersion]) => receiptKey(userId, oldVersion, id));
  await cleanup(env.RECEIPTS, obsolete);
  return success(data, version);
}

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    if (path === '/signup-code') {
      try { return await signup(req, env); }
      catch { return unavailable(); }
    }
    const match = /^\/receipts\/(\d{5})$/.exec(path);
    if (path !== '/activity' && !match) return error(404, 'not_found');
    if (req.method !== 'GET' && (match || req.method !== 'PUT')) return error(405, 'method');
    try {
      const userId = await authenticate(req);
      if (userId instanceof Response) return userId;
      const previous = await load(env.DB, userId);
      if (match) return await receipt(env, userId, previous, match[1]);
      if (req.method === 'GET') return success(previous.data, previous.version);
      const tag = req.headers.get('If-Match');
      if (!tag) return error(428, 'version_required');
      if (tag !== '"' + previous.version + '"') return error(412, 'version_conflict');
      const data = await readBody(req);
      if (data instanceof Response) return data;
      if (!validActivity(data)) return error(400, 'invalid_activity');
      return await save(env, userId, previous, data);
    } catch {
      return error(503, 'activity_unavailable');
    }
  }
};
