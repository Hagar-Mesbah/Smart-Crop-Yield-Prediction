// SQLite persistence (better-sqlite3). The database is a file on disk, so
// records, prediction requests and reviews survive a server restart.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const { generateDataset } = require('./dataset');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS crop_records (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  year             INTEGER NOT NULL,
  crop             TEXT    NOT NULL,
  region           TEXT    NOT NULL,
  rainfall_mm      REAL    NOT NULL,
  temperature_c    REAL    NOT NULL,
  soil_ph          REAL    NOT NULL,
  fertilizer_kg_ha REAL    NOT NULL,
  pesticide_kg_ha  REAL    NOT NULL,
  growing_days     INTEGER NOT NULL,
  yield_kg_ha      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_records_filter ON crop_records (crop, region, year);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  display_name  TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('farmer','consultant')),
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS prediction_requests (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id             INTEGER NOT NULL REFERENCES users(id),
  crop                  TEXT    NOT NULL,
  rainfall_mm           REAL    NOT NULL,
  temperature_c         REAL    NOT NULL,
  soil_ph               REAL    NOT NULL,
  fertilizer_kg_ha      REAL    NOT NULL,
  pesticide_kg_ha       REAL    NOT NULL,
  growing_days          REAL    NOT NULL,
  estimated_yield_kg_ha INTEGER NOT NULL,
  status                TEXT    NOT NULL DEFAULT 'Pending Review'
    CHECK (status IN ('Pending Review','Approved','Needs Revision','Rejected')),
  review_note           TEXT,
  reviewed_by           INTEGER REFERENCES users(id),
  reviewed_at           TEXT,
  created_at            TEXT    NOT NULL
);
`;

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, expectedHex) {
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function openDatabase(file, { seedUsers = [] } = {}) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);

  // Seed the synthetic dataset once.
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM crop_records').get();
  if (n === 0) {
    const insert = db.prepare(`INSERT INTO crop_records
      (year, crop, region, rainfall_mm, temperature_c, soil_ph, fertilizer_kg_ha, pesticide_kg_ha, growing_days, yield_kg_ha)
      VALUES (@year, @crop, @region, @rainfall_mm, @temperature_c, @soil_ph, @fertilizer_kg_ha, @pesticide_kg_ha, @growing_days, @yield_kg_ha)`);
    db.transaction(rows => rows.forEach(r => insert.run(r)))(generateDataset());
  }

  // Create accounts that do not exist yet. Passwords come from configuration.
  const exists = db.prepare('SELECT 1 FROM users WHERE username = ?');
  const addUser = db.prepare(`INSERT INTO users (username, display_name, role, password_salt, password_hash)
    VALUES (?, ?, ?, ?, ?)`);
  for (const u of seedUsers) {
    if (!u.password || exists.get(u.username)) continue;
    const { salt, hash } = hashPassword(u.password);
    addUser.run(u.username, u.display_name, u.role, salt, hash);
  }

  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(new Date().toISOString());
  return db;
}

module.exports = { openDatabase, hashPassword, verifyPassword };
