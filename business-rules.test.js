// Business rules and security controls that a 2xx status alone would not prove.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, VALID } = require('./helpers');

test('business rules', async t => {
  const s = await startServer();
  t.after(() => s.stop());
  const farmer = await s.login('farmer');
  const farmer2 = await s.login('farmer2');
  const consultant = await s.login('consultant');
  const make = async () => (await s.call('POST', '/api/predictions', { body: VALID, token: farmer })).body.id;
  const exists = id => !!s.db.prepare('SELECT 1 FROM prediction_requests WHERE id=?').get(id);

  await t.test('rule: every new request starts as Pending Review, whatever status the client sends', async () => {
    const r = await s.call('POST', '/api/predictions', { body: { ...VALID, status: 'Approved', farmer_id: 999 }, token: farmer });
    assert.equal(r.status, 201);
    const row = s.db.prepare('SELECT status, farmer_id FROM prediction_requests WHERE id=?').get(r.body.id);
    assert.equal(row.status, 'Pending Review');
    const me = s.db.prepare("SELECT id FROM users WHERE username='farmer'").get().id;
    assert.equal(row.farmer_id, me, 'owner comes from the session, not the request body');
  });

  await t.test('rule: a consultant cannot set a request back to Pending Review', async () => {
    const id = await make();
    const r = await s.call('PATCH', `/api/predictions/${id}/review`, { body: { status: 'Pending Review', note: 'reset' }, token: consultant });
    assert.equal(r.status, 400);
  });

  await t.test('rule: the owner can withdraw (DELETE) a request only while it is Pending Review', async () => {
    const id = await make();
    assert.equal((await s.call('DELETE', `/api/predictions/${id}`, { token: farmer })).status, 204);
    assert.equal(exists(id), false);

    const reviewed = await make();
    await s.call('PATCH', `/api/predictions/${reviewed}/review`, { body: { status: 'Approved', note: 'Looks reasonable.' }, token: consultant });
    const r = await s.call('DELETE', `/api/predictions/${reviewed}`, { token: farmer });
    assert.equal(r.status, 409);
    assert.equal(exists(reviewed), true);
  });

  await t.test('rule: nobody else can withdraw a farmer\'s request', async () => {
    const id = await make();
    assert.equal((await s.call('DELETE', `/api/predictions/${id}`, { token: farmer2 })).status, 403);
    assert.equal((await s.call('DELETE', `/api/predictions/${id}`, { token: consultant })).status, 403);
    assert.equal(exists(id), true);
  });

  await t.test('rule: farmers only list their own requests; consultants list all', async () => {
    const mine = await s.call('GET', '/api/predictions', { token: farmer2 });
    assert.equal(mine.body.count, 0);
    const all = await s.call('GET', '/api/predictions', { token: consultant });
    const stored = s.db.prepare('SELECT COUNT(*) n FROM prediction_requests').get().n;
    assert.equal(all.body.count, stored);
  });
});

test('security controls', async t => {
  const s = await startServer();
  t.after(() => s.stop());

  await t.test('wrong password → 401, and passwords are stored hashed, never in plain text', async () => {
    const r = await s.call('POST', '/api/auth/login', { body: { username: 'farmer', password: 'wrong' } });
    assert.equal(r.status, 401);
    const u = s.db.prepare("SELECT * FROM users WHERE username='farmer'").get();
    assert.equal(u.password, undefined);
    assert.notEqual(u.password_hash, 'farmer-test-pw');
    assert.equal(u.password_hash.length, 128);
  });

  await t.test('session tokens are stored only as SHA-256 hashes', async () => {
    const token = await s.login('farmer');
    assert.equal(s.db.prepare('SELECT 1 FROM sessions WHERE token_hash = ?').get(token), undefined);
  });

  await t.test('repeated failed logins are rate limited (429)', async () => {
    let last;
    for (let i = 0; i < 6; i++) last = await s.call('POST', '/api/auth/login', { body: { username: 'farmer2', password: 'nope' } });
    assert.equal(last.status, 429);
  });

  await t.test('logout revokes the token', async () => {
    const token = await s.login('consultant');
    assert.equal((await s.call('POST', '/api/auth/logout', { token })).status, 204);
    assert.equal((await s.call('GET', '/api/auth/me', { token })).status, 401);
  });

  await t.test('security headers are set and X-Powered-By is hidden', async () => {
    const r = await s.call('GET', '/api/health');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('x-powered-by'), null);
  });

  await t.test('oversized bodies are refused with 413', async () => {
    const token = await s.login('farmer');
    const r = await s.call('POST', '/api/predictions', { body: { ...VALID, pad: 'x'.repeat(20000) }, token });
    assert.equal(r.status, 413);
  });

  await t.test('unknown API routes return a JSON 404', async () => {
    const r = await s.call('GET', '/api/nope');
    assert.equal(r.status, 404);
    assert.equal(r.body.error, 'Not found.');
  });
});
