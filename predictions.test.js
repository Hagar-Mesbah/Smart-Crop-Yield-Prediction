// J2 Create or submit: POST /api/predictions (+ persistence across restart)
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, tempDbFile, VALID } = require('./helpers');

const countRequests = db => db.prepare('SELECT COUNT(*) n FROM prediction_requests').get().n;

test('J2 POST /api/predictions', async t => {
  const s = await startServer();
  t.after(() => s.stop());
  const farmer = await s.login('farmer');
  const consultant = await s.login('consultant');

  await t.test('positive: valid scenario is saved with an ID and Pending Review status', async () => {
    const r = await s.call('POST', '/api/predictions', { body: VALID, token: farmer });
    assert.equal(r.status, 201);
    assert.ok(Number.isInteger(r.body.id));
    assert.equal(r.body.status, 'Pending Review');
    assert.equal(r.headers.get('location'), `/api/predictions/${r.body.id}`);
    // A 201 is not enough: check the row really stored in SQLite.
    const row = s.db.prepare('SELECT * FROM prediction_requests WHERE id = ?').get(r.body.id);
    assert.equal(row.crop, 'Maize');
    assert.equal(row.rainfall_mm, 800);
    assert.equal(row.soil_ph, 6.5);
    assert.equal(row.estimated_yield_kg_ha, 5420);
    assert.equal(row.status, 'Pending Review');
    assert.equal(row.review_note, null);
  });

  await t.test('positive: numeric strings are accepted and stored as numbers', async () => {
    const r = await s.call('POST', '/api/predictions', { body: { ...VALID, rainfall_mm: '650', soil_ph: '7.1' }, token: farmer });
    assert.equal(r.status, 201);
    assert.equal(s.db.prepare('SELECT rainfall_mm FROM prediction_requests WHERE id=?').get(r.body.id).rainfall_mm, 650);
  });

  await t.test('negative: missing field → 400, clear error, nothing saved', async () => {
    const before = countRequests(s.db);
    const { growing_days, ...missing } = VALID; // eslint-disable-line no-unused-vars
    const r = await s.call('POST', '/api/predictions', { body: missing, token: farmer });
    assert.equal(r.status, 400);
    assert.equal(r.body.details.growing_days, 'Growing days is required.');
    assert.equal(countRequests(s.db), before);
  });

  await t.test('negative: non-numeric value → 400, nothing saved', async () => {
    const before = countRequests(s.db);
    const r = await s.call('POST', '/api/predictions', { body: { ...VALID, temperature_c: 'hot' }, token: farmer });
    assert.equal(r.status, 400);
    assert.match(r.body.details.temperature_c, /must be a number/);
    assert.equal(countRequests(s.db), before);
  });

  await t.test('negative: negative rainfall → 400 (outside supported range)', async () => {
    const r = await s.call('POST', '/api/predictions', { body: { ...VALID, rainfall_mm: -5 }, token: farmer });
    assert.equal(r.status, 400);
    assert.match(r.body.details.rainfall_mm, /between 200 and 1800/);
  });

  await t.test('negative: every range boundary is enforced', async () => {
    const cases = { temperature_c: 38.5, soil_ph: 4.9, fertilizer_kg_ha: 301, pesticide_kg_ha: 0.5, growing_days: 181 };
    for (const [k, v] of Object.entries(cases)) {
      const r = await s.call('POST', '/api/predictions', { body: { ...VALID, [k]: v }, token: farmer });
      assert.equal(r.status, 400, `${k}=${v} should be rejected`);
      assert.ok(r.body.details[k]);
    }
    // Exact boundaries are allowed.
    const ok = await s.call('POST', '/api/predictions', { body: { ...VALID, soil_ph: 8.5, growing_days: 60 }, token: farmer });
    assert.equal(ok.status, 201);
  });

  await t.test('negative: unknown crop, missing estimate and non-object body are rejected', async () => {
    assert.equal((await s.call('POST', '/api/predictions', { body: { ...VALID, crop: 'Banana' }, token: farmer })).status, 400);
    assert.equal((await s.call('POST', '/api/predictions', { body: { ...VALID, estimated_yield_kg_ha: undefined }, token: farmer })).status, 400);
    assert.equal((await s.call('POST', '/api/predictions', { body: [1, 2], token: farmer })).status, 400);
  });

  await t.test('negative: malformed JSON gets a controlled 400', async () => {
    const r = await s.call('POST', '/api/predictions', { raw: '{"crop": "Maize",', token: farmer, body: undefined });
    // raw body sent without content-type → treat as missing JSON; send with header too:
    const r2 = await fetch(s.base + '/api/predictions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${farmer}` }, body: '{"crop": "Maize",' });
    assert.equal(r.status, 400);
    assert.equal(r2.status, 400);
    assert.deepEqual(await r2.json(), { error: 'Request body is not valid JSON.' });
  });

  await t.test('negative: submitting without signing in → 401; a consultant cannot submit → 403', async () => {
    const before = countRequests(s.db);
    assert.equal((await s.call('POST', '/api/predictions', { body: VALID })).status, 401);
    assert.equal((await s.call('POST', '/api/predictions', { body: VALID, token: consultant })).status, 403);
    assert.equal(countRequests(s.db), before);
  });
});

test('J2 persistence: a saved request is still there after a server restart', async () => {
  const file = tempDbFile();
  const first = await startServer(file);
  const farmer = await first.login('farmer');
  const created = await first.call('POST', '/api/predictions', { body: VALID, token: farmer });
  assert.equal(created.status, 201);
  await first.stop(); // server and database fully closed

  const second = await startServer(file); // new process state, same SQLite file
  try {
    const token = await second.login('farmer');
    const r = await second.call('GET', `/api/predictions/${created.body.id}`, { token });
    assert.equal(r.status, 200);
    assert.equal(r.body.id, created.body.id);
    assert.equal(r.body.status, 'Pending Review');
    assert.equal(r.body.estimated_yield_kg_ha, 5420);
    assert.equal(second.db.prepare('SELECT COUNT(*) n FROM crop_records').get().n, 3804, 'dataset is not seeded twice');
  } finally {
    await second.stop();
  }
});
