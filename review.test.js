// J3 Review or update: GET /api/predictions/:id and PATCH /api/predictions/:id/review
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, VALID } = require('./helpers');

test('J3 consultant review', async t => {
  const s = await startServer();
  t.after(() => s.stop());
  const farmer = await s.login('farmer');
  const farmer2 = await s.login('farmer2');
  const consultant = await s.login('consultant');
  const created = await s.call('POST', '/api/predictions', { body: VALID, token: farmer });
  const id = created.body.id;
  const rowOf = () => s.db.prepare('SELECT * FROM prediction_requests WHERE id = ?').get(id);

  await t.test('positive: consultant reads the saved request', async () => {
    const r = await s.call('GET', `/api/predictions/${id}`, { token: consultant });
    assert.equal(r.status, 200);
    assert.equal(r.body.crop, 'Maize');
    assert.equal(r.body.farmer_name, 'Demo Farmer');
  });

  await t.test('positive: consultant sees it in the Pending Review queue', async () => {
    const r = await s.call('GET', '/api/predictions?status=Pending%20Review', { token: consultant });
    assert.equal(r.status, 200);
    assert.ok(r.body.predictions.some(p => p.id === id));
  });

  await t.test('security: a farmer (not consultant) gets 403 on PATCH and the record does not change', async () => {
    const r = await s.call('PATCH', `/api/predictions/${id}/review`, { body: { status: 'Approved', note: 'self-approve' }, token: farmer });
    assert.equal(r.status, 403);
    const row = rowOf();
    assert.equal(row.status, 'Pending Review');
    assert.equal(row.review_note, null);
  });

  await t.test('security: no token → 401; forged token → 401', async () => {
    assert.equal((await s.call('PATCH', `/api/predictions/${id}/review`, { body: { status: 'Approved', note: 'x' } })).status, 401);
    assert.equal((await s.call('PATCH', `/api/predictions/${id}/review`, { body: { status: 'Approved', note: 'x' }, token: 'a'.repeat(64) })).status, 401);
    assert.equal(rowOf().status, 'Pending Review');
  });

  await t.test('security: another farmer cannot read someone else\'s request (403)', async () => {
    assert.equal((await s.call('GET', `/api/predictions/${id}`, { token: farmer2 })).status, 403);
    const list = await s.call('GET', '/api/predictions', { token: farmer2 });
    assert.ok(!list.body.predictions.some(p => p.id === id));
  });

  await t.test('negative: invalid status or empty note → 400 and no change', async () => {
    assert.equal((await s.call('PATCH', `/api/predictions/${id}/review`, { body: { status: 'Done', note: 'ok' }, token: consultant })).status, 400);
    assert.equal((await s.call('PATCH', `/api/predictions/${id}/review`, { body: { status: 'Approved', note: '   ' }, token: consultant })).status, 400);
    assert.equal((await s.call('PATCH', `/api/predictions/${id}/review`, { body: { status: 'Approved', note: 'x'.repeat(501) }, token: consultant })).status, 400);
    assert.equal(rowOf().status, 'Pending Review');
  });

  await t.test('negative: unknown or malformed ID → 404 / 400', async () => {
    assert.equal((await s.call('GET', '/api/predictions/99999', { token: consultant })).status, 404);
    assert.equal((await s.call('GET', '/api/predictions/abc', { token: consultant })).status, 400);
    assert.equal((await s.call('PATCH', '/api/predictions/99999/review', { body: { status: 'Approved', note: 'x' }, token: consultant })).status, 404);
  });

  await t.test('positive: consultant PATCH updates the stored status and note', async () => {
    const r = await s.call('PATCH', `/api/predictions/${id}/review`, {
      body: { status: 'Needs Revision', note: 'Fertilizer looks high for maize; please confirm.' }, token: consultant });
    assert.equal(r.status, 200);
    assert.equal(r.body.status, 'Needs Revision');
    const row = rowOf();
    assert.equal(row.status, 'Needs Revision');
    assert.equal(row.review_note, 'Fertilizer looks high for maize; please confirm.');
    assert.ok(row.reviewed_by);
    assert.ok(row.reviewed_at);
  });

  await t.test('positive: the farmer then sees the updated review', async () => {
    const r = await s.call('GET', `/api/predictions/${id}`, { token: farmer });
    assert.equal(r.status, 200);
    assert.equal(r.body.status, 'Needs Revision');
    assert.equal(r.body.reviewer_name, 'Agri Consultant');
  });

  await t.test('security: HTML in a note is stored as plain text and returned as JSON (UI escapes it)', async () => {
    const note = '<img src=x onerror=alert(1)>';
    const r = await s.call('PATCH', `/api/predictions/${id}/review`, { body: { status: 'Rejected', note }, token: consultant });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /application\/json/);
    assert.equal(rowOf().review_note, note);
  });
});
