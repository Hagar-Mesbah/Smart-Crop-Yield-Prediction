// Entry point: node server/server.js  (or: npm start)
const config = require('./config');
const { openDatabase } = require('./db');
const { createApp } = require('./app');

const missing = config.SEED_USERS.filter(u => !u.password).map(u => u.username);
if (missing.length) {
  console.warn(`Warning: no password set for ${missing.join(', ')}. Copy .env.example to .env and set them, or these accounts will not be created.`);
}

const db = openDatabase(config.DB_FILE, { seedUsers: config.SEED_USERS });
const app = createApp(db, { sessionHours: config.SESSION_HOURS });

const server = app.listen(config.PORT, () => {
  console.log(`Smart Crop Yield ServiceHub running at http://localhost:${config.PORT}`);
  console.log(`SQLite database: ${config.DB_FILE}`);
});

function shutdown() {
  server.close(() => { db.close(); process.exit(0); });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
