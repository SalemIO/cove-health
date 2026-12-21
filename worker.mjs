// Private application data only. The caller sends a Netlify Identity access
// token. The account storage key always comes from the verified Identity user.
const identity = 'https://cove-health-beta.netlify.app/.netlify/identity/user';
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

async function readBody(req) {
  if (req.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return error(415, 'json_required');
  }
  if (!req.body) return error(400, 'invalid_json');
  if (Number(req.headers.get('Content-Length')) > maxBytes) return error(413, 'too_large');
  const reader = req.body.getReader();
  const bytes = new Uint8Array(maxBytes);
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (size + value.byteLength > maxBytes) {
      await reader.cancel();
      return error(413, 'too_large');
    }
    bytes.set(value, size);
    size += value.byteLength;
  }
  let data;
  try { data = JSON.parse(new TextDecoder().decode(bytes.subarray(0, size))); }
  catch { return error(400, 'invalid_json'); }
  return validActivity(data) ? data : error(400, 'invalid_activity');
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
      return await save(env, userId, previous, data);
    } catch {
      return error(503, 'activity_unavailable');
    }
  }
};
