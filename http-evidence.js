// Records a readable HTTP transcript of J1, J2 and J3 against the REAL server
// process (node server/server.js), including a full stop/start between the
// save and the read-back. Output: evidence/http/*.txt
//   npm run evidence
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'evidence', 'http');
const PORT = 3999;
const BASE = `http://localhost:${PORT}`;
const DB_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'servicehub-evidence-')), 'evidence.db');
const ENV = {
  ...process.env, PORT: String(PORT), DB_FILE,
  FARMER_PASSWORD: 'evidence-farmer-pw', FARMER2_PASSWORD: 'evidence-farmer2-pw', CONSULTANT_PASSWORD: 'evidence-consultant-pw',
};
fs.mkdirSync(OUT, { recursive: true });

let server;
async function startServer(log) {
  server = spawn(process.execPath, ['server/server.js'], { cwd: ROOT, env: ENV });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', d => { if (String(d).includes('running at')) resolve(); });
    server.on('exit', c => reject(new Error('server exited ' + c)));
  });
  log(`\n### Server started: node server/server.js (pid ${server.pid}), SQLite file ${path.basename(DB_FILE)}\n`);
}
async function stopServer(log) {
  const pid = server.pid;
  await new Promise(resolve => { server.removeAllListeners('exit'); server.on('exit', resolve); server.kill('SIGTERM'); });
  log(`\n### Server stopped (pid ${pid} exited). All in-memory state is gone.\n`);
}

function transcript(name) {
  const lines = [];
  const log = s => lines.push(s);
  async function call(method, url, { body, shownBody, token, note, trim } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(BASE + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* empty */ }
    if (note) log(`\n# ${note}`);
    log(`> ${method} ${url}`);
    if (token) log(`> Authorization: Bearer <${token.slice(0, 8)}…>`);
    if (body !== undefined) log(`> ${JSON.stringify(shownBody || body)}`);
    log(`< ${res.status} ${res.statusText}`);
    if (json) log('< ' + JSON.stringify(trim ? trim(json) : json, null, 2).split('\n').join('\n< '));
    return { status: res.status, body: json };
  }
  const save = () => fs.writeFileSync(path.join(OUT, name), lines.join('\n') + '\n');
  return { log, call, save };
}

const VALID = { crop: 'Maize', rainfall_mm: 800, temperature_c: 28, soil_ph: 6.5,
  fertilizer_kg_ha: 300, pesticide_kg_ha: 20, growing_days: 179, estimated_yield_kg_ha: 5420 };
const firstRows = j => ({ ...j, records: j.records.slice(0, 2).concat(j.records.length > 2 ? [`… ${j.records.length - 2} more rows`] : []) });
const login = async (t, u, p) => (await t.call('POST', '/api/auth/login', { body: { username: u, password: p }, shownBody: { username: u, password: '<hidden>' }, note: `Sign in as ${u}`, trim: j => ({ ...j, token: j.token ? j.token.slice(0, 8) + '…' : undefined }) })).body.token;

(async () => {
  const header = t => t.log(`Smart Crop Yield ServiceHub: HTTP evidence\nGenerated ${new Date().toISOString()} by scripts/http-evidence.js against the running server.\n`);

  // J1
  const j1 = transcript('J1_browse_records.txt'); header(j1);
  await startServer(j1.log);
  await j1.call('GET', '/api/records?limit=3', { note: 'J1: no filter (first 3 of all rows)', trim: firstRows });
  await j1.call('GET', '/api/records?crop=Rice&limit=5000', { note: 'J1: filter by crop', trim: firstRows });
  await j1.call('GET', '/api/records?crop=Rice&region=North&year=2020&limit=5000', { note: 'J1: changed result after adding region and year filters', trim: firstRows });
  await j1.call('GET', '/api/records?crop=Banana', { note: 'J1 negative: unknown crop is rejected' });
  await j1.call('GET', '/api/records?year=1999', { note: 'J1 negative: year outside the dataset' });
  j1.save();

  // J2
  const j2 = transcript('J2_submit_prediction.txt'); header(j2);
  j2.log('(server already running from J1)');
  const farmer = await login(j2, 'farmer', ENV.FARMER_PASSWORD);
  const created = await j2.call('POST', '/api/predictions', { body: VALID, token: farmer, note: 'J2: valid submission is saved with an ID and Pending Review' });
  await j2.call('POST', '/api/predictions', { body: { ...VALID, rainfall_mm: -50 }, token: farmer, note: 'J2 negative: negative rainfall rejected by the server' });
  await j2.call('POST', '/api/predictions', { body: { ...VALID, soil_ph: 'acidic', growing_days: undefined }, token: farmer, note: 'J2 negative: non-numeric pH and missing growing days' });
  await j2.call('POST', '/api/predictions', { body: VALID, note: 'J2 negative: not signed in' });
  await stopServer(j2.log);
  await startServer(j2.log);
  const farmerAgain = await login(j2, 'farmer', ENV.FARMER_PASSWORD);
  await j2.call('GET', `/api/predictions/${created.body.id}`, { token: farmerAgain, note: 'J2: the same request read back after the restart' });
  j2.save();

  // J3
  const j3 = transcript('J3_consultant_review.txt'); header(j3);
  j3.log('(server still running from J2)');
  const id = created.body.id;
  const farmer3 = await login(j3, 'farmer', ENV.FARMER_PASSWORD);
  const consultant = await login(j3, 'consultant', ENV.CONSULTANT_PASSWORD);
  await j3.call('GET', '/api/predictions?status=Pending%20Review', { token: consultant, note: 'J3: consultant opens the Pending Review queue' });
  await j3.call('GET', `/api/predictions/${id}`, { token: consultant, note: 'J3: consultant reads the request' });
  await j3.call('PATCH', `/api/predictions/${id}/review`, { body: { status: 'Approved', note: 'I approve my own request' }, token: farmer3, note: 'J3 security: farmer tries the consultant-only update → 403' });
  await j3.call('PATCH', `/api/predictions/${id}/review`, { body: { status: 'Approved', note: 'x' }, note: 'J3 security: no sign-in → 401' });
  await j3.call('PATCH', `/api/predictions/${id}/review`, { body: { status: 'Done', note: '' }, token: consultant, note: 'J3 negative: invalid status and empty note → 400' });
  await j3.call('PATCH', `/api/predictions/${id}/review`, { body: { status: 'Needs Revision', note: 'Fertilizer of 300 kg/ha is at the top of the range; please confirm the rate.' }, token: consultant, note: 'J3: consultant saves a review' });
  await j3.call('GET', `/api/predictions/${id}`, { token: farmer3, note: 'J3: the farmer now sees the updated status and note' });
  await j3.call('DELETE', `/api/predictions/${id}`, { token: farmer3, note: 'Business rule: a reviewed request cannot be withdrawn → 409' });

  // Show the stored row straight from SQLite, not just the HTTP status.
  await stopServer(j3.log);
  const Database = require('better-sqlite3');
  const db = new Database(DB_FILE, { readonly: true });
  j3.log('\n# Stored SQLite row (read directly from the database file after the server stopped)');
  j3.log('sqlite> SELECT id, crop, estimated_yield_kg_ha, status, review_note, reviewed_by, reviewed_at FROM prediction_requests WHERE id = ' + id + ';');
  j3.log(JSON.stringify(db.prepare('SELECT id, crop, estimated_yield_kg_ha, status, review_note, reviewed_by, reviewed_at FROM prediction_requests WHERE id = ?').get(id), null, 2));
  db.close();
  j3.save();
  console.log('Wrote', fs.readdirSync(OUT).map(f => path.join('evidence/http', f)).join(', '));
})().catch(err => { console.error(err); if (server) server.kill(); process.exit(1); });
