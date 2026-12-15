// J1 Browse or discover: GET /api/records
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers');

test('J1 GET /api/records', async t => {
  const s = await startServer();
  t.after(() => s.stop());

  await t.test('positive: seeds the 3,804 synthetic records and returns them', async () => {
    const r = await s.call('GET', '/api/records?limit=5000');
    assert.equal(r.status, 200);
    assert.equal(r.body.total, 3804);
    assert.equal(r.body.records.length, 3804);
  });

  await t.test('positive: crop + region + year filter returns only matching rows, and matches SQLite', async () => {
    const r = await s.call('GET', '/api/records?crop=Rice&region=North&year=2020&limit=5000');
    assert.equal(r.status, 200);
    assert.ok(r.body.total > 0);
    assert.ok(r.body.records.every(x => x.crop === 'Rice' && x.region === 'North' && x.year === 2020));
    const { n } = s.db.prepare("SELECT COUNT(*) n FROM crop_records WHERE crop='Rice' AND region='North' AND year=2020").get();
    assert.equal(r.body.total, n, 'API total must equal the rows actually stored');
  });

  await t.test('positive: changing a filter changes the result', async () => {
    const a = await s.call('GET', '/api/records?crop=Wheat&limit=5000');
    const b = await s.call('GET', '/api/records?crop=Wheat&year=2015&limit=5000');
    assert.ok(b.body.total < a.body.total);
    assert.ok(b.body.records.every(x => x.year === 2015));
  });

  await t.test('positive: "All" means no filter', async () => {
    const r = await s.call('GET', '/api/records?crop=All&region=All&year=All&limit=1');
    assert.equal(r.body.total, 3804);
  });

  await t.test('negative: unknown crop is rejected with 400', async () => {
    const r = await s.call('GET', '/api/records?crop=Banana');
    assert.equal(r.status, 400);
    assert.match(r.body.details.crop, /Unknown crop/);
  });

  await t.test('negative: non-numeric and out-of-range years are rejected with 400', async () => {
    assert.equal((await s.call('GET', '/api/records?year=twenty')).status, 400);
    assert.equal((await s.call('GET', '/api/records?year=1999')).status, 400);
  });

  await t.test('negative: limit outside 1..5000 is rejected', async () => {
    assert.equal((await s.call('GET', '/api/records?limit=0')).status, 400);
    assert.equal((await s.call('GET', '/api/records?limit=999999')).status, 400);
  });

  await t.test('security: SQL injection text in a filter is rejected and the table is intact', async () => {
    const r = await s.call('GET', "/api/records?crop=" + encodeURIComponent("Rice' OR '1'='1"));
    assert.equal(r.status, 400);
    const { n } = s.db.prepare('SELECT COUNT(*) n FROM crop_records').get();
    assert.equal(n, 3804);
  });

  await t.test('stats endpoint summarises the stored data', async () => {
    const r = await s.call('GET', '/api/records/stats');
    assert.equal(r.status, 200);
    assert.equal(r.body.total, 3804);
    assert.equal(r.body.by_year.length, 10);
    assert.equal(r.body.by_crop.length, 6);
  });
});
