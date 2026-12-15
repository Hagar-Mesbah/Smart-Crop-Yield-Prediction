// Central configuration. Values come from environment variables (or a local
// .env file that is NOT committed). See .env.example.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

// Minimal .env loader so the app needs no extra dependency.
function loadDotEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadDotEnv(path.join(ROOT, '.env'));

module.exports = {
  ROOT,
  PORT: Number(process.env.PORT) || 3000,
  DB_FILE: process.env.DB_FILE || path.join(ROOT, 'data', 'servicehub.db'),
  SESSION_HOURS: Number(process.env.SESSION_HOURS) || 8,
  // Demo accounts are created on first start from these values.
  SEED_USERS: [
    { username: process.env.FARMER_USERNAME || 'farmer',
      password: process.env.FARMER_PASSWORD,
      display_name: 'Demo Farmer', role: 'farmer' },
    { username: process.env.FARMER2_USERNAME || 'farmer2',
      password: process.env.FARMER2_PASSWORD,
      display_name: 'Second Farmer', role: 'farmer' },
    { username: process.env.CONSULTANT_USERNAME || 'consultant',
      password: process.env.CONSULTANT_PASSWORD,
      display_name: 'Agri Consultant', role: 'consultant' },
  ],
};
