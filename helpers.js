// Test helpers: start the real Express app on a random port against a
// throwaway SQLite file, and talk to it over real HTTP.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../server/db');
const { createApp } = require('../server/app');

const TEST_USERS = [
  { username: 'farmer', password: 'farmer-test-pw', display_name: 'Demo Farmer', role: 'farmer' },
  { username: 'farmer2', password: 'farmer2-test-pw', display_name: 'Second Farmer', role: 'farmer' },
  { username: 'consultant', password: 'consultant-test-pw', display_name: 'Agri Consultant', role: 'consultant' },
];

function tempDbFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'servicehub-test-'));
  return path.join(dir, 'test.db');
}

async function startServer(dbFile = tempDbFile()) {
  const db = openDatabase(dbFile, { seedUsers: TEST_USERS });
  const app = createApp(db);
  const server = await new Promise(resolve => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, url, { body, token, raw } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(base + url, { method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
    const text = await res.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    return { status: res.status, headers: res.headers, body: json };
  }
  async function login(username) {
    const u = TEST_USERS.find(x => x.username === username);
    const r = await call('POST', '/api/auth/login', { body: { username, password: u.password } });
    if (r.status !== 200) throw new Error('login failed for ' + username);
    return r.body.token;
  }
  async function stop() {
    await new Promise(resolve => server.close(resolve));
    db.close();
  }
  return { db, dbFile, base, call, login, stop };
}

const VALID = {
  crop: 'Maize', rainfall_mm: 800, temperature_c: 28, soil_ph: 6.5,
  fertilizer_kg_ha: 300, pesticide_kg_ha: 20, growing_days: 179, estimated_yield_kg_ha: 5420,
};

module.exports = { startServer, tempDbFile, VALID, TEST_USERS };
