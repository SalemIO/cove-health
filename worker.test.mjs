// npm install -D miniflare@5.20261217.0 && node --test worker.test.mjs
// All network traffic is intercepted by the local mock Identity endpoint.
import test, { before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const empty = { saved: [], submitted: [], read: [] };
const claim = {
  id: '10329', provider: 0, date: '2026-11-14', amount: 20.49, receipt: true,
  service: 'Primary care', share: null
};
const sample = { saved: [1, 5, 0], submitted: [claim], read: ['welcome', '10329'] };
let mf, db, bucket;
const authorization = user => 'Bearer mock.' + user + '.test';

before(async () => {
  const shared = {
    modules: true, script: await readFile(new URL('./worker.mjs', import.meta.url), 'utf8'),
    compatibilityDate: '2026-07-01',
    d1Databases: { DB: 'demo' },
    outboundService: async req => {
      assert.equal(req.url, 'https://cove-health-beta.netlify.app/.netlify/identity/user');
      assert.equal(req.method, 'GET');
      const auth = req.headers.get('Authorization');
      const verified = ['alice','bob','carol','dana','evan','fran','gina','henry','iris','john','kaia','lori']
        .find(id => auth === authorization(id));
      if (!verified) return new Response(null, { status: 401 });
      return Response.json({ id: verified, email: verified + '@example.invalid' });
    }
  };
  mf = new Miniflare(convertV4MiniflareOptions({ workers: [
    { ...shared, name: 'both', routes: ['worker.example/*'], r2Buckets: ['RECEIPTS'] },
    { ...shared, name: 'd1-only', routes: ['d1.example/*'] }
  ] }));
  db = await mf.getD1Database('DB', 'both');
  bucket = await mf.getR2Bucket('RECEIPTS', 'both');
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  for (const statement of schema.split(';').filter(s => s.trim())) {
    await db.prepare(statement).run();
    await db.prepare(statement).run();
  }
});

after(async () => { await mf?.dispose(); });

async function request(id, method = 'GET', path = '/activity', extra = {}, body, host = 'worker.example') {
  const headers = { Authorization: authorization(id), 'X-Cove-User': id, ...extra };
  const res = await mf.dispatchFetch('https://' + host + path, { method, headers, body });
  assert.match(res.headers.get('cache-control'), /private, no-store/);
  const version = res.headers.get('etag');
  if (res.ok && path === '/activity') {
    assert.match(version, /^"[^"]+"$/);
    assert.equal(res.headers.get('x-cove-version'), version);
  }
  const data = res.headers.get('content-type').includes('application/json') ? await res.json() : await res.text();
  return { status: res.status, version, data, headers: res.headers };
}

const get = id => request(id);
const put = (id, data, version, extra = {}) => request(id, 'PUT', '/activity', {
  'Content-Type': 'application/json; charset=utf-8', 'If-Match': version, ...extra
}, JSON.stringify(data));
const download = id => request(id, 'GET', '/receipts/10329');
const files = async id => (await bucket.list({ prefix: 'sample-receipts/' + id + '/' })).objects;

test('missing or invalid tokens and mismatched accounts never touch a record', async () => {
  assert.equal((await request('alice', 'GET', '/activity', { Authorization: '' })).status, 401);
  assert.equal((await get('invalid')).status, 401);
  assert.equal((await request('alice', 'GET', '/activity', { 'X-Cove-User': 'bob' })).status, 403);
  assert.equal((await put('bob', sample, '"empty"', { 'X-Cove-User': 'alice' })).status, 403);
  assert.equal((await request('alice', 'DELETE')).status, 405);
  assert.equal((await request('alice', 'PUT', '/receipts/10329')).status, 405);
  assert.equal((await request('alice', 'GET', '/receipts/abc')).status, 404);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM cove_activity').first()).n, 0);
});

test('D1 round-trip and R2 receipt scoped to a verified account', async () => {
  const first = await get('alice');
  assert.deepEqual(first.data, empty);
  const saved = await put('alice', sample, first.version);
  assert.equal(saved.status, 200);
  const fresh = await get('alice');
  assert.deepEqual(fresh.data, sample);
  assert.equal(fresh.version, saved.version);
  const response = await download('alice');
  assert.match(response.headers.get('Content-Type'), /^text\/plain/);
  assert.equal(response.headers.get('Content-Disposition'), 'attachment; filename="Cove-demo-10329.txt"');
  assert.match(response.data, /USD 20\.49/);
  assert.doesNotMatch(response.data, /alice|invalid|@|mock/);
  assert.deepEqual((await get('bob')).data, empty);
  assert.equal((await download('bob')).status, 404);
  assert.equal((await request('alice', 'GET', '/receipts/10329', { 'X-Cove-User': 'bob' })).status, 403);
  const aliceKey = (await files('alice'))[0].key;
  const amended = await put('alice', { ...sample, read: [] }, saved.version);
  assert.equal(amended.status, 200);
  assert.equal((await files('alice'))[0].key, aliceKey);
  assert.equal((await put('alice', empty, saved.version)).status, 412);
  assert.equal((await files('alice'))[0].key, aliceKey);
  const updated = await put('alice', { ...sample, submitted: [{ ...claim, amount: 31 }] }, amended.version);
  assert.equal(updated.status, 200);
  assert.match((await download('alice')).data, /USD 31\.00/);
  assert.equal((await files('alice')).length, 1);
  assert.equal(await bucket.get(aliceKey), null);
  assert.equal((await put('alice', empty, updated.version)).status, 200);
  assert.equal((await download('alice')).status, 404);
  assert.equal((await files('alice')).length, 0);
  assert.deepEqual((await get('alice')).data, empty);
});

test('unchecked receipts leave no object and no download', async () => {
  const noFile = { ...sample, submitted: [{ ...claim, receipt: false }] };
  const result = await put('bob', noFile, '"empty"');
  assert.equal(result.status, 200);
  assert.equal((await files('bob')).length, 0);
  assert.equal((await download('bob')).status, 404);
  const checked = await put('bob', sample, result.version);
  assert.equal((await files('bob')).length, 1);
  assert.equal((await put('bob', noFile, checked.version)).status, 200);
  assert.equal((await files('bob')).length, 0);
});

test('concurrent first writes and updates each publish just one active file', async () => {
  let version = '"empty"';
  for (const amount of [10, 20]) {
    const results = await Promise.all([amount, amount + 1].map(value =>
      put('carol', { ...sample, submitted: [{ ...claim, amount: value }] }, version)));
    assert.deepEqual(results.map(r => r.status).sort(), [200, 412]);
    const winner = results.find(r => r.status === 200);
    assert.deepEqual((await get('carol')).data, winner.data);
    assert.ok((await download('carol')).data.includes(winner.data.submitted[0].amount.toFixed(2)));
    assert.equal((await files('carol')).length, 1);
    version = winner.version;
  }
});

test('strict model, bounded request, exact version', async () => {
  for (const input of [null, { ...empty, extra: 'note' }, { ...empty, read: ['unknown'] },
    { ...empty, saved: [1,1] }, { ...sample, submitted: [{ ...claim, date: '2026-02-29' }] },
    { ...sample, submitted: [{ ...claim, service: 'arbitrary input' }] },
    { ...sample, submitted: [{ ...claim, amount: -1 }] }]) {
    assert.equal((await put('dana', input, '"empty"')).status, 400);
  }
  assert.equal((await request('dana','PUT','/activity')).status, 428);
  assert.equal((await put('dana', empty, '*')).status, 412);
  assert.equal((await put('dana', empty, '"empty"', { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await put('dana', 'a'.repeat(32769), '"empty"')).status, 413);
  assert.equal((await files('dana')).length, 0);
});

test('100 claims, no attachments', async () => {
  const submitted = Array.from({ length: 100 }, (_, i) => ({ ...claim, id: String(10428 - i), receipt: false }));
  const read = ['processed', 'received', 'welcome', ...submitted.map(c => c.id)];
  const res = await put('evan', { ...sample, submitted, read }, '"empty"');
  assert.equal(res.status, 200);
  const tooMany = [{ ...claim, id: '10429' }, ...submitted];
  assert.equal((await put('evan', { ...sample, submitted: tooMany, read }, res.version)).status, 400);
  assert.deepEqual((await get('evan')).data.submitted, submitted);
  assert.equal((await files('evan')).length, 0);
});

const usage = async scope =>
  (await db.prepare('SELECT used FROM cove_receipt_quota WHERE scope = ?1').bind(scope).first())?.used || 0;
const seed = (scope, n) => db.prepare(
  'INSERT OR REPLACE INTO cove_receipt_quota (scope,used) VALUES (?1,?2)'
).bind(scope,n).run();
const scope = 'reads:' + new Date().toISOString().slice(0, 7);
const withoutBucket = id => request(id,'GET','/receipts/10329',{},undefined,'d1.example');

test('D1-only receipts work when a binding is added, removed, or a file is unavailable', async () => {
  assert.equal((await mf.getBindings('d1-only')).RECEIPTS, undefined);
  const prior = [await usage('writes'), await usage(scope)];
  const saved = await request('fran','PUT','/activity',{
    'Content-Type':'application/json','If-Match':'"empty"'
  }, JSON.stringify(sample),'d1.example');
  assert.equal(saved.status, 200);
  const generated = await withoutBucket('fran');
  assert.match(generated.data, /USD 20\.49/);
  assert.equal((await download('fran')).data, generated.data);
  assert.equal((await files('fran')).length, 0);
  assert.deepEqual([await usage('writes'), await usage(scope)], prior);
  assert.equal((await put('fran', empty, saved.version)).status, 200);
  assert.equal((await download('fran')).status, 404);

  assert.equal((await put('gina',sample,'"empty"')).status, 200);
  const [file] = await files('gina');
  assert.ok(file.size < 1024);
  assert.equal((await withoutBucket('gina')).data, generated.data);
  await bucket.delete(file.key);
  assert.equal((await download('gina')).data, generated.data);
});

test('one shared lifetime reservation gate prevents concurrent writes above 10,000', async () => {
  await seed('writes', 9999);
  const users = ['henry','iris','john'];
  const results = await Promise.all(users.map(id => put(id, sample, '"empty"')));
  assert.ok(results.every(r => r.status === 200));
  assert.equal(await usage('writes'), 10000);
  assert.equal((await Promise.all(users.map(files))).flat().length, 1);
  for (const user of users) assert.match((await download(user)).data, /USD 20\.49/);
  assert.equal((await put('kaia', sample, '"empty"')).status, 200);
  assert.equal((await files('kaia')).length, 0);
  assert.equal(await usage('writes'), 10000);
});

test('exactly one R2 read is allowed with one remaining monthly slot, D1 covers the rest', async () => {
  const [file] = await files('carol');
  await bucket.put(file.key, 'from-r2');
  await seed(scope, 9999);
  const responses = await Promise.all(Array.from({ length: 5 }, () => download('carol')));
  assert.equal(responses.filter(r => r.data === 'from-r2').length, 1);
  assert.equal(responses.filter(r => /USD /.test(r.data)).length, 4);
  assert.equal(await usage(scope), 10000);
  assert.match((await download('carol')).data, /USD /);
  assert.equal(await usage(scope), 10000);
});

test('missing quota table fails closed for R2 but receipts remain available', async () => {
  await db.prepare('ALTER TABLE cove_receipt_quota RENAME TO disabled_quota').run();
  assert.equal((await put('lori', sample, '"empty"')).status, 200);
  assert.equal((await files('lori')).length, 0);
  assert.match((await download('lori')).data, /USD 20\.49/);
  assert.match((await download('carol')).data, /USD /);
  await db.prepare('ALTER TABLE disabled_quota RENAME TO cove_receipt_quota').run();
});
